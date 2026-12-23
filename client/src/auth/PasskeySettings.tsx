import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { errorMessage } from '../api.ts'
import { ConfirmButton } from '../components/ConfirmButton.tsx'
import { EditableText } from '../components/EditableText.tsx'
import { useOnline } from '../query.ts'
import { addPasskey, listPasskeys, removePasskey, renamePasskey } from './passkey-client.ts'

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' })

export const PasskeySettings = () => {
  const online = useOnline()
  const client = useQueryClient()
  const { data: passkeys = [] } = useQuery({ queryKey: ['passkeys'], queryFn: listPasskeys })

  const callbacks = {
    onError: (error: Error) => void toast.error(errorMessage(error)),
    onSettled: () => client.invalidateQueries({ queryKey: ['passkeys'] }),
  }
  const add = useMutation({ mutationFn: addPasskey, ...callbacks })
  const remove = useMutation({ mutationFn: removePasskey, ...callbacks })
  const rename = useMutation({
    mutationFn: ({ id, label }: { id: string; label: string }) => renamePasskey(id, label),
    ...callbacks,
  })

  return (
    <section className="panel">
      <h2>Passkeys</h2>
      <p className="hint">
        A passkey is the only way into your account. Add one on a second device so that losing this one
        doesn’t lock you out.
      </p>
      <ul className="rows">
        {passkeys.map(({ id, label, createdAt, lastUsedAt }) => (
          <li key={id} className="row">
            <div className="grow">
              <EditableText
                value={label}
                label="Passkey name"
                maxLength={80}
                disabled={!online}
                onSave={(next) => rename.mutate({ id, label: next })}
              />
              <span className="hint">
                Added {formatDate(createdAt)}
                {lastUsedAt && ` · Last used ${formatDate(lastUsedAt)}`}
              </span>
            </div>
            {passkeys.length > 1 && (
              <ConfirmButton
                className="icon-button"
                label={`Remove ${label}`}
                title={`Remove “${label}”?`}
                message="It will no longer sign you in, and your other devices will be signed out. Access tokens keep working until you remove them."
                action="Remove passkey"
                disabled={!online}
                onConfirm={() => remove.mutate(id)}
              >
                <Trash2 size={18} />
              </ConfirmButton>
            )}
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="button"
        disabled={!online || add.isPending}
        onClick={() => add.mutate()}
      >
        <Plus size={18} aria-hidden /> Add a passkey
      </button>
    </section>
  )
}
