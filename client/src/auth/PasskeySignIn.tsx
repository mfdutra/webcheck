import { browserSupportsWebAuthn } from '@simplewebauthn/browser'
import { useMutation } from '@tanstack/react-query'
import { KeyRound } from 'lucide-react'
import { useState } from 'react'
import { errorMessage } from '../api.ts'
import { setUser, useOnline } from '../query.ts'
import { createAccount, signIn } from './passkey-client.ts'

export const PasskeySignIn = () => {
  const online = useOnline()
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const login = useMutation({ mutationFn: signIn, onSuccess: setUser })
  const signUp = useMutation({ mutationFn: createAccount, onSuccess: setUser })
  const busy = login.isPending || signUp.isPending || !online
  const error = login.error ?? signUp.error

  if (!browserSupportsWebAuthn()) {
    return (
      <p className="form-error" role="alert">
        This browser doesn’t support passkeys. Open WebCheck in an up-to-date browser over HTTPS.
      </p>
    )
  }

  const switchTo = (next: boolean) => {
    login.reset()
    signUp.reset()
    setCreating(next)
  }

  return (
    <div className="stack">
      {creating ? (
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault()
            signUp.mutate(name.trim())
          }}
        >
          <label className="field">
            Your name
            <input
              autoFocus
              required
              maxLength={80}
              autoComplete="name"
              pattern=".*\S.*"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <p className="hint">
            Your device will save a passkey, unlocked with your fingerprint, face or PIN. There is no
            password.
          </p>
          <button type="submit" className="button primary" disabled={busy}>
            <KeyRound size={18} aria-hidden /> Create account
          </button>
          <button type="button" className="button quiet" onClick={() => switchTo(false)}>
            I already have an account
          </button>
        </form>
      ) : (
        <>
          <button
            type="button"
            className="button primary"
            disabled={busy}
            onClick={() => login.mutate()}
          >
            <KeyRound size={18} aria-hidden /> Sign in with a passkey
          </button>
          <button type="button" className="button quiet" onClick={() => switchTo(true)}>
            Create an account
          </button>
        </>
      )}
      {error && (
        <p className="form-error" role="alert">
          {errorMessage(error)}
        </p>
      )}
    </div>
  )
}
