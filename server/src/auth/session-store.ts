import type { SessionStore } from '@fastify/session'
import type { Session } from 'fastify'
import { and, eq, gt, lt, sql } from 'drizzle-orm'
import type { Db } from '../db/index.ts'
import { sessions } from '../db/schema.ts'

type Callback = (error?: unknown) => void

const settle = (work: Promise<unknown>, callback: Callback) => {
  work.then(() => callback(), callback)
}

const toRow = (session: Session) => ({
  userId: session.userId ?? null,
  data: session,
  expiresAt: new Date(session.cookie.expires ?? Date.now()),
})

/** Postgres store for @fastify/session, which requires an atomic compareAndSet. */
export const createSessionStore = (db: Db): SessionStore => ({
  get(id, callback) {
    db.select({ data: sessions.data })
      .from(sessions)
      .where(and(eq(sessions.id, id), gt(sessions.expiresAt, new Date())))
      .then(([row]) => callback(null, (row?.data as Session | undefined) ?? null), callback)
  },

  set(id, session, callback) {
    const row = toRow(session)
    settle(
      db
        .insert(sessions)
        .values({ id, ...row })
        .onConflictDoUpdate({ target: sessions.id, set: row })
        .execute(),
      callback,
    )
  },

  compareAndSet(id, expectedGeneration, session, callback) {
    const generation = sql`coalesce(${sessions.data} #>> '{__fastifySessionMetadata,generation}', ${sessions.id})`
    db.update(sessions)
      .set(toRow(session))
      .where(and(eq(sessions.id, id), eq(generation, expectedGeneration)))
      .returning({ id: sessions.id })
      .then(
        (rows) =>
          rows.length > 0
            ? callback()
            : callback(Object.assign(new Error('Session is gone or has changed'), { code: 'ENOENT' })),
        callback,
      )
  },

  destroy(id, callback) {
    settle(db.delete(sessions).where(eq(sessions.id, id)).execute(), callback)
  },
})

export const pruneExpiredSessions = (db: Db) =>
  db.delete(sessions).where(lt(sessions.expiresAt, new Date()))
