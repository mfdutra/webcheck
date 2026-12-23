import type { Checklist } from '@webcheck/shared'
import type { ReactNode } from 'react'
import { ApiError } from '../api.ts'
import { BackLink } from '../components/BackLink.tsx'
import { LoadError } from '../components/LoadError.tsx'
import { useOnline } from '../query.ts'
import { useChecklist } from './queries.ts'

type Props = { id: string; children: (list: Checklist) => ReactNode }

export const ChecklistLoader = ({ id, children }: Props) => {
  const online = useOnline()
  const { data, error, refetch } = useChecklist(id)
  const missing = error instanceof ApiError && [400, 404].includes(error.status)

  if (data && !missing) return children(data)
  if (!error && online) return null
  return (
    <div className="page narrow">
      <BackLink to="/">All lists</BackLink>
      {missing ? (
        <p className="empty">This list doesn’t exist. It may have been deleted.</p>
      ) : (
        <LoadError onRetry={() => refetch()} />
      )}
    </div>
  )
}
