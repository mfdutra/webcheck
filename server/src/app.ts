import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import helmet from '@fastify/helmet'
import fastifyStatic from '@fastify/static'
import Fastify, { type FastifyServerOptions } from 'fastify'
import {
  hasZodFastifySchemaValidationErrors,
  serializerCompiler,
  validatorCompiler,
} from 'fastify-type-provider-zod'
import { authRoutes, registerSessions } from './auth/index.ts'
import { passkeyProvider } from './auth/passkey.ts'
import type { AuthProvider } from './auth/provider.ts'
import { checklistRoutes } from './checklists/routes.ts'
import type { Config } from './config.ts'
import type { Db } from './db/index.ts'
import { Forbidden, NotFound } from './errors.ts'

const CLIENT_DIST = fileURLToPath(new URL('../../client/dist', import.meta.url))
const SAFE_METHODS = ['GET', 'HEAD', 'OPTIONS']

type AppOptions = {
  config: Config
  db: Db
  /** Enabled sign-in methods. Add an OIDC provider to this list later. */
  providers?: AuthProvider[]
  logger?: FastifyServerOptions['logger']
}

export const buildApp = async ({
  config,
  db,
  providers = [passkeyProvider],
  logger = false,
}: AppOptions) => {
  const app = Fastify({ logger, trustProxy: config.trustProxy })
  app.setValidatorCompiler(validatorCompiler)
  app.setSerializerCompiler(serializerCompiler)

  app.setErrorHandler((error: Error & { statusCode?: number; code?: string }, request, reply) => {
    if (hasZodFastifySchemaValidationErrors(error)) {
      return reply.code(400).send({ code: 'BAD_REQUEST', message: 'Invalid request' })
    }
    const status = error.statusCode ?? 500
    if (status >= 500) {
      request.log.error(error)
      return reply.code(500).send({ code: 'INTERNAL', message: 'Something went wrong' })
    }
    return reply.code(status).send({ code: error.code, message: error.message })
  })

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        // Sonner and dnd-kit set inline styles.
        styleSrc: ["'self'", "'unsafe-inline'"],
        fontSrc: ["'self'"],
        upgradeInsecureRequests: config.origin.startsWith('https:') ? [] : null,
      },
    },
    strictTransportSecurity: config.origin.startsWith('https:'),
  })

  await app.register(
    async (api) => {
      const context = { db, config, providers }

      // CSRF defence on top of the SameSite cookie.
      api.addHook('onRequest', async (request) => {
        const { origin } = request.headers
        if (origin && origin !== config.origin && !SAFE_METHODS.includes(request.method)) {
          throw new Forbidden('Cross-origin request refused')
        }
      })
      api.addHook('onSend', async (_request, reply) => {
        reply.header('Cache-Control', 'no-store')
      })
      api.setNotFoundHandler(async () => {
        throw new NotFound('Route')
      })

      await registerSessions(api, context)
      await api.register(authRoutes, { ...context, prefix: '/auth' })
      await api.register(checklistRoutes, context)
    },
    { prefix: '/api' },
  )

  // In development Vite serves the client; in production this process does.
  if (existsSync(CLIENT_DIST)) {
    await app.register(fastifyStatic, {
      root: CLIENT_DIST,
      setHeaders: (reply, path) => {
        reply.header(
          'Cache-Control',
          path.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
        )
      },
    })
    app.setNotFoundHandler((request, reply) =>
      request.method === 'GET' && request.headers.accept?.includes('text/html')
        ? reply.sendFile('index.html')
        : reply.code(404).send({ code: 'NOT_FOUND', message: 'Not found' }),
    )
  }

  return app
}
