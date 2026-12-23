import { useEffect, useState } from 'react'

type Props = {
  value: string
  label: string
  maxLength: number
  className?: string
  disabled?: boolean
  onSave: (value: string) => void
}

/** Text edited in place: saves on Enter or blur, reverts on Escape or when emptied. */
export const EditableText = ({
  value,
  label,
  maxLength,
  className = '',
  disabled,
  onSave,
}: Props) => {
  const [draft, setDraft] = useState(value)
  useEffect(() => setDraft(value), [value])

  const save = () => {
    const next = draft.trim()
    setDraft(next || value)
    if (next && next !== value) onSave(next)
  }

  return (
    <textarea
      rows={1}
      className={`editable ${className}`}
      aria-label={label}
      maxLength={maxLength}
      disabled={disabled}
      value={draft}
      onChange={(event) => setDraft(event.target.value.replace(/\s*\n\s*/g, ' '))}
      onBlur={save}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return
        if (event.key === 'Enter') {
          event.preventDefault()
          event.currentTarget.blur()
        }
        if (event.key === 'Escape') setDraft(value)
      }}
    />
  )
}
