import { type ReactNode, useId, useRef } from 'react'

type Props = {
  children: ReactNode
  /** Accessible name, needed when the button only shows an icon. */
  label?: string
  className?: string
  disabled?: boolean
  title: string
  message: string
  action: string
  onConfirm: () => void
}

/** A button that asks for confirmation in a modal before acting. */
export const ConfirmButton = ({
  children,
  label,
  className = 'button',
  disabled,
  title,
  message,
  action,
  onConfirm,
}: Props) => {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  return (
    <>
      <button
        type="button"
        className={className}
        aria-label={label}
        disabled={disabled}
        onClick={() => dialog.current?.showModal()}
      >
        {children}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        onClick={(event) => event.target === event.currentTarget && event.currentTarget.close()}
      >
        <form method="dialog" className="dialog-body">
          <h2 id={titleId}>{title}</h2>
          <p>{message}</p>
          <div className="dialog-actions">
            <button type="submit" className="button">
              Cancel
            </button>
            <button type="submit" className="button danger" onClick={onConfirm}>
              {action}
            </button>
          </div>
        </form>
      </dialog>
    </>
  )
}
