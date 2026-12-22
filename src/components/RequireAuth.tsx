import type { ReactNode } from 'react'
import { useAuth } from '../hooks/useAuth'
import { useTheme } from '../theme'
import { Login } from './Login'
import { PendingApproval } from './PendingApproval'

export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading, approved } = useAuth()
  const t = useTheme()

  if (loading || (user && approved === null)) {
    return (
      <div style={{
        minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: t.canvas, color: t.textMuted, fontFamily: 'Inter, sans-serif', fontSize: 14,
      }}>
        Cargando…
      </div>
    )
  }

  if (!user) return <Login />
  if (!approved) return <PendingApproval email={user.email} />

  return <>{children}</>
}
