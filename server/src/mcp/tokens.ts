import { createHash, randomBytes } from 'node:crypto'
import {
  accessTokenCreatedSchema,
  accessTokenCreateSchema,
  accessTokenSchema,
} from '@webcheck/shared'
import { and, asc, eq, isNull, lt, or } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import type { ZodTypeProvider } from 'fastify-type-provider-zod'
import { z } from 'zod'
import { currentUserId, requireUser } from '../auth/require-user.ts'
import type { Db } from '../db/index.ts'
import { accessTokens } from '../db/schema.ts'
import { found } from '../errors.ts'

/** Makes a leaked token easy to recognise. */
const PREFIX = 'webcheck_'
const LAST_USED_PRECISION_MS = 60_000

// A fast hash is enough: tokens are 256 random bits, so they cannot be guessed.
const hash = (token: string) => createHash('sha256').update(token).digest('hex')

const columns = {
  id: accessTokens.id,
  label: accessTokens.label,
  canWrite: accessTokens.canWrite,
  createdAt: accessTokens.createdAt,
  lastUsedAt: accessTokens.lastUsedAt,
}

const toAccessToken = (row: Pick<typeof accessTokens.$inferSelect, keyof typeof columns>) => ({
  ...row,
  createdAt: row.createdAt.toISOString(),
  lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
})

export type TokenAccess = { id: string; userId: string; canWrite: boolean }

/** Finds out who a token belongs to and what it may do. */
export const verifyToken = async (db: Db, token: string): Promise<TokenAccess | undefined> => {
  const [access] = await db
    .select({ id: accessTokens.id, userId: accessTokens.userId, canWrite: accessTokens.canWrite })
    .from(accessTokens)
    .where(eq(accessTokens.tokenHash, hash(token)))
  if (!access) return undefined
  const now = Date.now()
  await db
    .update(accessTokens)
    .set({ lastUsedAt: new Date(now) })
    .where(
      and(
        eq(accessTokens.id, access.id),
        or(
          isNull(accessTokens.lastUsedAt),
          lt(accessTokens.lastUsedAt, new Date(now - LAST_USED_PRECISION_MS)),
        ),
      ),
    )
  return access
}

/** Managing the signed-in user's tokens. */
export const tokenRoutes = async (instance: FastifyInstance, { db }: { db: Db }) => {
  const app = instance.withTypeProvider<ZodTypeProvider>()

  app.addHook('preHandler', requireUser)

  app.get(
    '/tokens',
    { schema: { response: { 200: z.array(accessTokenSchema) } } },
    async (request) =>
      (
        await db
          .select(columns)
          .from(accessTokens)
          .where(eq(accessTokens.userId, currentUserId(request)))
          .orderBy(asc(accessTokens.createdAt))
      ).map(toAccessToken),
  )

  app.post(
    '/tokens',
    { schema: { body: accessTokenCreateSchema, response: { 201: accessTokenCreatedSchema } } },
    async (request, reply) => {
      const token = PREFIX + randomBytes(32).toString('base64url')
      const [row] = await db
        .insert(accessTokens)
        .values({ ...request.body, userId: currentUserId(request), tokenHash: hash(token) })
        .returning(columns)
      return reply.code(201).send({ ...toAccessToken(row!), token })
    },
  )

  app.delete(
    '/tokens/:id',
    { schema: { params: z.object({ id: z.uuid() }) } },
    async (request, reply) => {
      const [deleted] = await db
        .delete(accessTokens)
        .where(
          and(
            eq(accessTokens.id, request.params.id),
            eq(accessTokens.userId, currentUserId(request)),
          ),
        )
        .returning({ id: accessTokens.id })
      found(deleted, 'Access token')
      return reply.code(204).send()
    },
  )
}
