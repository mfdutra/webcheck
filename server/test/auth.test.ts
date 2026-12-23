import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createUser } from '../src/auth/users.ts'
import { passkeys, sessions } from '../src/db/schema.ts'
import { createTestApp } from './helpers.ts'

// The full passkey ceremonies need a real authenticator: see e2e/.
let t: Awaited<ReturnType<typeof createTestApp>>
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const addPasskey = (userId: string, id: string) =>
  t.db
    .insert(passkeys)
    .values({ id, userId, label: id, publicKey: new Uint8Array([1]), counter: 0 })

describe('sessions', () => {
  it('rejects anonymous visitors', async () => {
    const client = t.createClient()
    expect((await client('GET', '/auth/me')).statusCode).toBe(401)
    expect((await client('GET', '/checklists')).statusCode).toBe(401)
    expect((await client('GET', '/auth/passkey/credentials')).statusCode).toBe(401)
  })

  it('signs in and out, invalidating the old cookie', async () => {
    const { client, userId } = await t.signedInClient()
    expect((await client('GET', '/auth/me')).json()).toMatchObject({ id: userId })
    expect((await client('POST', '/auth/logout')).statusCode).toBe(204)
    expect(await t.db.$count(sessions, eq(sessions.userId, userId))).toBe(0)
    expect((await client('GET', '/auth/me')).statusCode).toBe(401)
  })

  it('stops honouring an expired session', async () => {
    const { client, userId } = await t.signedInClient()
    await t.db.update(sessions).set({ expiresAt: new Date(0) }).where(eq(sessions.userId, userId))
    expect((await client('GET', '/auth/me')).statusCode).toBe(401)
  })

  it('refuses cross-origin writes', async () => {
    const response = await t.app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { origin: 'https://evil.example' },
    })
    expect(response.statusCode).toBe(403)
  })
})

describe('account names', () => {
  const attempt = (name: string) =>
    t.createClient()('POST', '/auth/passkey/register/options', { name })

  it('are unique, ignoring case and spacing', async () => {
    await createUser(t.db, { name: 'Zoë Smith' })
    const statuses = await Promise.all(
      ['Zoë Smith', 'ZOË SMITH', '  zoë   smith ', 'Zoe\u0308 Smith', 'Zoë Smithson'].map(
        async (name) => (await attempt(name)).statusCode,
      ),
    )
    expect(statuses).toEqual([409, 409, 409, 409, 200])
    expect((await attempt('Zoë Smith')).json().message).toMatch(/already taken/)
  })

  it('go to only one of two simultaneous sign-ups', async () => {
    const results = await Promise.allSettled(
      ['Racer', 'racer'].map((name) => createUser(t.db, { name })),
    )
    expect(results.map(({ status }) => status).toSorted()).toEqual(['fulfilled', 'rejected'])
  })
})

describe('passkey provider', () => {
  it('requires a discoverable, user-verified passkey', async () => {
    const response = await t.createClient()('POST', '/auth/passkey/register/options', { name: 'Ada' })
    expect(response.json()).toMatchObject({
      rp: { id: 'localhost', name: 'WebCheck' },
      user: { name: 'Ada' },
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    })
  })

  it('rejects a response with no pending or matching ceremony', async () => {
    const client = t.createClient()
    const body = { response: { id: 'nope' } }
    expect((await client('POST', '/auth/passkey/login/verify', body)).statusCode).toBe(400)
    await client('POST', '/auth/passkey/register/options', { name: 'Ada' })
    expect((await client('POST', '/auth/passkey/login/verify', body)).statusCode).toBe(400)
  })

  it('uses each challenge once, even after a failure', async () => {
    const client = t.createClient()
    await client('POST', '/auth/passkey/login/options')
    const attempt = () => client('POST', '/auth/passkey/login/verify', { response: { id: 'nope' } })
    expect((await attempt()).json().message).toMatch(/not linked/)
    expect((await attempt()).json().message).toMatch(/expired/)
  })

  it('keeps the last passkey, even when two are removed at once', async () => {
    const { client, userId } = await t.signedInClient()
    await addPasskey(userId, 'a')
    await addPasskey(userId, 'b')
    const statuses = await Promise.all(
      ['a', 'b'].map(async (id) => (await client('DELETE', `/auth/passkey/credentials/${id}`)).statusCode),
    )
    expect(statuses.toSorted()).toEqual([204, 409])
    expect(await t.db.$count(passkeys, eq(passkeys.userId, userId))).toBe(1)
  })

  it('signs out other sessions when a passkey is removed', async () => {
    const { client, userId } = await t.signedInClient()
    const { client: other, userId: otherId } = await t.signedInClient()
    await t.db.update(sessions).set({ userId }).where(eq(sessions.userId, otherId))
    await addPasskey(userId, 'c')
    await addPasskey(userId, 'd')
    await client('DELETE', '/auth/passkey/credentials/c')
    expect((await client('GET', '/auth/me')).statusCode).toBe(200)
    expect((await other('GET', '/auth/me')).statusCode).toBe(401)
  })

  it("does not touch another user's passkey", async () => {
    const [ada, bob] = await Promise.all([t.signedInClient(), t.signedInClient()])
    await addPasskey(ada.userId, 'ada-key')
    const url = '/auth/passkey/credentials/ada-key'
    expect((await bob.client('PATCH', url, { label: 'x' })).statusCode).toBe(404)
    expect((await bob.client('DELETE', url)).statusCode).toBe(404)
  })
})
