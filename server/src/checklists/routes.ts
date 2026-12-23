import {
  checklistSchema,
  checklistSummarySchema,
  entryCreateSchema,
  entrySchema,
  entryUpdateSchema,
  importResultSchema,
  layoutSchema,
  sectionProgress,
  sectionSchema,
  titleBodySchema,
} from '@webcheck/shared'
import type { FastifyInstance } from 'fastify'
import type { ZodTypeProvider } from 'fastify-type-provider-zod'
import { z } from 'zod'
import { currentUserId, requireUser } from '../auth/require-user.ts'
import type { Db } from '../db/index.ts'
import { Conflict, NotFound } from '../errors.ts'
import { fromCsv, toCsv } from './csv.ts'
import { createChecklistRepository } from './repository.ts'

const MAX_IMPORT_BYTES = 5 * 1024 * 1024

const found = <T>(value: T | undefined, what: string): T => {
  if (value === undefined) throw new NotFound(what)
  return value
}

export const checklistRoutes = async (instance: FastifyInstance, { db }: { db: Db }) => {
  const app = instance.withTypeProvider<ZodTypeProvider>()
  const repository = createChecklistRepository(db)
  const params = z.object({ id: z.uuid() })

  app.addHook('preHandler', requireUser)

  /* Check lists */

  app.get(
    '/checklists',
    { schema: { response: { 200: z.array(checklistSummarySchema) } } },
    async (request) =>
      (await repository.list(currentUserId(request))).map(({ sections, ...checklist }) => ({
        ...checklist,
        sections: sections.map(sectionProgress),
      })),
  )

  app.post(
    '/checklists',
    { schema: { body: titleBodySchema, response: { 201: checklistSchema } } },
    async (request, reply) =>
      reply
        .code(201)
        .send(await repository.create(currentUserId(request), request.body.title)),
  )

  app.get(
    '/checklists/:id',
    { schema: { params, response: { 200: checklistSchema } } },
    async (request) =>
      found(await repository.get(currentUserId(request), request.params.id), 'Check list'),
  )

  app.patch(
    '/checklists/:id',
    { schema: { params, body: titleBodySchema } },
    async (request, reply) => {
      found(
        await repository.rename(currentUserId(request), request.params.id, request.body.title),
        'Check list',
      )
      return reply.code(204).send()
    },
  )

  app.delete('/checklists/:id', { schema: { params } }, async (request, reply) => {
    found(await repository.remove(currentUserId(request), request.params.id), 'Check list')
    return reply.code(204).send()
  })

  app.post('/checklists/:id/reset', { schema: { params } }, async (request, reply) => {
    found(await repository.reset(currentUserId(request), request.params.id), 'Check list')
    return reply.code(204).send()
  })

  app.put(
    '/checklists/:id/layout',
    { schema: { params, body: layoutSchema } },
    async (request, reply) => {
      const applied = found(
        await repository.setLayout(currentUserId(request), request.params.id, request.body),
        'Check list',
      )
      if (!applied) throw new Conflict('This list was changed elsewhere. Please try again.')
      return reply.code(204).send()
    },
  )

  /* CSV export and import */

  app.addContentTypeParser('text/csv', { parseAs: 'buffer' }, (_request, body, done) =>
    done(null, body),
  )

  app.get('/checklists/export', async (request, reply) =>
    reply
      .type('text/csv; charset=utf-8')
      .header('Content-Disposition', 'attachment; filename="webcheck.csv"')
      .send(toCsv(await repository.list(currentUserId(request)))),
  )

  app.post(
    '/checklists/import',
    {
      bodyLimit: MAX_IMPORT_BYTES,
      schema: { body: z.instanceof(Buffer), response: { 201: importResultSchema } },
    },
    async (request, reply) => {
      const lists = fromCsv(request.body)
      await repository.addAll(currentUserId(request), lists)
      return reply.code(201).send({
        lists: lists.length,
        entries: lists.flatMap((list) => list.sections.flatMap((section) => section.entries)).length,
      })
    },
  )

  /* Sections */

  app.post(
    '/checklists/:id/sections',
    { schema: { params, body: titleBodySchema, response: { 201: sectionSchema } } },
    async (request, reply) =>
      reply
        .code(201)
        .send(
          found(
            await repository.addSection(
              currentUserId(request),
              request.params.id,
              request.body.title,
            ),
            'Check list',
          ),
        ),
  )

  app.patch(
    '/sections/:id',
    { schema: { params, body: titleBodySchema } },
    async (request, reply) => {
      found(
        await repository.renameSection(
          currentUserId(request),
          request.params.id,
          request.body.title,
        ),
        'Section',
      )
      return reply.code(204).send()
    },
  )

  app.delete('/sections/:id', { schema: { params } }, async (request, reply) => {
    found(await repository.removeSection(currentUserId(request), request.params.id), 'Section')
    return reply.code(204).send()
  })

  /* Entries */

  app.post(
    '/sections/:id/entries',
    { schema: { params, body: entryCreateSchema, response: { 201: entrySchema } } },
    async (request, reply) =>
      reply
        .code(201)
        .send(
          found(
            await repository.addEntry(currentUserId(request), request.params.id, request.body.text),
            'Section',
          ),
        ),
  )

  app.patch(
    '/entries/:id',
    { schema: { params, body: entryUpdateSchema } },
    async (request, reply) => {
      found(
        await repository.updateEntry(currentUserId(request), request.params.id, request.body),
        'Entry',
      )
      return reply.code(204).send()
    },
  )

  app.delete('/entries/:id', { schema: { params } }, async (request, reply) => {
    found(await repository.removeEntry(currentUserId(request), request.params.id), 'Entry')
    return reply.code(204).send()
  })
}
