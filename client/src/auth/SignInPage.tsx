import { LoadError } from '../components/LoadError.tsx'
import { providerUi } from './providers.ts'
import { useProviders } from './use-providers.ts'

export const SignInPage = () => {
  const providers = useProviders()
  return (
    <main className="sign-in">
      <img src="/icon.svg" alt="" width="56" height="56" />
      <h1>WebCheck</h1>
      <p className="lead">Check lists you can run again and again.</p>
      {providers.isError && <LoadError onRetry={() => providers.refetch()} />}
      {providers.data?.map((id) => {
        const { SignIn } = providerUi[id]
        return <SignIn key={id} />
      })}
    </main>
  )
}
