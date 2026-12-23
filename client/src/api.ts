import { onlineManager } from '@tanstack/react-query'

export class ApiError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

const send = async (path: string, init: RequestInit): Promise<Response> => {
  const response = await fetch(`/api${path}`, init).catch(() => {
    onlineManager.setOnline(false)
    throw new ApiError(0, 'Could not reach the server. Check your connection and try again.')
  })
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw new ApiError(response.status, data?.message ?? 'Something went wrong. Please try again.')
  }
  return response
}

const request = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
  const response = await send(path, {
    method,
    ...(body !== undefined && {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  })
  return response.status === 204 ? (undefined as T) : response.json()
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body),
  put: <T>(path: string, body: unknown) => request<T>('PUT', path, body),
  patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, body),
  delete: <T>(path: string) => request<T>('DELETE', path),
  download: async (path: string) => (await send(path, {})).blob(),
  upload: async <T>(path: string, file: Blob, type: string): Promise<T> =>
    (await send(path, { method: 'POST', headers: { 'Content-Type': type }, body: file })).json(),
}

/** Whether the server answers at all, whoever is signed in. */
export const isReachable = () =>
  fetch('/api/auth/providers').then(
    (response) => response.ok,
    () => false,
  )

export const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : 'Something went wrong. Please try again.'
