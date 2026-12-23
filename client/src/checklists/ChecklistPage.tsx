import { type Checklist, sectionProgress } from '@webcheck/shared'
import { Check, Pencil, RotateCcw } from 'lucide-react'
import { Link, useParams } from 'react-router'
import { BackLink } from '../components/BackLink.tsx'
import { ConfirmButton } from '../components/ConfirmButton.tsx'
import { ProgressStrip, totals } from '../components/ProgressStrip.tsx'
import { useOnline } from '../query.ts'
import { ChecklistLoader } from './ChecklistLoader.tsx'
import { useChecklistEdits } from './queries.ts'

const ChecklistView = ({ list }: { list: Checklist }) => {
  const online = useOnline()
  const { updateEntry, reset } = useChecklistEdits(list.id)
  const progress = list.sections.map(sectionProgress)
  const { total, checked } = totals(progress)
  const done = total > 0 && checked === total

  const resetLabel = (
    <>
      <RotateCcw size={18} aria-hidden /> Reset
    </>
  )

  return (
    <div className="page narrow">
      <BackLink to="/">All lists</BackLink>
      <div className="title-row">
        <h1>{list.title}</h1>
        <Link to="edit" className="button">
          <Pencil size={18} aria-hidden /> Edit
        </Link>
      </div>

      {total === 0 && list.sections.length === 0 ? (
        <p className="empty">This list is empty. Choose Edit to add sections and entries.</p>
      ) : (
        <div className="progress">
          <ProgressStrip sections={progress} />
          <div className="progress-row">
            <span role="status">{done ? 'All done' : `${checked} of ${total} checked`}</span>
            {done ? (
              <button
                type="button"
                className="button primary"
                disabled={!online}
                onClick={() => reset.mutate()}
              >
                {resetLabel}
              </button>
            ) : (
              <ConfirmButton
                disabled={!online || checked === 0}
                title="Reset this list?"
                message="Every entry will be unchecked, ready for the next run."
                action="Reset list"
                onConfirm={() => reset.mutate()}
              >
                {resetLabel}
              </ConfirmButton>
            )}
          </div>
        </div>
      )}

      {list.sections.map((section, index) => (
        <section key={section.id} className="section" aria-labelledby={section.id}>
          <header className="section-header">
            <h2 id={section.id}>{section.title}</h2>
            <span className="hint">
              {progress[index]!.checked}/{section.entries.length}
            </span>
          </header>
          {section.entries.length === 0 && <p className="hint">No entries in this section.</p>}
          <ul className="entries">
            {section.entries.map(({ id, text, checked }) => (
              <li key={id}>
                <label className="entry">
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={!online}
                    onChange={(event) =>
                      updateEntry.mutate({ entryId: id, changes: { checked: event.target.checked } })
                    }
                  />
                  <span className="tick" aria-hidden>
                    <Check size={16} strokeWidth={3.5} />
                  </span>
                  <span className="entry-text">{text}</span>
                </label>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

export const ChecklistPage = () => {
  const { id } = useParams()
  return <ChecklistLoader id={id!}>{(list) => <ChecklistView list={list} />}</ChecklistLoader>
}
