import type { FastifyRequest } from 'fastify'
import { Unauthorized } from '../errors.ts'

export const currentUserId = (request: FastifyRequest): string => {
  const { userId } = request.session
  if (!userId) throw new Unauthorized()
  return userId
}

/** preHandler hook that rejects visitors who are not signed in. */
export const requireUser = async (request: FastifyRequest) => {
  currentUserId(request)
}
