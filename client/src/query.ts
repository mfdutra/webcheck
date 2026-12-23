import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister'
import { MutationCache, onlineManager, QueryCache, QueryClient } from '@tanstack/react-query'
import type { PersistQueryClientOptions } from '@tanstack/react-query-persist-client'
import type { User } from '@webcheck/shared'
import { del, get, set } from 'idb-keyval'
import { useSyncExternalStore } from 'react'
import { ApiError, isReachable } from './api.ts'

const PROBE_INTERVAL_MS = 5000

// "Online" means that the server can be reached. The browser's own flag is not
// enough: it stays true on Wi-Fi without internet, or when the server is down.
// So a failed request takes the app offline (see api.ts) and a probe brings it back.
onlineManager.setOnline(navigator.onLine)

const probe = async () => {
  if (!onlineManager.isOnline() && (await isReachable())) onlineManager.setOnline(true)
}
setInterval(() => void probe(), PROBE_INTERVAL_MS)
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void probe()
})

const onError = (error: unknown) => {
  // Once is enough: late replies from an ended session must not clear anything again.
  const signedIn = queryClient.getQueryData(['me']) !== null
  if (error instanceof ApiError && error.status === 401 && signedIn) setUser(null)
}

/** Queries that hold nothing about the user. */
const PUBLIC_KEYS: unknown[] = ['me', 'auth-providers']

export const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError }),
  mutationCache: new MutationCache({ onError }),
  defaultOptions: {
    queries: {
      // Keep everything in memory so that it stays in the offline copy too.
      gcTime: Infinity,
      retry: (failures, error) =>
        failures < 2 && !(error instanceof ApiError && error.status >= 400 && error.status < 500),
    },
    // Fail at once instead of queueing: the app is read-only offline.
    mutations: { networkMode: 'always' },
  },
})

/** Switches user, dropping everything cached for the previous one. */
export const setUser = (user: User | null) => {
  queryClient.removeQueries({ predicate: ({ queryKey }) => !PUBLIC_KEYS.includes(queryKey[0]) })
  queryClient.setQueryData(['me'], user)
}

/** Saves query results to IndexedDB so that opened lists can be read offline. */
export const persistOptions: Omit<PersistQueryClientOptions, 'queryClient'> = {
  persister: createAsyncStoragePersister({
    key: 'webcheck-cache',
    storage: {
      getItem: async (key) => (await get<string>(key)) ?? null,
      setItem: (key, value) => set(key, value),
      removeItem: (key) => del(key),
    },
  }),
  maxAge: 30 * 24 * 60 * 60 * 1000,
  buster: '1',
}

export const useOnline = () =>
  useSyncExternalStore(
    (notify) => onlineManager.subscribe(notify),
    () => onlineManager.isOnline(),
  )
