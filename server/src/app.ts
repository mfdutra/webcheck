import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import helmet from '@fastify/helmet'
import fastifyStatic from '@fastify/static'
import Fastify, {
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
  type FastifyServerOptions,
} from 'fastify'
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
import { mcpRoutes } from './mcp/routes.ts'
import { tokenRoutes } from './mcp/tokens.ts'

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
  const { basePath } = config
  const app = Fastify({
    logger,
    trustProxy: config.trustProxy,
    // Routes are defined without the base path. Removing it here means that it
    // does not matter whether the proxy has already done so.
    rewriteUrl: ({ url = '/' }) =>
      url.startsWith(basePath) ? url.slice(basePath.length - 1) : url,
  })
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
    // The app may share its domain, so it must not decide for the subdomains.
    strictTransportSecurity: config.origin.startsWith('https:') && { includeSubDomains: false },
  })

  const guard = (scope: FastifyInstance) => {
    // CSRF defence on top of the SameSite cookie. The MCP specification asks for it too.
    scope.addHook('onRequest', async (request) => {
      const { origin } = request.headers
      if (origin && origin !== config.origin && !SAFE_METHODS.includes(request.method)) {
        throw new Forbidden('Cross-origin request refused')
      }
    })
    scope.addHook('onSend', async (_request, reply) => {
      reply.header('Cache-Control', 'no-store')
    })
  }

  await app.register(
    async (api) => {
      const context = { db, config, providers }

      guard(api)
      api.setNotFoundHandler(async () => {
        throw new NotFound('Route')
      })

      await registerSessions(api, context)
      await api.register(authRoutes, { ...context, prefix: '/auth' })
      await api.register(checklistRoutes, context)
      await api.register(tokenRoutes, context)
    },
    { prefix: '/api' },
  )

  // Outside /api, so that it never sees sessions: only access tokens work here.
  await app.register(async (scope) => {
    guard(scope)
    await scope.register(mcpRoutes, { db })
  })

  // In development Vite serves the client; in production this process does.
  if (existsSync(CLIENT_DIST)) {
    const page = readFileSync(`${CLIENT_DIST}/index.html`, 'utf8').replace(
      '<base href="/"',
      () => `<base href="${basePath}"`,
    )
    const sendPage = (_request: FastifyRequest, reply: FastifyReply) =>
      reply.type('text/html; charset=utf-8').header('Cache-Control', 'no-cache').send(page)

    app.get('/', sendPage)
    app.get('/index.html', sendPage)
    if (basePath !== '/') {
      app.get(basePath.slice(0, -1), (_request, reply) => reply.redirect(basePath))
    }
    await app.register(fastifyStatic, {
      root: CLIENT_DIST,
      index: false,
      setHeaders: (reply, path) => {
        reply.header(
          'Cache-Control',
          path.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
        )
      },
    })
    app.setNotFoundHandler((request, reply) =>
      request.method === 'GET' && request.headers.accept?.includes('text/html')
        ? sendPage(request, reply)
        : reply.code(404).send({ code: 'NOT_FOUND', message: 'Not found' }),
    )
  }

  return app
}
