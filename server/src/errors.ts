import createError from '@fastify/error'

export const NotFound = createError('NOT_FOUND', '%s not found', 404)
export const Unauthorized = createError('UNAUTHORIZED', 'Sign in to continue', 401)
export const InvalidToken = createError(
  'INVALID_TOKEN',
  'This access token is missing, wrong or has been removed',
  401,
)
export const Forbidden = createError('FORBIDDEN', '%s', 403)
export const BadRequest = createError('BAD_REQUEST', '%s', 400)
export const TooManyRequests = createError('TOO_MANY_REQUESTS', '%s', 429)
export const Conflict = createError('CONFLICT', '%s', 409)

/** Unwraps a repository result, which is undefined when the target is missing or someone else's. */
export const found = <T>(value: T | undefined, what: string): T => {
  if (value === undefined) throw new NotFound(what)
  return value
}
