import createError from '@fastify/error'

export const NotFound = createError('NOT_FOUND', '%s not found', 404)
export const Unauthorized = createError('UNAUTHORIZED', 'Sign in to continue', 401)
export const Forbidden = createError('FORBIDDEN', '%s', 403)
export const BadRequest = createError('BAD_REQUEST', '%s', 400)
export const TooManyRequests = createError('TOO_MANY_REQUESTS', '%s', 429)
export const Conflict = createError('CONFLICT', '%s', 409)
