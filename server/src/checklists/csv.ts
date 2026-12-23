import { type Checklist, entryTextSchema, titleSchema } from '@webcheck/shared'
import Papa from 'papaparse'
import { BadRequest } from '../errors.ts'

/**
 * The CSV has one row per entry, and lists and sections are groups of
 * neighbouring rows with the same name:
 *
 *   List,Section,Entry,Checked
 *   Trip,Clothes,Socks,yes
 *
 * A row with no entry always starts a new section, and a row with no section
 * always starts a new list. The export only writes those rows where they are
 * needed: for empty lists and sections, and between neighbours sharing a name.
 */
export type ImportedEntry = { text: string; checked: boolean }
export type ImportedSection = { title: string; entries: ImportedEntry[] }
export type ImportedChecklist = { title: string; sections: ImportedSection[] }

const COLUMNS = ['List', 'Section', 'Entry', 'Checked']
const REQUIRED = ['list', 'section', 'entry']
const DELIMITERS = [',', ';', '\t']
const CHECKED = new Map([
  ...['yes', 'true', '1', 'x'].map((value) => [value, true] as const),
  ...['', 'no', 'false', '0'].map((value) => [value, false] as const),
])

// Spreadsheets run cells that start like this as formulas, so they get a leading
// apostrophe, as do cells that already look escaped. Importing removes one.
const escapeCell = (text: string) => (/^'*[=+\-@\t\r]/.test(text) ? `'${text}` : text)
const unescapeCell = (text: string) => (/^'+[=+\-@\t\r]/.test(text) ? text.slice(1) : text)

/* ---------- Export ---------- */

export const toCsv = (lists: Checklist[]) => {
  const rows = lists.flatMap((list, listIndex) => [
    ...(list.sections.length === 0 || lists[listIndex - 1]?.title === list.title
      ? [[list.title, '', '', '']]
      : []),
    ...list.sections.flatMap((section, index) => [
      ...(section.entries.length === 0 || list.sections[index - 1]?.title === section.title
        ? [[list.title, section.title, '', '']]
        : []),
      ...section.entries.map((entry) => [
        list.title,
        section.title,
        entry.text,
        entry.checked ? 'yes' : 'no',
      ]),
    ]),
  ])
  // The byte order mark makes Excel read the file as UTF-8.
  return `\uFEFF${Papa.unparse([COLUMNS, ...rows.map((row) => row.map(escapeCell))])}\r\n`
}

/* ---------- Import ---------- */

const decode = (file: Buffer) => {
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(file)
    if (!text.includes('\0')) return text
  } catch {
    // Reported below.
  }
  throw new BadRequest('This file isn’t UTF-8 text. Save it as “CSV UTF-8” and try again.')
}

const headerOf = (row: string[] = []) => row.map((cell) => cell.trim().toLowerCase())

const readRows = (text: string) => {
  // Spreadsheets in some regions save CSV files with semicolons.
  const delimiter = DELIMITERS.find((candidate) => {
    const [first] = Papa.parse<string[]>(text, { delimiter: candidate, preview: 1 }).data
    return REQUIRED.every((column) => headerOf(first).includes(column))
  })
  if (!delimiter) {
    throw new BadRequest('The first row must have the columns List, Section and Entry.')
  }
  const { data, errors } = Papa.parse<string[]>(text, { delimiter })
  const [error] = errors
  if (error) throw new BadRequest(`Row ${(error.row ?? 0) + 1}: ${error.message}`)

  const header = headerOf(data[0])
  return data
    .slice(1)
    .map((cells, index) => {
      const cell = (column: string) =>
        unescapeCell((cells[header.indexOf(column)] ?? '').trim()).trim()
      return {
        number: index + 2,
        list: cell('list'),
        section: cell('section'),
        entry: cell('entry'),
        checked: CHECKED.get(cell('checked').toLowerCase()),
      }
    })
    .filter(({ list, section, entry }) => list || section || entry)
}

type Row = ReturnType<typeof readRows>[number]

const problemWith = ({ list, section, entry, checked }: Row) => {
  if (!list) return 'the list name is missing.'
  if (entry && !section) return 'the entry has no section.'
  if (checked === undefined) return 'Checked must be yes or no.'
  if (!titleSchema.safeParse(list).success) return 'the list name is too long.'
  if (section && !titleSchema.safeParse(section).success) return 'the section name is too long.'
  if (entry && !entryTextSchema.safeParse(entry).success) return 'the entry is too long.'
  return undefined
}

/** Adds a row to the lists read so far, updating them in place. */
const addRow = (lists: ImportedChecklist[], row: Row) => {
  const previous = lists.at(-1)
  const list =
    row.section && previous?.title === row.list ? previous : { title: row.list, sections: [] }
  if (list !== previous) lists.push(list)
  if (!row.section) return lists

  const lastSection = list.sections.at(-1)
  const section =
    row.entry && lastSection?.title === row.section
      ? lastSection
      : { title: row.section, entries: [] }
  if (section !== lastSection) list.sections.push(section)
  if (row.entry) section.entries.push({ text: row.entry, checked: row.checked ?? false })
  return lists
}

/** Reads a whole file, or throws a BadRequest that says which row is wrong. */
export const fromCsv = (file: Buffer): ImportedChecklist[] => {
  const rows = readRows(decode(file))
  if (rows.length === 0) throw new BadRequest('There are no check lists in this file.')
  rows.forEach((row) => {
    const problem = problemWith(row)
    if (problem) throw new BadRequest(`Row ${row.number}: ${problem}`)
  })
  return rows.reduce<ImportedChecklist[]>(addRow, [])
}
