import { randomUUID } from 'node:crypto'
import type { Checklist, Entry, EntryUpdate, Layout, Section } from '@webcheck/shared'
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm'
import type { Db, Tx } from '../db/index.ts'
import { checklists, entries, sections } from '../db/schema.ts'
import type { ImportedChecklist } from './csv.ts'

const sameIds = (a: string[], b: string[]) =>
  a.length === b.length && new Set(a).size === a.length && new Set(a).isSubsetOf(new Set(b))

/**
 * Every method takes the user ID and only touches rows that user owns. Methods
 * resolve to undefined when the target does not exist or belongs to someone else.
 */
export const createChecklistRepository = (db: Db | Tx) => {
  const ownedChecklist = (userId: string, id: string) =>
    and(eq(checklists.id, id), eq(checklists.userId, userId))

  const ownedSectionIds = (userId: string) =>
    db
      .select({ id: sections.id })
      .from(sections)
      .innerJoin(checklists, eq(checklists.id, sections.checklistId))
      .where(eq(checklists.userId, userId))

  const ownedSection = (userId: string, id: string) =>
    and(eq(sections.id, id), inArray(sections.id, ownedSectionIds(userId)))

  const ownedEntry = (userId: string, id: string) =>
    and(eq(entries.id, id), inArray(entries.sectionId, ownedSectionIds(userId)))

  const checklistShape = {
    columns: { id: true as const, title: true as const },
    with: {
      sections: {
        columns: { id: true as const, title: true as const },
        orderBy: [asc(sections.position), asc(sections.createdAt)],
        with: {
          entries: {
            columns: { id: true as const, text: true as const, checked: true as const },
            orderBy: [asc(entries.position), asc(entries.createdAt)],
          },
        },
      },
    },
  }

  return {
    list: (userId: string): Promise<Checklist[]> =>
      db.query.checklists.findMany({
        ...checklistShape,
        where: eq(checklists.userId, userId),
        orderBy: desc(checklists.createdAt),
      }),

    get: (userId: string, id: string): Promise<Checklist | undefined> =>
      db.query.checklists.findFirst({ ...checklistShape, where: ownedChecklist(userId, id) }),

    create: async (userId: string, title: string): Promise<Checklist> => {
      const [row] = await db
        .insert(checklists)
        .values({ userId, title })
        .returning({ id: checklists.id, title: checklists.title })
      return { ...row!, sections: [] }
    },

    /**
     * Adds whole lists at once, keeping their order: the first is shown first.
     * Resolves to their IDs.
     */
    addAll: (userId: string, lists: ImportedChecklist[]): Promise<string[]> => {
      const now = Date.now()
      const listRows = lists.map(({ title, sections }, index) => ({
        id: randomUUID(),
        title,
        // Lists are shown newest first.
        created_at: new Date(now - index).toISOString(),
        sections,
      }))
      const sectionRows = listRows.flatMap((list) =>
        list.sections.map(({ title, entries }, position) => ({
          id: randomUUID(),
          checklist_id: list.id,
          title,
          position,
          entries,
        })),
      )
      const entryRows = sectionRows.flatMap((section) =>
        section.entries.map((entry, position) => ({ ...entry, section_id: section.id, position })),
      )
      // Sent as JSON because a large import would exceed the limit on query parameters.
      return db.transaction(async (tx) => {
        await tx.execute(sql`
          insert into ${checklists} (id, user_id, title, created_at)
          select id, ${userId}::uuid, title, created_at
          from jsonb_to_recordset(${JSON.stringify(listRows)}::jsonb)
            as v(id uuid, title text, created_at timestamptz)`)
        await tx.execute(sql`
          insert into ${sections} (id, checklist_id, title, position)
          select id, checklist_id, title, position
          from jsonb_to_recordset(${JSON.stringify(sectionRows)}::jsonb)
            as v(id uuid, checklist_id uuid, title text, position int)`)
        await tx.execute(sql`
          insert into ${entries} (section_id, text, checked, position)
          select section_id, text, checked, position
          from jsonb_to_recordset(${JSON.stringify(entryRows)}::jsonb)
            as v(section_id uuid, text text, checked boolean, position int)`)
        return listRows.map(({ id }) => id)
      })
    },

    rename: async (userId: string, id: string, title: string) =>
      (
        await db
          .update(checklists)
          .set({ title })
          .where(ownedChecklist(userId, id))
          .returning({ id: checklists.id })
      )[0],

    remove: async (userId: string, id: string) =>
      (
        await db
          .delete(checklists)
          .where(ownedChecklist(userId, id))
          .returning({ id: checklists.id })
      )[0],

    /** Unticks every entry. */
    reset: (userId: string, id: string) =>
      db.transaction(async (tx) => {
        const [checklist] = await tx
          .select({ id: checklists.id })
          .from(checklists)
          .where(ownedChecklist(userId, id))
        if (!checklist) return undefined
        await tx
          .update(entries)
          .set({ checked: false })
          .where(
            and(
              eq(entries.checked, true),
              inArray(
                entries.sectionId,
                tx.select({ id: sections.id }).from(sections).where(eq(sections.checklistId, id)),
              ),
            ),
          )
        return checklist
      }),

    /**
     * Reorders sections and entries, moving entries between sections as needed.
     * Resolves to false when the layout does not list exactly the current rows.
     */
    setLayout: (userId: string, id: string, layout: Layout): Promise<boolean | undefined> =>
      db.transaction(async (tx) => {
        const [checklist] = await tx
          .select({ id: checklists.id })
          .from(checklists)
          .where(ownedChecklist(userId, id))
          .for('update')
        if (!checklist) return undefined

        const current = await tx.query.sections.findMany({
          columns: { id: true },
          where: eq(sections.checklistId, id),
          with: { entries: { columns: { id: true } } },
        })
        const sectionRows = layout.sections.map((section, position) => ({ id: section.id, position }))
        const entryRows = layout.sections.flatMap((section) =>
          section.entryIds.map((entryId, position) => ({
            id: entryId,
            section_id: section.id,
            position,
          })),
        )
        const matches =
          sameIds(
            sectionRows.map((row) => row.id),
            current.map((section) => section.id),
          ) &&
          sameIds(
            entryRows.map((row) => row.id),
            current.flatMap((section) => section.entries.map((entry) => entry.id)),
          )
        if (!matches) return false

        await tx.execute(sql`
          update ${sections} set position = v.position
          from jsonb_to_recordset(${JSON.stringify(sectionRows)}::jsonb) as v(id uuid, position int)
          where ${sections.id} = v.id`)
        await tx.execute(sql`
          update ${entries} set position = v.position, section_id = v.section_id
          from jsonb_to_recordset(${JSON.stringify(entryRows)}::jsonb)
            as v(id uuid, section_id uuid, position int)
          where ${entries.id} = v.id`)
        return true
      }),

    addSection: async (
      userId: string,
      checklistId: string,
      title: string,
    ): Promise<Section | undefined> => {
      const owned = await db.$count(checklists, ownedChecklist(userId, checklistId))
      if (owned === 0) return undefined
      const [row] = await db
        .insert(sections)
        .values({
          checklistId,
          title,
          position: sql`(select coalesce(max(s.position), -1) + 1 from ${sections} s where s.checklist_id = ${checklistId})`,
        })
        .returning({ id: sections.id, title: sections.title })
      return row && { ...row, entries: [] }
    },

    renameSection: async (userId: string, id: string, title: string) =>
      (
        await db
          .update(sections)
          .set({ title })
          .where(ownedSection(userId, id))
          .returning({ id: sections.id })
      )[0],

    removeSection: async (userId: string, id: string) =>
      (
        await db
          .delete(sections)
          .where(ownedSection(userId, id))
          .returning({ id: sections.id })
      )[0],

    /** Adds entries to the end of a section, in this order. */
    addEntries: async (
      userId: string,
      sectionId: string,
      texts: string[],
    ): Promise<Entry[] | undefined> => {
      const owned = await db.$count(sections, ownedSection(userId, sectionId))
      if (owned === 0) return undefined
      return db
        .insert(entries)
        .values(
          texts.map((text, index) => ({
            sectionId,
            text,
            position: sql`(select coalesce(max(e.position), -1) + 1 from ${entries} e where e.section_id = ${sectionId}) + ${index}::int`,
          })),
        )
        .returning({ id: entries.id, text: entries.text, checked: entries.checked })
    },

    /** Ticks or unticks several entries: all of them, or none if any is missing. */
    setChecked: (userId: string, ids: string[], checked: boolean): Promise<true | undefined> =>
      db.transaction(async (tx) => {
        const unique = [...new Set(ids)]
        const found = await tx
          .select({ id: entries.id })
          .from(entries)
          .where(and(inArray(entries.id, unique), inArray(entries.sectionId, ownedSectionIds(userId))))
          .for('update')
        if (found.length !== unique.length) return undefined
        await tx.update(entries).set({ checked }).where(inArray(entries.id, unique))
        return true
      }),

    updateEntry: async (userId: string, id: string, changes: EntryUpdate) =>
      (
        await db
          .update(entries)
          .set(changes)
          .where(ownedEntry(userId, id))
          .returning({ id: entries.id })
      )[0],

    removeEntry: async (userId: string, id: string) =>
      (
        await db.delete(entries).where(ownedEntry(userId, id)).returning({ id: entries.id })
      )[0],
  }
}
