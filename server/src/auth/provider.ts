import type { AuthProviderId } from '@webcheck/shared'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { Config } from '../config.ts'
import type { Db, Tx } from '../db/index.ts'

export type AuthContext = { db: Db; config: Config; providers: AuthProvider[] }

/**
 * A way to sign in. A provider owns its credential table and its routes, which
 * are mounted under /api/auth/<id>. Once it has verified who the visitor is, it
 * calls `signIn` and the rest of the app only ever sees `request.session.userId`.
 */
export type AuthProvider = {
  id: AuthProviderId
  routes: (app: FastifyInstance, context: AuthContext) => Promise<void>
  /** How many credentials of this kind the user can sign in with. */
  countCredentials: (tx: Tx, userId: string) => Promise<number>
}

/** Total credentials across providers, used to stop a user locking themselves out. */
export const countAllCredentials = async (providers: AuthProvider[], tx: Tx, userId: string) =>
  (await Promise.all(providers.map((provider) => provider.countCredentials(tx, userId)))).reduce(
    (total, count) => total + count,
    0,
  )

/** Starts an authenticated session, with a fresh ID to prevent session fixation. */
export const signIn = async (request: FastifyRequest, userId: string) => {
  await request.session.regenerate()
  request.session.userId = userId
}
