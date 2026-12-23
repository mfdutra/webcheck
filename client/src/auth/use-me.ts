import { useQuery } from '@tanstack/react-query'
import type { User } from '@webcheck/shared'
import { ApiError, api } from '../api.ts'

/** The signed-in user, or null when nobody is signed in. */
export const useMe = () =>
  useQuery({
    queryKey: ['me'],
    queryFn: () =>
      api.get<User>('/auth/me').catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 401) return null
        throw error
      }),
  })
