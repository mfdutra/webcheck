import { useMutation } from '@tanstack/react-query'
import type { User } from '@webcheck/shared'
import { LogOut } from 'lucide-react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { api, errorMessage } from '../api.ts'
import { TransferSettings } from '../checklists/TransferSettings.tsx'
import { BackLink } from '../components/BackLink.tsx'
import { setUser, useOnline } from '../query.ts'
import { TokenSettings } from '../tokens/TokenSettings.tsx'
import { providerUi } from './providers.ts'
import { useProviders } from './use-providers.ts'

export const AccountPage = ({ user }: { user: User }) => {
  const online = useOnline()
  const navigate = useNavigate()
  const { data: providers = [] } = useProviders()
  const logout = useMutation({
    mutationFn: () => api.post<void>('/auth/logout'),
    onSuccess: async () => {
      await navigate('/')
      setUser(null)
    },
    onError: (error) => void toast.error(errorMessage(error)),
  })

  return (
    <div className="page narrow">
      <BackLink to="/">All lists</BackLink>
      <h1>{user.name}</h1>
      {providers.map((id) => {
        const { Settings } = providerUi[id]
        return <Settings key={id} />
      })}
      <TransferSettings />
      <TokenSettings />
      <button
        type="button"
        className="button"
        disabled={!online || logout.isPending}
        onClick={() => logout.mutate()}
      >
        <LogOut size={18} aria-hidden /> Sign out
      </button>
    </div>
  )
}
