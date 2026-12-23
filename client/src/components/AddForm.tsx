import { Plus } from 'lucide-react'
import { useState } from 'react'

type Props = {
  placeholder: string
  action: string
  maxLength: number
  disabled?: boolean
  autoFocus?: boolean
  /** Rejects when the item could not be added, so the text can be restored. */
  onAdd: (text: string) => Promise<unknown>
}

/** A single field that clears on submit, ready for the next item. */
export const AddForm = ({ placeholder, action, maxLength, disabled, autoFocus, onAdd }: Props) => {
  const [text, setText] = useState('')
  return (
    <form
      className="add-form"
      onSubmit={(event) => {
        event.preventDefault()
        const value = text.trim()
        if (!value) return
        setText('')
        onAdd(value).catch(() => setText((current) => current || value))
      }}
    >
      <input
        aria-label={placeholder}
        placeholder={placeholder}
        maxLength={maxLength}
        disabled={disabled}
        autoFocus={autoFocus}
        enterKeyHint="done"
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <button type="submit" className="button" disabled={disabled || !text.trim()}>
        <Plus size={18} aria-hidden /> {action}
      </button>
    </form>
  )
}
