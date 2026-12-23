import rateLimit from '@fastify/rate-limit'
import { toWebRequest } from '@modelcontextprotocol/node'
import { createMcpHandler } from '@modelcontextprotocol/server'
import type { FastifyInstance } from 'fastify'
import type { Db } from '../db/index.ts'
import { InvalidToken } from '../errors.ts'
import { createMcpServer } from './tools.ts'
import { type TokenAccess, verifyToken } from './tokens.ts'

declare module 'fastify' {
  interface FastifyRequest {
    tokenAccess: TokenAccess | null
  }
}

/** The MCP endpoint, through which AI assistants use the app. It keeps no state between requests. */
export const mcpRoutes = async (app: FastifyInstance, { db }: { db: Db }) => {
  const handler = createMcpHandler(
    ({ authInfo }) =>
      createMcpServer(
        db,
        { userId: authInfo!.extra!.userId as string, canWrite: authInfo!.scopes.includes('write') },
        app.log,
      ),
    { onerror: (error) => app.log.warn(error) },
  )
  // Before the server waits for open connections, since some replies are long streams.
  app.addHook('preClose', () => handler.close())

  app.decorateRequest('tokenAccess', null)
  app.addHook('onRequest', async (request, reply) => {
    const [, token] = /^Bearer +(\S+)$/i.exec(request.headers.authorization ?? '') ?? []
    request.tokenAccess = (token && (await verifyToken(db, token))) || null
    if (!request.tokenAccess) {
      reply.header('WWW-Authenticate', 'Bearer')
      throw new InvalidToken()
    }
  })
  // By token, since many users of a hosted assistant share its addresses.
  await app.register(rateLimit, {
    max: 300,
    timeWindow: '1 minute',
    hook: 'preHandler',
    keyGenerator: (request) => request.tokenAccess!.id,
  })

  app.route({
    method: ['GET', 'POST', 'DELETE'],
    url: '/mcp',
    handler: async (request, reply) => {
      const { id, userId, canWrite } = request.tokenAccess!
      const response = await handler.fetch(await toWebRequest(request.raw, request.body), {
        parsedBody: request.body,
        authInfo: {
          token: '', // Not needed any more, so it goes no further.
          clientId: id,
          scopes: canWrite ? ['read', 'write'] : ['read'],
          extra: { userId },
        },
      })
      return reply.send(response)
    },
  })
}
