import cookie from '@fastify/cookie'
import rateLimit from '@fastify/rate-limit'
import session from '@fastify/session'
import { authProviderIdSchema, userSchema } from '@webcheck/shared'
import { eq } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import type { ZodTypeProvider } from 'fastify-type-provider-zod'
import { z } from 'zod'
import { users } from '../db/schema.ts'
import { Unauthorized } from '../errors.ts'
import type { PendingCeremony } from './passkey.ts'
import type { AuthContext } from './provider.ts'
import { currentUserId } from './require-user.ts'
import { createSessionStore } from './session-store.ts'

declare module 'fastify' {
  interface Session {
    userId?: string
    passkey?: PendingCeremony
  }
}

const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000

export const registerSessions = async (app: FastifyInstance, { db, config }: AuthContext) => {
  await app.register(cookie)
  await app.register(session, {
    secret: config.sessionSecret,
    store: createSessionStore(db),
    cookieName: 'webcheck_session',
    saveUninitialized: false,
    // Only write when something changed, so that parallel requests cannot
    // overwrite a pending passkey challenge with an older copy of the session.
    rolling: false,
    cookie: {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: config.origin.startsWith('https:'),
      maxAge: SESSION_MAX_AGE_MS,
    },
  })
}

export const authRoutes = async (instance: FastifyInstance, context: AuthContext) => {
  const app = instance.withTypeProvider<ZodTypeProvider>()

  app.get(
    '/providers',
    { schema: { response: { 200: z.array(authProviderIdSchema) } } },
    async () => context.providers.map(({ id }) => id),
  )

  app.get('/me', { schema: { response: { 200: userSchema } } }, async (request) => {
    const [user] = await context.db
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(eq(users.id, currentUserId(request)))
    if (!user) throw new Unauthorized()
    return user
  })

  app.post('/logout', async (request, reply) => {
    await request.session.destroy()
    return reply.clearCookie('webcheck_session', { path: '/' }).code(204).send()
  })

  await Promise.all(
    context.providers.map((provider) =>
      app.register(
        async (scope) => {
          await scope.register(rateLimit, { max: 60, timeWindow: '1 minute' })
          await provider.routes(scope, context)
        },
        { prefix: `/${provider.id}` },
      ),
    ),
  )
}
