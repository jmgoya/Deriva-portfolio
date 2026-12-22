import { useEffect, useState } from 'react'
import type { Session, User } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'

// Solo decide qué controles muestra la UI: el permiso real lo aplica RLS con
// is_admin() (migración 013), que tiene que llevar el mismo email.
export const ADMIN_EMAIL = (import.meta.env.VITE_ADMIN_EMAIL as string | undefined) ?? ''

export interface AuthState {
  user: User | null
  loading: boolean
  // Approval status for the signed-in user: null while unknown/loading, then true/false.
  approved: boolean | null
  // Plan id ('free' | 'base' | 'pro' | 'enterprise'): null while unknown/loading.
  plan: string | null
  isAdmin: boolean
}

export function useAuth(): AuthState {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  const [approved, setApproved] = useState<boolean | null>(null)
  const [plan, setPlan] = useState<string | null>(null)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setLoading(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s)
    })
    return () => sub.subscription.unsubscribe()
  }, [])

  const user = session?.user ?? null

  useEffect(() => {
    if (!user) { setApproved(null); setPlan(null); return }
    let cancelled = false
    supabase.from('profiles').select('approved, plan').eq('id', user.id).maybeSingle()
      .then(({ data }) => {
        if (cancelled) return
        setApproved(data?.approved ?? false)
        setPlan(data?.plan ?? null)
      })
    return () => { cancelled = true }
  }, [user?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  return { user, loading, approved, plan, isAdmin: !!ADMIN_EMAIL && user?.email === ADMIN_EMAIL }
}
