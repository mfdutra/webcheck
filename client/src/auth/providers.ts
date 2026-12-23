import type { AuthProviderId } from '@webcheck/shared'
import type { ComponentType } from 'react'
import { PasskeySettings } from './PasskeySettings.tsx'
import { PasskeySignIn } from './PasskeySignIn.tsx'

type ProviderUi = {
  /** Shown on the sign-in page. */
  SignIn: ComponentType
  /** Shown on the account page, to manage credentials of this kind. */
  Settings: ComponentType
}

/** The UI for each sign-in method. The server decides which ones are enabled. */
export const providerUi: Record<AuthProviderId, ProviderUi> = {
  passkey: { SignIn: PasskeySignIn, Settings: PasskeySettings },
}
