import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useTheme, type Theme } from '../theme'
import { useAuth } from '../hooks/useAuth'
import { deleteBoardCascade } from '../utils/boards'

interface Board {
  id: string
  name: string
  owner_id: string
  updated_at: string
}

export function AdminBoards() {
  const t        = useTheme()
  const navigate = useNavigate()
  const { isAdmin, loading: authLoading } = useAuth()

  const [boards,      setBoards]      = useState<Board[]>([])
  const [ownerEmails, setOwnerEmails] = useState<Record<string, string>>({})
  const [loading,     setLoading]     = useState(true)
  const [error,       setError]       = useState<string | null>(null)
  const [busyId,      setBusyId]      = useState<string | null>(null)

  const [purgingGuests,    setPurgingGuests]    = useState(false)
  const [guestPurgeResult, setGuestPurgeResult] = useState<string | null>(null)

  async function load() {
    setError(null)
    const [{ data: boardsData, error: err }, { data: profilesData }] = await Promise.all([
      supabase.from('boards').select('id, name, owner_id, updated_at').order('updated_at', { ascending: false }),
      supabase.from('profiles').select('id, email'),
    ])
    if (err) { setError(err.message); setLoading(false); return }
    setBoards(boardsData ?? [])
    setOwnerEmails(Object.fromEntries((profilesData ?? []).map((p) => [p.id, p.email])))
    setLoading(false)
  }

  useEffect(() => { if (isAdmin) load() }, [isAdmin]) // eslint-disable-line react-hooks/exhaustive-deps

  async function handleDelete(board: Board) {
    const ok = window.confirm(
      `¿Eliminar "${board.name}" (dueño: ${ownerEmails[board.owner_id] ?? board.owner_id})?\n\n` +
      `Esta acción es irreversible: se perderán todas las figuras, ` +
      `conexiones e imágenes de este lienzo.`
    )
    if (!ok) return

    setBusyId(board.id)
    const { error: err } = await deleteBoardCascade(board.id)
    setBusyId(null)
    if (err) { alert(`Error al eliminar: ${err}`); return }
    setBoards((prev) => prev.filter((b) => b.id !== board.id))
  }

  // Guest boards (Login.tsx "Probar sin registrarte") used to delete
  // themselves client-side on `pagehide` — dropped because that event also
  // fires on a plain reload, deleting boards people were still actively
  // editing (see useSupabasePersistence.ts). Cleanup is now purely this
  // manual, age-based purge. No RLS change needed: the admin already has
  // unconditional SELECT/DELETE on `boards` (is_admin(), 013_admin_full_access.sql)
  // and guest boards never have Storage images to clean up (guests can't
  // upload), so a plain delete().in(ids) is enough.
  async function handlePurgeGuests() {
    setGuestPurgeResult(null)
    setPurgingGuests(true)
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    const { data, error: err } = await supabase
      .from('boards')
      .select('id')
      .eq('is_guest', true)
      .lt('created_at', cutoff)
    if (err) {
      setPurgingGuests(false)
      alert(`Error al buscar lienzos de invitado: ${err.message}`)
      return
    }
    const ids = (data ?? []).map((b) => b.id as string)
    if (ids.length === 0) {
      setPurgingGuests(false)
      setGuestPurgeResult('No hay lienzos de invitado con más de 24 horas.')
      return
    }
    const ok = window.confirm(
      `Se encontraron ${ids.length} lienzo(s) de invitado con más de 24 horas.\n\n` +
      `Esta acción es irreversible: se van a eliminar junto con sus figuras y conexiones. ¿Continuar?`
    )
    if (!ok) { setPurgingGuests(false); return }

    const { error: delErr } = await supabase.from('boards').delete().in('id', ids)
    setPurgingGuests(false)
    if (delErr) { alert(`Error al eliminar: ${delErr.message}`); return }
    setGuestPurgeResult(`${ids.length} lienzo(s) de invitado eliminado(s).`)
    setBoards((prev) => prev.filter((b) => !ids.includes(b.id)))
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
        <span style={{ fontSize: 15, fontWeight: 700, letterSpacing: '-0.3px' }}>Lienzos</span>
      </header>

      <main style={{ maxWidth: 780, margin: '0 auto', padding: '40px 24px' }}>
        <div style={{ display: 'flex', gap: 8, marginBottom: 24 }}>
          <button onClick={() => navigate('/admin')} style={TAB_INACTIVE(t)}>Usuarios</button>
          <button style={TAB_ACTIVE(t)}>Lienzos</button>
        </div>

        <div style={{
          background: t.cardBg, border: `1px solid ${t.surfaceBorder}`,
          borderRadius: 10, padding: '14px 16px', display: 'flex', alignItems: 'center', gap: 14,
          marginBottom: 24,
        }}>
          <div style={{ flex: 1, fontSize: 13, color: t.textSecondary }}>
            <strong style={{ color: t.textPrimary }}>Lienzos de invitado.</strong> Se crean sin cuenta
            (botón "Probar sin registrarte") y ya no se borran solos al cerrar la
            pestaña. Esto elimina los que tengan más de 24 horas.
            {guestPurgeResult && <div style={{ marginTop: 4, color: t.textMuted, fontSize: 12 }}>{guestPurgeResult}</div>}
          </div>
          <button
            onClick={handlePurgeGuests}
            disabled={purgingGuests}
            style={{
              padding: '6px 14px', borderRadius: 7, border: 'none',
              background: '#6366f1', color: '#fff', fontSize: 12.5, fontWeight: 600,
              fontFamily: 'Inter, sans-serif', whiteSpace: 'nowrap',
              cursor: purgingGuests ? 'not-allowed' : 'pointer', opacity: purgingGuests ? 0.6 : 1,
            }}
          >
            {purgingGuests ? 'Buscando…' : 'Borrar lienzos de invitado (+24h)'}
          </button>
        </div>

        {loading && <div style={{ textAlign: 'center', padding: 60, color: t.textMuted, fontSize: 14 }}>Cargando…</div>}
        {error && <div style={{ color: 'rgba(248,113,113,0.9)', fontSize: 13, padding: '16px 0' }}>Error: {error}</div>}

        {!loading && !error && boards.length === 0 && (
          <div style={{ textAlign: 'center', padding: 60, color: t.textMuted, fontSize: 14 }}>
            Todavía no hay lienzos en el sistema.
          </div>
        )}

        {!loading && boards.map((b) => (
          <div key={b.id} style={{
            display: 'flex', alignItems: 'center', gap: 12,
            background: t.cardBg, border: `1px solid ${t.surfaceBorder}`,
            borderRadius: 10, padding: '14px 16px', marginBottom: 10,
          }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {b.name}
              </div>
              <div style={{ fontSize: 11.5, color: t.textMuted, marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {ownerEmails[b.owner_id] ?? b.owner_id} · {new Date(b.updated_at).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' })}
              </div>
            </div>
            <button
              onClick={() => navigate(`/board/${b.id}`)}
              style={{
                padding: '6px 14px', borderRadius: 7, border: `1px solid ${t.accent}`,
                background: 'transparent', color: t.accent,
                fontSize: 12.5, fontWeight: 600, fontFamily: 'Inter, sans-serif', cursor: 'pointer',
              }}
            >
              Abrir
            </button>
            <button
              onClick={() => handleDelete(b)}
              disabled={busyId === b.id}
              style={{
                padding: '6px 14px', borderRadius: 7, border: 'none',
                background: 'transparent', color: 'rgba(248,113,113,0.85)',
                fontSize: 12.5, fontWeight: 600, fontFamily: 'Inter, sans-serif',
                cursor: busyId === b.id ? 'not-allowed' : 'pointer',
                opacity: busyId === b.id ? 0.6 : 1,
              }}
            >
              Eliminar
            </button>
          </div>
        ))}
      </main>
    </div>
  )
}

function TAB_ACTIVE(t: Theme): React.CSSProperties {
  return {
    padding: '6px 14px', borderRadius: 7, border: 'none',
    background: t.accent, color: '#fff', fontSize: 12.5, fontWeight: 600,
    fontFamily: 'Inter, sans-serif', cursor: 'default',
  }
}

function TAB_INACTIVE(t: Theme): React.CSSProperties {
  return {
    padding: '6px 14px', borderRadius: 7, border: `1px solid ${t.elemBorder}`,
    background: 'transparent', color: t.textSecondary, fontSize: 12.5, fontWeight: 600,
    fontFamily: 'Inter, sans-serif', cursor: 'pointer',
  }
}

function BackIcon() {
  return <svg width="15" height="15" viewBox="0 0 16 16" fill="none"
    stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M10 3L4 8l6 5" />
  </svg>
}
