import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useTheme } from '../theme'

type Role = 'viewer' | 'editor'

interface Collaborator {
  user_id: string
  email: string
  role: Role
}

const ERROR_MESSAGES: Record<string, string> = {
  user_not_found: 'Ese correo no tiene una cuenta en Deriva todavía. Pedile que inicie sesión primero con Google.',
  cannot_share_with_self: 'No podés compartir el lienzo con vos mismo.',
  not_owner: 'Solo el dueño del lienzo puede compartirlo.',
  shared_board_limit_reached: 'Alcanzaste el límite de lienzos compartidos simultáneamente de tu plan. Dejá de compartir alguno para poder compartir este.',
}

function friendlyError(message: string): string {
  return ERROR_MESSAGES[message] ?? `Error: ${message}`
}

export function ShareModal({ boardId, boardName, onClose }: {
  boardId: string
  boardName: string
  onClose: () => void
}) {
  const t = useTheme()

  const [collaborators, setCollaborators] = useState<Collaborator[]>([])
  const [loading,  setLoading]  = useState(true)
  const [email,    setEmail]    = useState('')
  const [role,     setRole]     = useState<Role>('editor')
  const [sharing,  setSharing]  = useState(false)
  const [error,    setError]    = useState<string | null>(null)
  const [busyId,   setBusyId]   = useState<string | null>(null)

  async function load() {
    setLoading(true)
    const { data } = await supabase
      .from('board_collaborators')
      .select('user_id, email, role')
      .eq('board_id', boardId)
      .order('email', { ascending: true })
    setCollaborators((data as Collaborator[]) ?? [])
    setLoading(false)
  }

  useEffect(() => { load() }, [boardId]) // eslint-disable-line react-hooks/exhaustive-deps

  async function handleShare(e: React.FormEvent) {
    e.preventDefault()
    const trimmed = email.trim()
    if (!trimmed) return
    setSharing(true)
    setError(null)
    const { error: err } = await supabase.rpc('share_board', {
      p_board_id: boardId, p_email: trimmed, p_role: role,
    })
    setSharing(false)
    if (err) { setError(friendlyError(err.message)); return }
    setEmail('')
    load()
  }

  async function handleRoleChange(c: Collaborator, newRole: Role) {
    setBusyId(c.user_id)
    const { error: err } = await supabase.rpc('share_board', {
      p_board_id: boardId, p_email: c.email, p_role: newRole,
    })
    setBusyId(null)
    if (err) { alert(friendlyError(err.message)); return }
    setCollaborators((prev) => prev.map((x) => x.user_id === c.user_id ? { ...x, role: newRole } : x))
  }

  async function handleRemove(c: Collaborator) {
    setBusyId(c.user_id)
    const { error: err } = await supabase.rpc('unshare_board', {
      p_board_id: boardId, p_user_id: c.user_id,
    })
    setBusyId(null)
    if (err) { alert(friendlyError(err.message)); return }
    setCollaborators((prev) => prev.filter((x) => x.user_id !== c.user_id))
  }

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed', inset: 0, zIndex: 500,
        background: 'rgba(0,0,0,0.45)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        // Sin esto, si el modal se monta dentro de un contenedor con
        // pointerEvents: 'none' (como la franja de BoardTitleBar, que lo usa
        // para no bloquear clics al canvas), hereda ese 'none' y queda
        // visible pero completamente inerte — los clics/teclas pasan de largo
        // hacia el canvas de abajo.
        pointerEvents: 'auto',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 420, maxWidth: '90vw', maxHeight: '80vh', overflowY: 'auto',
          background: t.cardBg, border: `1px solid ${t.surfaceBorder}`,
          borderRadius: 14, padding: 22, boxShadow: t.panelShadow,
          fontFamily: 'Inter, sans-serif', color: t.textPrimary,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
          <h2 style={{ fontSize: 16, fontWeight: 700, letterSpacing: '-0.3px' }}>Compartir lienzo</h2>
          <button onClick={onClose} style={{
            width: 26, height: 26, borderRadius: 6, border: 'none',
            background: 'transparent', color: t.textSecondary, cursor: 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            <CloseIcon />
          </button>
        </div>
        <div style={{
          fontSize: 12.5, color: t.textMuted, marginBottom: 18,
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>
          {boardName}
        </div>

        <form onSubmit={handleShare} style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
          <input
            type="email"
            required
            placeholder="correo@ejemplo.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            style={{
              flex: 1, minWidth: 0, fontSize: 13, color: t.textPrimary,
              background: t.inputBg, border: `1px solid ${t.inputBorder}`,
              borderRadius: 7, padding: '7px 10px', outline: 'none',
              fontFamily: 'Inter, sans-serif',
            }}
          />
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as Role)}
            style={{
              fontSize: 12.5, color: t.textPrimary,
              background: t.inputBg, border: `1px solid ${t.inputBorder}`,
              borderRadius: 7, padding: '7px 8px', outline: 'none',
              fontFamily: 'Inter, sans-serif', cursor: 'pointer',
            }}
          >
            <option value="editor">Puede editar</option>
            <option value="viewer">Puede ver</option>
          </select>
          <button
            type="submit"
            disabled={sharing}
            style={{
              padding: '7px 14px', borderRadius: 7, border: 'none',
              background: '#6366f1', color: '#fff', fontSize: 12.5, fontWeight: 600,
              cursor: sharing ? 'not-allowed' : 'pointer', opacity: sharing ? 0.6 : 1,
              fontFamily: 'Inter, sans-serif', whiteSpace: 'nowrap',
            }}
          >
            {sharing ? 'Compartiendo…' : 'Compartir'}
          </button>
        </form>

        {error && (
          <div style={{ fontSize: 12, color: 'rgba(248,113,113,0.9)', marginBottom: 12 }}>
            {error}
          </div>
        )}

        <div style={{ marginTop: 14 }}>
          {loading && (
            <div style={{ fontSize: 12.5, color: t.textMuted, padding: '8px 0' }}>Cargando…</div>
          )}
          {!loading && collaborators.length === 0 && (
            <div style={{ fontSize: 12.5, color: t.textMuted, padding: '8px 0' }}>
              Todavía no compartiste este lienzo con nadie.
            </div>
          )}
          {!loading && collaborators.map((c) => (
            <div key={c.user_id} style={{
              display: 'flex', alignItems: 'center', gap: 8,
              padding: '8px 0', borderTop: `1px solid ${t.divider}`,
            }}>
              <span style={{
                flex: 1, minWidth: 0, fontSize: 13,
                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              }}>
                {c.email}
              </span>
              <select
                value={c.role}
                disabled={busyId === c.user_id}
                onChange={(e) => handleRoleChange(c, e.target.value as Role)}
                style={{
                  fontSize: 12, color: t.textPrimary,
                  background: t.inputBg, border: `1px solid ${t.inputBorder}`,
                  borderRadius: 6, padding: '4px 6px', outline: 'none',
                  fontFamily: 'Inter, sans-serif', cursor: 'pointer',
                }}
              >
                <option value="editor">Puede editar</option>
                <option value="viewer">Puede ver</option>
              </select>
              <button
                onClick={() => handleRemove(c)}
                disabled={busyId === c.user_id}
                style={{
                  padding: '4px 10px', borderRadius: 6, border: 'none',
                  background: 'transparent', color: 'rgba(248,113,113,0.8)',
                  fontSize: 12, fontWeight: 500, cursor: busyId === c.user_id ? 'not-allowed' : 'pointer',
                  fontFamily: 'Inter, sans-serif',
                }}
              >
                Quitar
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function CloseIcon() {
  return <svg width="14" height="14" viewBox="0 0 14 14" fill="none"
    stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
    <path d="M1 1l12 12M13 1L1 13" />
  </svg>
}
