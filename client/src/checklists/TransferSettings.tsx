import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { ImportResult } from '@webcheck/shared'
import { Download, Upload } from 'lucide-react'
import { useRef } from 'react'
import { toast } from 'sonner'
import { api, errorMessage } from '../api.ts'
import { useOnline } from '../query.ts'

const saveFile = (file: Blob, name: string) => {
  const url = URL.createObjectURL(file)
  Object.assign(document.createElement('a'), { href: url, download: name }).click()
  // Some browsers read the URL only after the click has been handled.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

// The Swedish locale writes dates as YYYY-MM-DD.
const today = () => new Date().toLocaleDateString('sv')

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

export const TransferSettings = () => {
  const online = useOnline()
  const client = useQueryClient()
  const fileInput = useRef<HTMLInputElement>(null)
  const onError = (error: Error) => void toast.error(errorMessage(error))

  const exportLists = useMutation({
    mutationFn: () => api.download('/checklists/export'),
    onSuccess: (file) => saveFile(file, `webcheck-${today()}.csv`),
    onError,
  })
  const importLists = useMutation({
    mutationFn: (file: File) => api.upload<ImportResult>('/checklists/import', file, 'text/csv'),
    onSuccess: ({ lists, entries }) => {
      toast.success(
        `Imported ${plural(lists, 'list', 'lists')} with ${plural(entries, 'entry', 'entries')}.`,
      )
      return client.invalidateQueries({ queryKey: ['checklists'] })
    },
    onError,
  })

  return (
    <section className="panel">
      <h2>Export and import</h2>
      <p className="hint">
        Save all your lists as a CSV file, or add lists from one. Importing always creates new lists and
        leaves your existing ones alone.
      </p>
      <div className="button-row">
        <button
          type="button"
          className="button"
          disabled={!online || exportLists.isPending}
          onClick={() => exportLists.mutate()}
        >
          <Download size={18} aria-hidden /> Export CSV
        </button>
        <button
          type="button"
          className="button"
          disabled={!online || importLists.isPending}
          onClick={() => fileInput.current?.click()}
        >
          <Upload size={18} aria-hidden /> Import CSV
        </button>
        <input
          ref={fileInput}
          type="file"
          accept=".csv,text/csv"
          hidden
          aria-label="CSV file to import"
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) importLists.mutate(file)
            event.target.value = '' // So that the same file can be chosen again.
          }}
        />
      </div>
    </section>
  )
}
