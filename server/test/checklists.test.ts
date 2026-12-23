import type { Checklist } from '@webcheck/shared'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp } from './helpers.ts'

let t: Awaited<ReturnType<typeof createTestApp>>
let client: ReturnType<typeof t.createClient>
beforeAll(async () => {
  t = await createTestApp()
})
beforeEach(async () => {
  client = (await t.signedInClient()).client
})
afterAll(() => t.close())

const post = async (url: string, body: object) =>
  (await client('POST', url, body)).json<{ id: string }>().id
const read = async (id: string) => (await client('GET', `/checklists/${id}`)).json<Checklist>()

/** Two sections: A with a1 and a2, B with b1. */
const createSample = async () => {
  const id = await post('/checklists', { title: 'Trip' })
  const a = await post(`/checklists/${id}/sections`, { title: 'A' })
  const b = await post(`/checklists/${id}/sections`, { title: 'B' })
  const a1 = await post(`/sections/${a}/entries`, { text: 'a1' })
  const a2 = await post(`/sections/${a}/entries`, { text: 'a2' })
  const b1 = await post(`/sections/${b}/entries`, { text: 'b1' })
  return { id, a, b, a1, a2, b1 }
}

const outline = (list: Checklist) =>
  list.sections.map((section) => [section.title, ...section.entries.map((entry) => entry.text)])

describe('check lists', () => {
  it('keeps sections and entries in the order they were added', async () => {
    const { id } = await createSample()
    expect(outline(await read(id))).toEqual([
      ['A', 'a1', 'a2'],
      ['B', 'b1'],
    ])
  })

  it('summarises progress per section', async () => {
    const { id, a, b, a1 } = await createSample()
    await client('PATCH', `/entries/${a1}`, { checked: true })
    expect((await client('GET', '/checklists')).json()).toEqual([
      {
        id,
        title: 'Trip',
        sections: [
          { id: a, total: 2, checked: 1 },
          { id: b, total: 1, checked: 0 },
        ],
      },
    ])
  })

  it('renames and deletes', async () => {
    const { id, a, b, a1, a2 } = await createSample()
    await client('PATCH', `/checklists/${id}`, { title: '  Voyage ' })
    await client('PATCH', `/sections/${a}`, { title: 'AA' })
    await client('PATCH', `/entries/${a1}`, { text: 'first' })
    await client('DELETE', `/entries/${a2}`)
    await client('DELETE', `/sections/${b}`)
    const list = await read(id)
    expect(list.title).toBe('Voyage')
    expect(outline(list)).toEqual([['AA', 'first']])
    expect((await client('DELETE', `/checklists/${id}`)).statusCode).toBe(204)
    expect((await client('GET', `/checklists/${id}`)).statusCode).toBe(404)
  })

  it('reset unticks only that list', async () => {
    const [one, two] = [await createSample(), await createSample()]
    await client('PATCH', `/entries/${one.a1}`, { checked: true })
    await client('PATCH', `/entries/${two.a1}`, { checked: true })
    await client('POST', `/checklists/${one.id}/reset`)
    const checked = (list: Checklist) =>
      list.sections.flatMap((s) => s.entries.filter((e) => e.checked).map((e) => e.id))
    expect(checked(await read(one.id))).toEqual([])
    expect(checked(await read(two.id))).toEqual([two.a1])
  })

  it('reorders sections and moves entries between them', async () => {
    const { id, a, b, a1, a2, b1 } = await createSample()
    const response = await client('PUT', `/checklists/${id}/layout`, {
      sections: [
        { id: b, entryIds: [a2, b1, a1] },
        { id: a, entryIds: [] },
      ],
    })
    expect(response.statusCode).toBe(204)
    expect(outline(await read(id))).toEqual([['B', 'a2', 'b1', 'a1'], ['A']])
  })

  it('refuses a layout that drops, repeats or borrows rows', async () => {
    const { id, a, b, a1, a2, b1 } = await createSample()
    const other = await createSample()
    const layouts = [
      [{ id: a, entryIds: [a1, a2] }, { id: b, entryIds: [] }],
      [{ id: a, entryIds: [a1, a1, a2] }, { id: b, entryIds: [b1] }],
      [{ id: a, entryIds: [a1, a2] }, { id: b, entryIds: [b1, other.b1] }],
      [{ id: a, entryIds: [a1, a2, b1] }],
    ]
    const statuses = await Promise.all(
      layouts.map(
        async (sections) =>
          (await client('PUT', `/checklists/${id}/layout`, { sections })).statusCode,
      ),
    )
    expect(statuses).toEqual([409, 409, 409, 409])
  })

  it('rejects invalid input', async () => {
    const { id, a1 } = await createSample()
    expect((await client('POST', '/checklists', { title: '   ' })).statusCode).toBe(400)
    expect((await client('PATCH', `/entries/${a1}`, {})).statusCode).toBe(400)
    expect((await client('GET', '/checklists/not-a-uuid')).statusCode).toBe(400)
    expect((await client('PATCH', `/checklists/${id}`, { title: 'x'.repeat(201) })).statusCode).toBe(400)
  })
})

describe('ownership', () => {
  it("hides one user's data from another on every route", async () => {
    const { id, a, b, a1, a2, b1 } = await createSample()
    const before = await read(id)
    const intruder = (await t.signedInClient()).client
    const attempts = [
      ['GET', `/checklists/${id}`],
      ['PATCH', `/checklists/${id}`, { title: 'x' }],
      ['DELETE', `/checklists/${id}`],
      ['POST', `/checklists/${id}/reset`],
      ['PUT', `/checklists/${id}/layout`, { sections: [{ id: b, entryIds: [b1] }, { id: a, entryIds: [a1, a2] }] }],
      ['POST', `/checklists/${id}/sections`, { title: 'x' }],
      ['PATCH', `/sections/${a}`, { title: 'x' }],
      ['DELETE', `/sections/${a}`],
      ['POST', `/sections/${a}/entries`, { text: 'x' }],
      ['PATCH', `/entries/${a1}`, { checked: true }],
      ['DELETE', `/entries/${a1}`],
    ] as const
    const statuses = await Promise.all(
      attempts.map(async ([method, url, body]) => (await intruder(method, url, body)).statusCode),
    )
    expect(statuses).toEqual(attempts.map(() => 404))
    expect((await intruder('GET', '/checklists')).json()).toEqual([])
    expect(await read(id)).toEqual(before)
  })
})
