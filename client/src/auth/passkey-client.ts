import { startAuthentication, startRegistration, WebAuthnError } from '@simplewebauthn/browser'
import type { Passkey, User } from '@webcheck/shared'
import { api } from '../api.ts'

type RegistrationOptions = Parameters<typeof startRegistration>[0]['optionsJSON']
type AuthenticationOptions = Parameters<typeof startAuthentication>[0]['optionsJSON']

const BASE = '/auth/passkey'

const explain = (error: unknown): never => {
  if (error instanceof WebAuthnError && error.code === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED') {
    throw new Error('This device already has a passkey for your account.')
  }
  if (error instanceof Error && ['NotAllowedError', 'AbortError'].includes(error.name)) {
    throw new Error('The passkey request was cancelled or timed out.')
  }
  throw error
}

const register = async <T>(path: string, body?: object) => {
  const optionsJSON = await api.post<RegistrationOptions>(`${path}/options`, body)
  const response = await startRegistration({ optionsJSON }).catch(explain)
  return api.post<T>(`${path}/verify`, { response })
}

export const createAccount = (name: string) => register<User>(`${BASE}/register`, { name })

export const addPasskey = () => register<Passkey>(`${BASE}/credentials`)

export const signIn = async () => {
  const optionsJSON = await api.post<AuthenticationOptions>(`${BASE}/login/options`)
  const response = await startAuthentication({ optionsJSON }).catch(explain)
  return api.post<User>(`${BASE}/login/verify`, { response })
}

const credential = (id: string) => `${BASE}/credentials/${encodeURIComponent(id)}`

export const listPasskeys = () => api.get<Passkey[]>(`${BASE}/credentials`)
export const renamePasskey = (id: string, label: string) =>
  api.patch<Passkey>(credential(id), { label })
export const removePasskey = (id: string) => api.delete<void>(credential(id))
