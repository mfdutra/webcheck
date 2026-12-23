import type { ChecklistSummary, Checklist } from '@webcheck/shared'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { fromCsv, type ImportedChecklist, toCsv } from '../src/checklists/csv.ts'
import { createTestApp, ORIGIN } from './helpers.ts'

const parse = (text: string) => fromCsv(Buffer.from(text))
const section = (title: string, ...texts: string[]) => ({
  title,
  entries: texts.map((text, index) => ({ text, checked: index % 2 === 0 })),
})

// Every awkward case the format has to survive.
const awkward: ImportedChecklist[] = [
  { title: 'Empty', sections: [] },
  { title: 'Empty', sections: [] },
  { title: 'Twin', sections: [section('A', 'one', 'two')] },
  { title: 'Twin', sections: [section('A', 'three')] },
  { title: 'Sections', sections: [section('S'), section('S', 'x'), section('S', 'x'), section('S')] },
  { title: 'Text, "quoted"', sections: [section('Olá ✅', 'a;b', 'two\nlines', '=1+1', "'=x", "'-y", "'z", '- dash', '+1', '@home')] },
]

/** Adds the IDs that exported lists have. */
const withIds = (lists: ImportedChecklist[]) =>
  lists.map((list) => ({
    ...list,
    id: '',
    sections: list.sections.map((s) => ({ ...s, id: '', entries: s.entries.map((e) => ({ ...e, id: '' })) })),
  }))

describe('CSV format', () => {
  it('writes one plain row per entry', () => {
    const csv = toCsv(withIds([{ title: 'Trip', sections: [section('Clothes', 'Socks', 'Hat')] }]))
    expect(csv).toBe('\uFEFFList,Section,Entry,Checked\r\nTrip,Clothes,Socks,yes\r\nTrip,Clothes,Hat,no\r\n')
  })

  it('reads back exactly what it wrote', () => {
    expect(parse(toCsv(withIds(awkward)))).toEqual(awkward)
  })

  it('neutralises spreadsheet formulas', () => {
    expect(toCsv(withIds([{ title: '=cmd()', sections: [] }]))).toContain("\n'=cmd()")
  })

  it('accepts files edited elsewhere', () => {
    const expected = [{ title: 'Trip', sections: [{ title: 'A', entries: [{ text: 'x', checked: true }, { text: 'y', checked: false }] }] }]
    expect(parse('list;section;entry;checked\nTrip;A;x;TRUE\n;;;\nTrip;A;y;\n')).toEqual(expected)
    expect(parse('Checked,Entry,Notes,Section,List\nx,x,hi,A,Trip\n,y,,A,Trip')).toEqual(expected)
    expect(parse('List,Section,Entry\nTrip,A,x')[0]?.sections[0]?.entries).toEqual([{ text: 'x', checked: false }])
  })

  it.each([
    ['', /columns/],
    ['Name,Thing\na,b', /columns/],
    ['List,Section,Entry\n', /no check lists/],
    ['List,Section,Entry\nTrip,A,x\n,A,y', /Row 3: the list name is missing/],
    ['List,Section,Entry\nTrip,,x', /Row 2: the entry has no section/],
    ['List,Section,Entry,Checked\nTrip,A,x,maybe', /Row 2: Checked/],
    [`List,Section,Entry\nTrip,A,${'x'.repeat(1001)}`, /Row 2: the entry is too long/],
    ['List,Section,Entry\nTrip,A,"x', /quote/i],
  ])('explains what is wrong with %j', (text, message) => {
    expect(() => parse(text)).toThrow(message)
  })

  it('rejects files that are not UTF-8', () => {
    expect(() => fromCsv(Buffer.from('List,Section,Entry\nCaf\xe9,A,x', 'latin1'))).toThrow(/UTF-8/)
    expect(() => fromCsv(Buffer.from('List,Section,Entry', 'utf16le'))).toThrow(/UTF-8/)
  })
})

describe('CSV routes', () => {
  let t: Awaited<ReturnType<typeof createTestApp>>
  beforeAll(async () => {
    t = await createTestApp()
  })
  afterAll(() => t.close())

  const upload = (client: ReturnType<typeof t.createClient>, csv: string) =>
    client('POST', '/checklists/import', Buffer.from(csv), { 'content-type': 'text/csv' })

  it('moves lists to another account, in order, adding to what is there', async () => {
    const [ada, bob] = [await t.signedInClient(), await t.signedInClient()]
    const source = toCsv(withIds(awkward))
    const imported = await upload(ada.client, source)
    expect(imported.statusCode).toBe(201)
    expect(imported.json()).toEqual({ lists: 6, entries: 14 })

    const exported = await ada.client('GET', '/checklists/export')
    expect(exported.headers['content-type']).toMatch('text/csv')
    expect(exported.body).toBe(source)

    await bob.client('POST', '/checklists', { title: 'Mine' })
    await upload(bob.client, exported.body)
    const titles = (await bob.client('GET', '/checklists')).json<ChecklistSummary[]>().map((l) => l.title)
    expect(titles.toSorted()).toEqual(['Mine', ...awkward.map((l) => l.title)].toSorted())
  })

  it('imports nothing from a file with a bad row', async () => {
    const { client } = await t.signedInClient()
    const response = await upload(client, 'List,Section,Entry\nGood,A,x\nBad,,y')
    expect(response.statusCode).toBe(400)
    expect(response.json().message).toBe('Row 3: the entry has no section.')
    expect((await client('GET', '/checklists')).json()).toEqual([])
  })

  it('handles thousands of entries', async () => {
    const { client } = await t.signedInClient()
    const rows = Array.from({ length: 30_000 }, (_, index) => `Big,S${index % 1000 === 0 ? 'a' : 'b'},e${index}`)
    expect((await upload(client, `List,Section,Entry\n${rows.join('\n')}`)).json().entries).toBe(30_000)
    const [summary] = (await client('GET', '/checklists')).json<ChecklistSummary[]>()
    const list = (await client('GET', `/checklists/${summary!.id}`)).json<Checklist>()
    expect(list.sections.flatMap((s) => s.entries).map((e) => e.text)).toEqual(rows.map((r) => r.split(',')[2]))
  })

  it('needs a signed-in user', async () => {
    const headers = { origin: ORIGIN, 'content-type': 'text/csv' }
    const post = await t.app.inject({ method: 'POST', url: '/api/checklists/import', headers, payload: 'x' })
    expect([post.statusCode, (await t.createClient()('GET', '/checklists/export')).statusCode]).toEqual([401, 401])
  })
})
