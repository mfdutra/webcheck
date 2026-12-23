import { useQuery } from '@tanstack/react-query'
import type { AuthProviderId } from '@webcheck/shared'
import { api } from '../api.ts'

export const useProviders = () =>
  useQuery({
    queryKey: ['auth-providers'],
    queryFn: () => api.get<AuthProviderId[]>('/auth/providers'),
  })
