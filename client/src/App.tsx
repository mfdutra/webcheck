import { useIsRestoring } from '@tanstack/react-query'
import { CircleUser, WifiOff } from 'lucide-react'
import { Link, Navigate, Outlet, Route, Routes } from 'react-router'
import { AccountPage } from './auth/AccountPage.tsx'
import { SignInPage } from './auth/SignInPage.tsx'
import { useMe } from './auth/use-me.ts'
import { ChecklistPage } from './checklists/ChecklistPage.tsx'
import { EditPage } from './checklists/EditPage.tsx'
import { OverviewPage } from './checklists/OverviewPage.tsx'
import { LoadError } from './components/LoadError.tsx'
import { useOnline } from './query.ts'

const Layout = () => (
  <>
    <header className="topbar">
      <Link to="/" className="brand">
        <img src="/icon.svg" alt="" width="28" height="28" />
        WebCheck
      </Link>
      <Link to="/account" className="icon-button" aria-label="Account">
        <CircleUser />
      </Link>
    </header>
    <main>
      <Outlet />
    </main>
  </>
)

export const App = () => {
  const restoring = useIsRestoring()
  const online = useOnline()
  const me = useMe()

  const content = () => {
    if (restoring) return null
    if (me.data === undefined) {
      return me.isError || !online ? <LoadError onRetry={() => me.refetch()} /> : null
    }
    if (me.data === null) return <SignInPage />
    return (
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<OverviewPage />} />
          <Route path="lists/:id" element={<ChecklistPage />} />
          <Route path="lists/:id/edit" element={<EditPage />} />
          <Route path="account" element={<AccountPage user={me.data} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    )
  }

  return (
    <>
      {!online && (
        <p className="offline" role="status">
          <WifiOff size={16} aria-hidden /> WebCheck can’t be reached. Lists are read-only until you’re back online.
        </p>
      )}
      {content()}
    </>
  )
}
