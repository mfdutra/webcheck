import { useOnline } from '../query.ts'

type Props = { onRetry: () => void; message?: string }

export const LoadError = ({ onRetry, message }: Props) => {
  const online = useOnline()
  return (
    <div className="empty" role="alert">
      <p>
        {online
          ? (message ?? 'This couldn’t be loaded. Check your connection and try again.')
          : 'This isn’t saved on your device yet. Open it once while online to read it offline.'}
      </p>
      {online && (
        <button type="button" className="button" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  )
}
