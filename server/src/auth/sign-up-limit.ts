import type { FastifyInstance, FastifyRequest } from 'fastify'
import { TooManyRequests } from '../errors.ts'

const OPTIONS = {
  max: 5,
  timeWindow: '1 hour',
  // One customer usually gets a whole block of IPv6 addresses, not just one.
  ipv6Subnet: 60,
  // How many addresses to remember. Supported, but missing from the plugin's types.
  cache: 50_000,
}

/**
 * Limits how many accounts one address can create. Needs @fastify/rate-limit to
 * be registered on `app`. The counts are in memory, so they restart with the server.
 */
export const createSignUpLimit = (app: FastifyInstance) => {
  const limit = app.createRateLimit(OPTIONS)

  const check = async (request: FastifyRequest, options?: { increment: false }) => {
    const result = await limit(request, options)
    if (!result.isAllowed && result.isExceeded) {
      const minutes = Math.ceil(result.ttlInSeconds / 60)
      throw new TooManyRequests(
        `Too many accounts were created from your network. Please try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`,
      )
    }
  }

  return {
    /** Refuses early, without counting anything. */
    assertAllowed: (request: FastifyRequest) => check(request, { increment: false }),

    /** Runs `create`, counting it only if it succeeds. */
    count: async <T>(request: FastifyRequest, create: () => Promise<T>): Promise<T> => {
      await check(request)
      try {
        return await create()
      } catch (error) {
        await limit(request, { refund: true })
        throw error
      }
    },
  }
}
