import { type CallToolResult, McpServer } from '@modelcontextprotocol/server'
import { entryTextSchema, titleSchema } from '@webcheck/shared'
import type { FastifyBaseLogger } from 'fastify'
import { z } from 'zod'
import { createChecklistRepository } from '../checklists/repository.ts'
import type { Db } from '../db/index.ts'
import { found } from '../errors.ts'
import type { TokenAccess } from './tokens.ts'

const INSTRUCTIONS = `WebCheck holds the user's reusable check lists. A list has sections, and a section has entries that can be checked. A list is meant to be run many times: resetting it unchecks every entry and keeps the list. Use list_checklists to find a list's ID, and get_checklist for the IDs of its sections and entries.`

const texts = z.array(entryTextSchema)

/** Describes the tools for one request, limited to what its token allows. */
export const createMcpServer = (
  db: Db,
  { userId, canWrite }: Pick<TokenAccess, 'userId' | 'canWrite'>,
  log: FastifyBaseLogger,
) => {
  const server = new McpServer(
    { name: 'webcheck', title: 'WebCheck', version: '1.0.0' },
    { instructions: INSTRUCTIONS },
  )
  const repository = createChecklistRepository(db)

  const getChecklist = async (id: string) => found(await repository.get(userId, id), 'Check list')

  /** Replies with JSON. Only errors meant for the user reach the assistant. */
  const respond = async (work: () => Promise<unknown>): Promise<CallToolResult> => {
    try {
      return { content: [{ type: 'text', text: JSON.stringify(await work()) }] }
    } catch (error) {
      const { statusCode = 500, message } = error as Error & { statusCode?: number }
      if (statusCode >= 500) log.error(error)
      return {
        isError: true,
        content: [{ type: 'text', text: statusCode >= 500 ? 'Something went wrong' : message }],
      }
    }
  }

  server.registerTool(
    'list_checklists',
    {
      title: 'List check lists',
      description: 'Lists all check lists, newest first, with how many entries are checked.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () =>
      respond(async () =>
        (await repository.list(userId)).map(({ id, title, sections }) => {
          const entries = sections.flatMap((section) => section.entries)
          return {
            id,
            title,
            entries: entries.length,
            checked: entries.filter((entry) => entry.checked).length,
          }
        }),
      ),
  )

  server.registerTool(
    'get_checklist',
    {
      title: 'Read a check list',
      description: 'Reads one check list with its sections and entries, in order.',
      inputSchema: z.object({ checklistId: z.uuid() }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ checklistId }) => respond(() => getChecklist(checklistId)),
  )

  if (!canWrite) return server

  const adds = { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
  const changes = { ...adds, idempotentHint: true }

  server.registerTool(
    'create_checklist',
    {
      title: 'Create a check list',
      description:
        'Creates a check list with all its sections and entries, unchecked. Always adds a new list, even if one has the same title.',
      inputSchema: z.object({
        title: titleSchema,
        sections: z.array(z.object({ title: titleSchema, entries: texts })),
      }),
      annotations: adds,
    },
    ({ title, sections }) =>
      respond(async () => {
        const [id] = await repository.addAll(userId, [
          {
            title,
            sections: sections.map((section) => ({
              title: section.title,
              entries: section.entries.map((text) => ({ text, checked: false })),
            })),
          },
        ])
        return getChecklist(id!)
      }),
  )

  server.registerTool(
    'add_section',
    {
      title: 'Add a section',
      description: 'Adds a section, with any entries, to the end of a check list.',
      inputSchema: z.object({ checklistId: z.uuid(), title: titleSchema, entries: texts.default([]) }),
      annotations: adds,
    },
    ({ checklistId, title, entries }) =>
      respond(() =>
        db.transaction(async (tx) => {
          const lists = createChecklistRepository(tx)
          const section = found(await lists.addSection(userId, checklistId, title), 'Check list')
          return entries.length === 0
            ? section
            : { ...section, entries: await lists.addEntries(userId, section.id, entries) }
        }),
      ),
  )

  server.registerTool(
    'add_entries',
    {
      title: 'Add entries',
      description: 'Adds entries to the end of an existing section, in the given order.',
      inputSchema: z.object({ sectionId: z.uuid(), entries: texts.min(1) }),
      annotations: adds,
    },
    ({ sectionId, entries }) =>
      respond(async () => found(await repository.addEntries(userId, sectionId, entries), 'Section')),
  )

  server.registerTool(
    'check_entries',
    {
      title: 'Check or uncheck entries',
      description: 'Checks or unchecks entries. Changes nothing if any of them does not exist.',
      inputSchema: z.object({ entryIds: z.array(z.uuid()).min(1), checked: z.boolean() }),
      annotations: changes,
    },
    ({ entryIds, checked }) =>
      respond(async () => {
        found(await repository.setChecked(userId, entryIds, checked), 'At least one entry was')
        return { done: true }
      }),
  )

  server.registerTool(
    'reset_checklist',
    {
      title: 'Reset a check list',
      description: 'Unchecks every entry of a check list, to run it again from the start.',
      inputSchema: z.object({ checklistId: z.uuid() }),
      annotations: { ...changes, destructiveHint: true },
    },
    ({ checklistId }) =>
      respond(async () => {
        found(await repository.reset(userId, checklistId), 'Check list')
        return { done: true }
      }),
  )

  return server
}
