import { Link, useNavigate } from 'react-router'
import { AddForm } from '../components/AddForm.tsx'
import { LoadError } from '../components/LoadError.tsx'
import { ProgressStrip, totals } from '../components/ProgressStrip.tsx'
import { useOnline } from '../query.ts'
import { useChecklists, useCreateChecklist } from './queries.ts'

export const OverviewPage = () => {
  const online = useOnline()
  const navigate = useNavigate()
  const lists = useChecklists()
  const create = useCreateChecklist()

  return (
    <div className="page">
      <h1>Your lists</h1>
      <AddForm
        placeholder="New list name"
        action="Create list"
        maxLength={200}
        disabled={!online || create.isPending}
        onAdd={async (title) => {
          const { id } = await create.mutateAsync(title)
          await navigate(`/lists/${id}/edit`)
        }}
      />
      {!lists.data && (lists.isError || !online) && <LoadError onRetry={() => lists.refetch()} />}
      {lists.data?.length === 0 && (
        <p className="empty">No lists yet. Name your first one above, then add its sections.</p>
      )}
      <ul className="cards">
        {lists.data?.map(({ id, title, sections }) => {
          const { total, checked } = totals(sections)
          return (
            <li key={id}>
              <Link to={`/lists/${id}`} className="card">
                <span className="card-title">{title}</span>
                <ProgressStrip sections={sections} />
                <span className="hint">
                  {total === 0 ? 'No entries' : `${checked} of ${total} checked`}
                </span>
              </Link>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
