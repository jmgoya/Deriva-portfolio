import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useTheme } from '../theme'
import { useCanvasStore } from '../store'
import { ShareModal } from './ShareModal'
import { SIDEBAR_W } from './Toolbar'

export function BoardTitleBar({ boardId }: { boardId: string }) {
  const t = useTheme()
  const boardRole    = useCanvasStore((s) => s.boardRole)
  const boardDirty   = useCanvasStore((s) => s.boardDirty)
  const isGuestBoard = useCanvasStore((s) => s.isGuestBoard)
  const readOnly  = boardRole === 'viewer'
  const isOwner   = boardRole === 'owner'
  const [name, setName]       = useState('')
  const [editing, setEditing] = useState(false)
  const [draft, setDraft]     = useState('')
  const [sharing, setSharing] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let cancelled = false
    setName('')
    supabase.from('boards').select('name').eq('id', boardId).maybeSingle()
      .then(({ data }) => { if (!cancelled && data) setName(data.name) })
    return () => { cancelled = true }
  }, [boardId])

  function startEditing() {
    setDraft(name)
    setEditing(true)
    requestAnimationFrame(() => inputRef.current?.select())
  }

  async function commit() {
    setEditing(false)
    const trimmed = draft.trim()
    if (!trimmed || trimmed === name) return
    setName(trimmed)
    await supabase.from('boards').update({ name: trimmed }).eq('id', boardId)
  }

  return (
    <div style={{
      position: 'fixed', top: 12, left: SIDEBAR_W, right: 0,
      display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 8,
      pointerEvents: 'none', zIndex: 150,
    }}>
      <div title={boardDirty ? 'Cambios sin guardar' : undefined} style={{
        pointerEvents: 'auto',
        background: t.surfaceBg, backdropFilter: 'blur(16px)',
        border: `1px solid ${boardDirty ? 'rgba(248,113,113,0.65)' : t.surfaceBorder}`, borderRadius: 9,
        padding: '6px 16px', boxShadow: t.panelShadow,
        maxWidth: '60vw', transition: 'border-color 0.2s',
      }}>
        {editing ? (
          <input
            ref={inputRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commit()
              if (e.key === 'Escape') setEditing(false)
            }}
            style={{
              fontSize: 13, fontWeight: 600, color: t.textPrimary,
              background: 'transparent', border: 'none', outline: 'none',
              fontFamily: 'Inter, sans-serif', textAlign: 'center',
              minWidth: 80, width: `${Math.max(draft.length, 8)}ch`,
            }}
          />
        ) : (
          <span
            onClick={readOnly ? undefined : startEditing}
            title={readOnly ? undefined : 'Renombrar lienzo'}
            style={{
              display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              fontSize: 13, fontWeight: 600, color: t.textPrimary,
              cursor: readOnly ? 'default' : 'text', fontFamily: 'Inter, sans-serif',
            }}
          >
            {name || ' '}
          </span>
        )}
      </div>

      {isGuestBoard && (
        <div
          title="Exportalo (menú Exportar) si querés conservarlo."
          style={{
            pointerEvents: 'auto',
            background: t.surfaceBg, backdropFilter: 'blur(16px)',
            border: '1px solid rgba(251,191,36,0.6)', borderRadius: 9,
            padding: '6px 12px', boxShadow: t.panelShadow,
            fontSize: 12, fontWeight: 600, color: t.textPrimary,
            whiteSpace: 'nowrap', fontFamily: 'Inter, sans-serif',
          }}
        >
          Lienzo de invitado — puede eliminarse después de 24hs
        </div>
      )}

      {isOwner && (
        <button
          onClick={() => setSharing(true)}
          title="Compartir lienzo"
          style={{
            pointerEvents: 'auto',
            width: 34, height: 34, borderRadius: 9,
            background: t.surfaceBg, backdropFilter: 'blur(16px)',
            border: `1px solid ${t.surfaceBorder}`, boxShadow: t.panelShadow,
            color: t.elemColor, cursor: 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}
        >
          <ShareIcon />
        </button>
      )}

      {sharing && (
        <ShareModal boardId={boardId} boardName={name} onClose={() => setSharing(false)} />
      )}
    </div>
  )
}

function ShareIcon() {
  return <svg width="14" height="14" viewBox="0 0 16 16" fill="none"
    stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12.5" cy="3.5" r="2" />
    <circle cx="3.5" cy="8" r="2" />
    <circle cx="12.5" cy="12.5" r="2" />
    <path d="M5.3 7L10.8 4.2M5.3 9L10.8 11.8" />
  </svg>
}
