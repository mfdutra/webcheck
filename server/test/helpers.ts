import { randomUUID } from 'node:crypto'
import type { AuthProviderId } from '@webcheck/shared'
import { sql } from 'drizzle-orm'
import type { InjectOptions } from 'fastify'
import { buildApp } from '../src/app.ts'
import { passkeyProvider } from '../src/auth/passkey.ts'
import { type AuthProvider, signIn } from '../src/auth/provider.ts'
import { createUser } from '../src/auth/users.ts'
import type { Config } from '../src/config.ts'
import { createDb, migrateDb } from '../src/db/index.ts'
import { users } from '../src/db/schema.ts'

export const ORIGIN = 'http://localhost:5173'

export const config: Config = {
  databaseUrl:
    process.env.TEST_DATABASE_URL ?? 'postgres://webcheck:webcheck@localhost:5432/webcheck_test',
  sessionSecret: 'test-secret-that-is-at-least-32-characters',
  origin: ORIGIN,
  basePath: '/',
  rpId: 'localhost',
  port: 0,
  host: '127.0.0.1',
  trustProxy: 'loopback',
}

/** Signs in without a browser. Also proves that providers plug in independently. */
const testProvider: AuthProvider = {
  id: 'test' as AuthProviderId,
  countCredentials: async () => 0,
  routes: async (app, { db }) => {
    app.post('/login', async (request) => {
      const user = await createUser(db, { name: `Test ${randomUUID()}` })
      await signIn(request, user.id)
      return user
    })
  },
}

export const createTestApp = async () => {
  const db = createDb(config.databaseUrl)
  await migrateDb(db)
  await db.execute(sql`truncate ${users} cascade`)
  const app = await buildApp({ config, db, providers: [passkeyProvider, testProvider] })

  const createClient = () => {
    let cookie: string | undefined
    return async (method: InjectOptions['method'], url: string, payload?: object, headers = {}) => {
      const response = await app.inject({
        method,
        url: `/api${url}`,
        payload,
        headers: { origin: ORIGIN, ...(cookie && { cookie }), ...headers },
      })
      const [set] = response.cookies
      if (set) cookie = `${set.name}=${encodeURIComponent(set.value)}`
      return response
    }
  }

  return {
    app,
    db,
    createClient,
    signedInClient: async () => {
      const client = createClient()
      const { id } = (await client('POST', '/auth/test/login')).json<{ id: string }>()
      return { client, userId: id }
    },
    close: async () => {
      await app.close()
      await db.$client.end()
    },
  }
}
