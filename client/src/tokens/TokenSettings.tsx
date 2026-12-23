import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { AccessToken, AccessTokenCreate, AccessTokenCreated } from '@webcheck/shared'
import { Copy, Plus, Trash2 } from 'lucide-react'
import { useId, useState } from 'react'
import { toast } from 'sonner'
import { api, errorMessage } from '../api.ts'
import { ConfirmButton } from '../components/ConfirmButton.tsx'
import { useOnline } from '../query.ts'

const QUERY_KEY = ['tokens']

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' })

const CopyField = ({ label, value }: { label: string; value: string }) => {
  const id = useId()
  const copy = () =>
    navigator.clipboard.writeText(value).then(
      () => toast.success(`${label} copied.`),
      () => toast.error('Could not copy. Select the text and copy it instead.'),
    )
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="add-form">
        <input
          id={id}
          readOnly
          spellCheck={false}
          value={value}
          onFocus={(event) => event.target.select()}
        />
        <button
          type="button"
          className="button"
          aria-label={`Copy ${label.toLowerCase()}`}
          onClick={() => void copy()}
        >
          <Copy size={18} aria-hidden /> Copy
        </button>
      </div>
    </div>
  )
}

export const TokenSettings = () => {
  const online = useOnline()
  const client = useQueryClient()
  const [label, setLabel] = useState('')
  const [canWrite, setCanWrite] = useState(false)
  const { data: tokens = [] } = useQuery({
    queryKey: QUERY_KEY,
    queryFn: () => api.get<AccessToken[]>('/tokens'),
  })

  const callbacks = {
    onError: (error: Error) => void toast.error(errorMessage(error)),
    onSettled: () => client.invalidateQueries({ queryKey: QUERY_KEY }),
  }
  const create = useMutation({
    mutationFn: (body: AccessTokenCreate) => api.post<AccessTokenCreated>('/tokens', body),
    onSuccess: () => {
      setLabel('')
      setCanWrite(false)
    },
    ...callbacks,
  })
  const remove = useMutation({
    mutationFn: (id: string) => api.delete<void>(`/tokens/${id}`),
    ...callbacks,
  })

  return (
    <section className="panel">
      <h2>AI assistants</h2>
      <p className="hint">
        Let an assistant that supports MCP, such as Claude, use your lists. It needs the address below and an
        access token. Whatever it reads is sent to the company that runs it.
      </p>
      <CopyField label="Address" value={new URL('mcp', document.baseURI).href} />
      {tokens.length > 0 && (
        <ul className="rows">
          {tokens.map((token) => (
            <li key={token.id} className="row">
              <div className="grow">
                <div className="break">{token.label}</div>
                <span className="hint">
                  {token.canWrite ? 'Can change lists' : 'Read only'} · Added{' '}
                  {formatDate(token.createdAt)}
                  {token.lastUsedAt && ` · Last used ${formatDate(token.lastUsedAt)}`}
                </span>
              </div>
              <ConfirmButton
                className="icon-button"
                label={`Remove ${token.label}`}
                title={`Remove “${token.label}”?`}
                message="Anything that uses this access token will lose access to your lists."
                action="Remove token"
                disabled={!online}
                onConfirm={() => {
                  if (create.data?.id === token.id) create.reset()
                  remove.mutate(token.id)
                }}
              >
                <Trash2 size={18} />
              </ConfirmButton>
            </li>
          ))}
        </ul>
      )}
      {create.data ? (
        <div className="stack">
          <CopyField label="New access token" value={create.data.token} />
          <p className="hint">
            Copy it now: it won’t be shown again. Treat it like a password, since it opens your lists
            without a passkey.
          </p>
          <div className="button-row">
            <button type="button" className="button" onClick={() => create.reset()}>
              Done
            </button>
          </div>
        </div>
      ) : (
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault()
            create.mutate({ label: label.trim(), canWrite })
          }}
        >
          <label className="field">
            Token name
            <input
              required
              maxLength={80}
              pattern=".*\S.*"
              placeholder="Claude on my laptop"
              disabled={!online}
              value={label}
              onChange={(event) => setLabel(event.target.value)}
            />
          </label>
          <label className="check-field">
            <input
              type="checkbox"
              disabled={!online}
              checked={canWrite}
              onChange={(event) => setCanWrite(event.target.checked)}
            />
            Allow it to create lists, add to them, and check entries
          </label>
          <div className="button-row">
            <button type="submit" className="button" disabled={!online || create.isPending}>
              <Plus size={18} aria-hidden /> Create access token
            </button>
          </div>
        </form>
      )}
    </section>
  )
}
