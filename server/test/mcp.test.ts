import type { AddressInfo } from 'node:net'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import type { AccessToken, AccessTokenCreated, Checklist, Section } from '@webcheck/shared'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { accessTokens } from '../src/db/schema.ts'
import { createTestApp } from './helpers.ts'

type VersionMode = 'legacy' | 'auto'

let t: Awaited<ReturnType<typeof createTestApp>>
let web: ReturnType<typeof t.createClient>
let url: URL
beforeAll(async () => {
  t = await createTestApp()
  await t.app.listen({ port: 0, host: '127.0.0.1' })
  url = new URL(`http://127.0.0.1:${(t.app.server.address() as AddressInfo).port}/mcp`)
})
beforeEach(async () => {
  web = (await t.signedInClient()).client
})
afterAll(() => t.close())

const createToken = async (canWrite = true, client = web) =>
  (await client('POST', '/tokens', { label: 'Test', canWrite })).json<AccessTokenCreated>()

const connect = async (token: string, mode: VersionMode = 'auto') => {
  const mcp = new Client({ name: 'test', version: '1' }, { versionNegotiation: { mode } })
  await mcp.connect(
    new StreamableHTTPClientTransport(url, {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    }),
  )
  const call = async (name: string, args = {}) => {
    const result = await mcp.callTool({ name, arguments: args })
    const [content] = result.content as { text: string }[]
    return { isError: result.isError ?? false, text: content!.text }
  }
  return {
    mcp,
    call,
    /** Calls a tool that must succeed. */
    use: async <T>(name: string, args = {}): Promise<T> => {
      const { isError, text } = await call(name, args)
      expect(isError, text).toBe(false)
      return JSON.parse(text)
    },
  }
}

const TRIP = {
  title: 'Trip',
  sections: [
    { title: 'Clothes', entries: ['Socks', 'Hat'] },
    { title: 'Tech', entries: [] },
  ],
}

describe('access tokens', () => {
  it('shows a token once and stores only its hash', async () => {
    const created = await createToken(false)
    expect(created).toMatchObject({ label: 'Test', canWrite: false, lastUsedAt: null })
    expect(created.token).toMatch(/^webcheck_[\w-]{43}$/)
    const listed = await web('GET', '/tokens')
    expect(listed.json()).toHaveLength(1)
    expect(listed.body).not.toContain(created.token)
    expect(JSON.stringify(await t.db.select().from(accessTokens))).not.toContain(created.token)
  })

  it('records when a token was used', async () => {
    const { token } = await createToken()
    await connect(token)
    expect((await web('GET', '/tokens')).json<AccessToken[]>()[0]!.lastUsedAt).not.toBeNull()
  })

  it('stops working once removed', async () => {
    const { id, token } = await createToken()
    const { use, call } = await connect(token)
    await use('list_checklists')
    expect((await web('DELETE', `/tokens/${id}`)).statusCode).toBe(204)
    await expect(call('list_checklists')).rejects.toThrow()
  })

  it('belongs to one user', async () => {
    const { id } = await createToken()
    const { client: other } = await t.signedInClient()
    expect((await other('GET', '/tokens')).json()).toEqual([])
    expect((await other('DELETE', `/tokens/${id}`)).statusCode).toBe(404)
    expect((await web('GET', '/tokens')).json()).toHaveLength(1)
  })

  it('needs a signed-in user and a name', async () => {
    expect((await t.createClient()('GET', '/tokens')).statusCode).toBe(401)
    expect((await web('POST', '/tokens', { label: ' ', canWrite: true })).statusCode).toBe(400)
  })

  it('opens only the MCP endpoint, which a session does not', async () => {
    const { token } = await createToken()
    const authorization = `Bearer ${token}`
    const { statusCode } = await t.app.inject({ url: '/api/checklists', headers: { authorization } })
    expect(statusCode).toBe(401)
    const ping = { jsonrpc: '2.0', id: 1, method: 'ping' }
    const send = (headers: Record<string, string>) =>
      t.app.inject({ method: 'POST', url: '/mcp', payload: ping, headers })
    const cookies = (await t.app.inject({ method: 'POST', url: '/api/auth/test/login' })).cookies
    const cookie = `${cookies[0]!.name}=${encodeURIComponent(cookies[0]!.value)}`
    const refused = await Promise.all(
      [{}, { cookie }, { authorization: 'Bearer wrong' }, { authorization: token }].map((headers) =>
        send(headers as Record<string, string>),
      ),
    )
    expect(refused.map((response) => response.statusCode)).toEqual([401, 401, 401, 401])
    expect(refused[0]!.headers['www-authenticate']).toBe('Bearer')
    expect((await send({ authorization, origin: 'https://evil.example' })).statusCode).toBe(403)
  })
})

describe.each<VersionMode>(['legacy', 'auto'])('MCP tools (%s protocol)', (mode) => {
  it('runs a whole list', async () => {
    const { use } = await connect((await createToken()).token, mode)
    const list = await use<Checklist>('create_checklist', TRIP)
    const [clothes, tech] = list.sections as [Section, Section]
    expect(clothes.entries.map(({ text, checked }) => [text, checked])).toEqual([
      ['Socks', false],
      ['Hat', false],
    ])

    await use('add_entries', { sectionId: tech.id, entries: ['Charger', 'Cable', 'Phone'] })
    await use('add_entries', { sectionId: tech.id, entries: ['Laptop'] })
    await use('add_section', { checklistId: list.id, title: 'Food', entries: ['Nuts', 'Water'] })
    await use('add_section', { checklistId: list.id, title: 'Papers' })
    const socks = clothes.entries[0]!.id
    await use('check_entries', { entryIds: [socks, socks], checked: true })

    const now = await use<Checklist>('get_checklist', { checklistId: list.id })
    expect(now.sections.map(({ title, entries }) => [title, ...entries.map(({ text }) => text)])).toEqual([
      ['Clothes', 'Socks', 'Hat'],
      ['Tech', 'Charger', 'Cable', 'Phone', 'Laptop'],
      ['Food', 'Nuts', 'Water'],
      ['Papers'],
    ])
    expect(now).toEqual((await web('GET', `/checklists/${list.id}`)).json())
    const summary = { id: list.id, title: 'Trip', entries: 8 }
    expect(await use('list_checklists')).toEqual([{ ...summary, checked: 1 }])
    await use('reset_checklist', { checklistId: list.id })
    expect(await use('list_checklists')).toEqual([{ ...summary, checked: 0 }])
  })

  it('offers a read-only token nothing that writes', async () => {
    const { mcp, call } = await connect((await createToken(false)).token, mode)
    const { tools } = await mcp.listTools()
    expect(tools.map(({ name }) => name).toSorted()).toEqual(['get_checklist', 'list_checklists'])
    await expect(call('create_checklist', TRIP)).rejects.toThrow()
    expect((await web('GET', '/checklists')).json()).toEqual([])
  })
})

describe('MCP tool safety', () => {
  it('hides and protects the lists of other users', async () => {
    const mine = await connect((await createToken()).token)
    const list = await mine.use<Checklist>('create_checklist', TRIP)
    const [section] = list.sections
    const entryIds = section!.entries.map(({ id }) => id)

    const { client } = await t.signedInClient()
    const other = await connect((await createToken(true, client)).token)
    expect(await other.use('list_checklists')).toEqual([])
    const replies = await Promise.all([
      other.call('get_checklist', { checklistId: list.id }),
      other.call('add_section', { checklistId: list.id, title: 'X' }),
      other.call('add_entries', { sectionId: section!.id, entries: ['X'] }),
      other.call('check_entries', { entryIds, checked: true }),
      other.call('reset_checklist', { checklistId: list.id }),
    ])
    expect(replies.map(({ isError, text }) => isError && text)).toEqual([
      'Check list not found',
      'Check list not found',
      'Section not found',
      'At least one entry was not found',
      'Check list not found',
    ])
    expect(await mine.use('get_checklist', { checklistId: list.id })).toEqual(list)
  })

  it('checks all entries or none', async () => {
    const { use, call } = await connect((await createToken()).token)
    const list = await use<Checklist>('create_checklist', TRIP)
    const entryIds = [list.sections[0]!.entries[0]!.id, crypto.randomUUID()]
    expect((await call('check_entries', { entryIds, checked: true })).isError).toBe(true)
    expect(await use('get_checklist', { checklistId: list.id })).toEqual(list)
  })

  it('refuses text that the app would refuse', async () => {
    const { call, use } = await connect((await createToken()).token)
    expect((await call('create_checklist', { title: 'x'.repeat(201), sections: [] })).isError).toBe(true)
    expect(await use('list_checklists')).toEqual([])
  })
})
