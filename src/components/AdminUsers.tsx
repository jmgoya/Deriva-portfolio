import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useTheme } from '../theme'
import { useAuth } from '../hooks/useAuth'
import { removeStorageImages } from '../utils/storage'

interface Profile {
  id: string
  email: string
  approved: boolean
  plan: string
  created_at: string
}

const PLAN_OPTIONS = [
  { value: 'free', label: 'Free' },
  { value: 'base', label: 'Base' },
  { value: 'pro', label: 'Pro' },
  { value: 'enterprise', label: 'Enterprise' },
]

export function AdminUsers() {
  const t        = useTheme()
  const navigate = useNavigate()
  const { isAdmin, loading: authLoading } = useAuth()

  const [profiles, setProfiles] = useState<Profile[]>([])
  const [loading,  setLoading]  = useState(true)
  const [error,    setError]    = useState<string | null>(null)
  const [busyId,   setBusyId]   = useState<string | null>(null)

  const [purging,     setPurging]     = useState(false)
  const [purgeResult, setPurgeResult] = useState<string | null>(null)

  async function load() {
    setError(null)
    const { data, error: err } = await supabase
      .from('profiles')
      .select('id, email, approved, plan, created_at')
      .order('created_at', { ascending: false })
    if (err) { setError(err.message); setLoading(false); return }
    setProfiles(data ?? [])
    setLoading(false)
  }

  useEffect(() => { if (isAdmin) load() }, [isAdmin]) // eslint-disable-line react-hooks/exhaustive-deps

  async function toggleApproved(p: Profile) {
    setBusyId(p.id)
    const { error: err } = await supabase
      .from('profiles')
      .update({ approved: !p.approved })
      .eq('id', p.id)
    setBusyId(null)
    if (err) { alert(`Error: ${err.message}`); return }
    setProfiles((prev) => prev.map((x) => x.id === p.id ? { ...x, approved: !x.approved } : x))
  }

  async function changePlan(p: Profile, plan: string) {
    setBusyId(p.id)
    const { error: err } = await supabase
      .from('profiles')
      .update({ plan })
      .eq('id', p.id)
    setBusyId(null)
    if (err) { alert(`Error: ${err.message}`); return }
    setProfiles((prev) => prev.map((x) => x.id === p.id ? { ...x, plan } : x))
  }

  async function handlePurge() {
    setPurgeResult(null)
    setPurging(true)
    const { data, error: err } = await supabase.rpc('admin_list_orphaned_images')
    if (err) {
      setPurging(false)
      alert(`Error al buscar archivos huérfanos: ${err.message}`)
      return
    }
    const paths = (data ?? []).map((r: { path: string }) => r.path)
    if (paths.length === 0) {
      setPurging(false)
      setPurgeResult('No se encontraron archivos huérfanos.')
      return
    }
    const ok = window.confirm(
      `Se encontraron ${paths.length} archivo(s) huérfano(s) en Storage (sin ningún shape que los referencie).\n\n` +
      `Esta acción es irreversible: se van a borrar del bucket. ¿Continuar?`
    )
    if (!ok) { setPurging(false); return }

    await removeStorageImages(paths)
    setPurging(false)
    setPurgeResult(`${paths.length} archivo(s) huérfano(s) eliminado(s).`)
  }

  if (!authLoading && !isAdmin) {
    return (
      <div style={{
        minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: t.canvas, color: t.textMuted, fontFamily: 'Inter, sans-serif', fontSize: 14,
      }}>
        No tenés acceso a esta página.
      </div>
    )
  }

  return (
    <div style={{ height: '100%', overflowY: 'auto', background: t.canvas, fontFamily: 'Inter, sans-serif', color: t.textPrimary }}>
      <header style={{
        position: 'sticky', top: 0, zIndex: 10,
        background: t.surfaceBg, backdropFilter: 'blur(16px)',
        borderBottom: `1px solid ${t.surfaceBorder}`,
        padding: '0 32px', height: 56, display: 'flex', alignItems: 'center', gap: 14,
      }}>
        <button onClick={() => navigate('/')} title="Volver" style={{
          width: 32, height: 32, borderRadius: 8, border: 'none',
          background: t.elemBg, color: t.elemColor, cursor: 'pointer',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>
          <BackIcon />
        </button>
        <span style={{ fontSize: 15, fontWeight: 700, letterSpacing: '-0.3px' }}>Usuarios</span>
      </header>

      <main style={{ maxWidth: 720, margin: '0 auto', padding: '40px 24px' }}>
        <div style={{ display: 'flex', gap: 8, marginBottom: 24 }}>
          <button style={{
            padding: '6px 14px', borderRadius: 7, border: 'none',
            background: t.accent, color: '#fff', fontSize: 12.5, fontWeight: 600,
            fontFamily: 'Inter, sans-serif', cursor: 'default',
          }}>Usuarios</button>
          <button onClick={() => navigate('/admin/boards')} style={{
            padding: '6px 14px', borderRadius: 7, border: `1px solid ${t.elemBorder}`,
            background: 'transparent', color: t.textSecondary, fontSize: 12.5, fontWeight: 600,
            fontFamily: 'Inter, sans-serif', cursor: 'pointer',
          }}>Lienzos</button>
        </div>

        {loading && <div style={{ textAlign: 'center', padding: 60, color: t.textMuted, fontSize: 14 }}>Cargando…</div>}
        {error && <div style={{ color: 'rgba(248,113,113,0.9)', fontSize: 13, padding: '16px 0' }}>Error: {error}</div>}

        {!loading && !error && profiles.length === 0 && (
          <div style={{ textAlign: 'center', padding: 60, color: t.textMuted, fontSize: 14 }}>
            Todavía no hay usuarios registrados.
          </div>
        )}

        {!loading && profiles.map((p) => (
          <div key={p.id} style={{
            display: 'flex', alignItems: 'center', gap: 12,
            background: t.cardBg, border: `1px solid ${t.surfaceBorder}`,
            borderRadius: 10, padding: '14px 16px', marginBottom: 10,
          }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {p.email}
              </div>
              <div style={{ fontSize: 11.5, color: t.textMuted, marginTop: 2 }}>
                {new Date(p.created_at).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' })}
              </div>
            </div>
            <select
              value={p.plan}
              onChange={(e) => changePlan(p, e.target.value)}
              disabled={busyId === p.id}
              style={{
                fontSize: 12, fontWeight: 600, padding: '5px 8px', borderRadius: 7,
                background: t.elemBg, color: t.elemColor, border: `1px solid ${t.elemBorder}`,
                fontFamily: 'Inter, sans-serif', cursor: busyId === p.id ? 'not-allowed' : 'pointer',
              }}
            >
              {PLAN_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
            <span style={{
              fontSize: 11.5, fontWeight: 600, padding: '3px 9px', borderRadius: 999,
              background: p.approved ? 'rgba(34,197,94,0.15)' : 'rgba(245,158,11,0.15)',
              color: p.approved ? '#22c55e' : '#f59e0b',
            }}>
              {p.approved ? 'Aprobado' : 'Pendiente'}
            </span>
            <button
              onClick={() => toggleApproved(p)}
              disabled={busyId === p.id}
              style={{
                padding: '6px 14px', borderRadius: 7, border: 'none',
                background: p.approved ? 'transparent' : '#6366f1',
                color: p.approved ? 'rgba(248,113,113,0.85)' : '#fff',
                fontSize: 12.5, fontWeight: 600, fontFamily: 'Inter, sans-serif',
                cursor: busyId === p.id ? 'not-allowed' : 'pointer',
                opacity: busyId === p.id ? 0.6 : 1,
              }}
            >
              {p.approved ? 'Revocar' : 'Aprobar'}
            </button>
          </div>
        ))}

        <h2 style={{ fontSize: 15, fontWeight: 700, margin: '40px 0 12px' }}>Storage</h2>
        <div style={{
          background: t.cardBg, border: `1px solid ${t.surfaceBorder}`,
          borderRadius: 10, padding: '14px 16px', display: 'flex', alignItems: 'center', gap: 14,
        }}>
          <div style={{ flex: 1, fontSize: 13, color: t.textSecondary }}>
            Busca archivos en el bucket <code>board-images</code> que ningún shape referencia y los elimina.
            {purgeResult && <div style={{ marginTop: 4, color: t.textMuted, fontSize: 12 }}>{purgeResult}</div>}
          </div>
          <button
            onClick={handlePurge}
            disabled={purging}
            style={{
              padding: '6px 14px', borderRadius: 7, border: 'none',
              background: '#6366f1', color: '#fff', fontSize: 12.5, fontWeight: 600,
              fontFamily: 'Inter, sans-serif', whiteSpace: 'nowrap',
              cursor: purging ? 'not-allowed' : 'pointer', opacity: purging ? 0.6 : 1,
            }}
          >
            {purging ? 'Buscando…' : 'Buscar archivos huérfanos'}
          </button>
        </div>
      </main>
    </div>
  )
}

function BackIcon() {
  return <svg width="15" height="15" viewBox="0 0 16 16" fill="none"
    stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M10 3L4 8l6 5" />
  </svg>
}
