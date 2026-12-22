import { useState, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useTheme } from '../theme'
import { useCanvasStore } from '../store'
import { useAuth } from '../hooks/useAuth'
import { deleteBoardCascade, persistImportedDoc } from '../utils/boards'
import { ShareModal } from './ShareModal'
import {
  exportToJson, parseImport, DERIVA_VERSION, buildShapeSchema,
  shapeFromDb, connFromDb, type CanvasDoc,
} from '../utils/persistence'
import { miroStatus, miroConnect, miroDisconnect, miroListBoards, miroExportBoard, miroImportBoard } from '../lib/miro'

interface Board {
  id: string
  name: string
  updated_at: string
  owner_id: string
}

type Role = 'owner' | 'editor' | 'viewer'

interface PlanLimit {
  label: string
  max_boards: number | null
  max_shared_boards: number | null
}

function fmtRelative(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const min  = Math.floor(diff / 60_000)
  if (min < 1)   return 'ahora mismo'
  if (min < 60)  return `hace ${min} min`
  const h = Math.floor(min / 60)
  if (h < 24)    return `hace ${h} h`
  const d = Math.floor(h / 24)
  if (d < 30)    return `hace ${d} días`
  return new Date(iso).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' })
}

export function BoardList() {
  const t           = useTheme()
  const navigate    = useNavigate()
  const toggleTheme = useCanvasStore((s) => s.toggleTheme)
  const { user, isAdmin, plan } = useAuth()

  const [boards,     setBoards]     = useState<Board[]>([])
  const [collabRoles, setCollabRoles] = useState<Record<string, Role>>({})
  const [ownerEmails, setOwnerEmails] = useState<Record<string, string>>({})
  const [planLimits, setPlanLimits] = useState<Record<string, PlanLimit>>({})
  const [loading,    setLoading]    = useState(true)
  const [error,      setError]      = useState<string | null>(null)
  const [creating,   setCreating]   = useState(false)
  const [importing,  setImporting]  = useState(false)
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameVal,  setRenameVal]  = useState('')
  const [sharingBoard, setSharingBoard] = useState<Board | null>(null)
  // Bulk delete: ids ticked on the cards. Only boards the user can delete
  // (role 'owner') get a checkbox, so anything in here is always deletable.
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [bulkDeleting, setBulkDeleting] = useState(false)
  const [miroConnected, setMiroConnected] = useState(false)
  const [miroExportingId, setMiroExportingId] = useState<string | null>(null)
  const [miroImportOpen, setMiroImportOpen] = useState(false)
  const [miroImportBoards, setMiroImportBoards] = useState<{ id: string; name: string }[] | null>(null)
  const [miroImportBusyId, setMiroImportBusyId] = useState<string | null>(null)
  const renameRef = useRef<HTMLInputElement>(null)
  const importInputRef = useRef<HTMLInputElement>(null)

  function roleFor(board: Board): Role {
    if (board.owner_id === user?.id) return 'owner'
    if (collabRoles[board.id]) return collabRoles[board.id]
    // el admin tiene acceso total (ver/editar/eliminar/compartir) a CUALQUIER
    // board vía el bypass is_admin() de la migración 013 — no solo a los
    // propios o compartidos con él. El rol que mostramos acá tiene que
    // reflejar eso, si no los botones (Renombrar/Compartir/Eliminar) de la
    // sección "Otros lienzos" quedarían ocultos aunque la acción sí funcione.
    return isAdmin ? 'owner' : 'viewer'
  }

  const myBoards = boards.filter((b) => b.owner_id === user?.id)
  const sharedWithMe = boards.filter((b) => b.owner_id !== user?.id && collabRoles[b.id])
  // Solo puede tener contenido para el admin: para todos los demás, `boards`
  // ya viene acotado por el .or() de loadBoards a propios + compartidos.
  const otherBoards = boards.filter((b) => b.owner_id !== user?.id && !collabRoles[b.id])

  const ownedCount = myBoards.length
  const limit = plan ? planLimits[plan] : undefined
  const atBoardLimit = limit?.max_boards != null && ownedCount >= limit.max_boards
  const boardLimitMsg = limit?.max_boards != null
    ? `Alcanzaste el límite de ${limit.max_boards} lienzos de tu plan ${limit.label}.`
    : undefined

  async function loadBoards() {
    setError(null)
    const [{ data: collabData }, { data: limitsData }] = await Promise.all([
      user ? supabase.from('board_collaborators').select('board_id, role').eq('user_id', user.id) : Promise.resolve({ data: [] as { board_id: string, role: Role }[] }),
      supabase.from('plan_limits').select('plan, label, max_boards, max_shared_boards'),
    ])

    // Filtrado explícito por dueño/colaborador en el cliente: no alcanza con
    // confiar en que la policy RLS ya scopea esto, porque para el admin esa
    // policy deja pasar CUALQUIER board — a propósito, acá SÍ lo dejamos pasar
    // para poder armar la sección "Otros lienzos" más abajo. Para todos los
    // demás el filtro sigue acotando a propios + compartidos con ellos.
    const collabIds = (collabData ?? []).map((c) => c.board_id)
    let query = supabase.from('boards').select('id, name, updated_at, owner_id').order('updated_at', { ascending: false })
    if (user && !isAdmin) {
      query = collabIds.length > 0
        ? query.or(`owner_id.eq.${user.id},id.in.(${collabIds.join(',')})`)
        : query.eq('owner_id', user.id)
    }
    const { data, error: err } = await query

    if (err) { setError(err.message); setLoading(false); return }
    setBoards(data ?? [])
    setCollabRoles(Object.fromEntries((collabData ?? []).map((c) => [c.board_id, c.role])))
    setPlanLimits(Object.fromEntries((limitsData ?? []).map((l) => [l.plan, l])))

    // Para mostrar de quién es cada board en "Otros lienzos" (nadie más ve esa
    // sección, así que nadie más necesita esta query).
    if (isAdmin) {
      const { data: profilesData } = await supabase.from('profiles').select('id, email')
      setOwnerEmails(Object.fromEntries((profilesData ?? []).map((p) => [p.id, p.email])))
    }
    setLoading(false)
  }

  useEffect(() => { if (user) loadBoards() }, [user]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!user) return
    // El callback de /api/miro/callback redirige acá con ?miro=connected —
    // limpiamos el query param y refrescamos el estado de conexión.
    const params = new URLSearchParams(window.location.search)
    if (params.has('miro')) {
      params.delete('miro')
      const rest = params.toString()
      window.history.replaceState({}, '', rest ? `?${rest}` : window.location.pathname)
    }
    miroStatus().then((s) => setMiroConnected(s.connected))
  }, [user])

  useEffect(() => {
    if (renamingId) renameRef.current?.focus()
  }, [renamingId])

  async function handleNew() {
    if (!user || atBoardLimit) return
    setCreating(true)
    const name = `Lienzo ${new Date().toLocaleDateString('es', { day: 'numeric', month: 'long' })}`
    const { data, error: err } = await supabase
      .from('boards')
      .insert({ name, owner_id: user.id })
      .select('id')
      .single()
    setCreating(false)
    if (err || !data) {
      console.error('[BoardList] create board failed:', err)
      alert(`Error al crear el lienzo: ${err?.message ?? 'desconocido'}`)
      return
    }
    navigate(`/board/${data.id}`)
  }

  function handleImportClick() {
    if (atBoardLimit) return
    importInputRef.current?.click()
  }

  async function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !user) return

    const raw = await file.text().then((t): unknown => { try { return JSON.parse(t) } catch { return null } })
    const doc = raw ? parseImport(raw) : null
    if (!doc) { alert('Archivo no válido o versión incompatible.'); return }

    setImporting(true)
    const name = file.name.replace(/\.json$/i, '') || 'Lienzo importado'
    const { boardId, error: err } = await persistImportedDoc(doc, name, user.id)
    setImporting(false)
    if (err || !boardId) { alert(`Error al importar: ${err}`); return }
    navigate(`/board/${boardId}`)
  }

  async function handleMiroConnect() {
    try { await miroConnect() } catch (err) { alert(String(err)) }
  }

  async function handleMiroDisconnect() {
    await miroDisconnect()
    setMiroConnected(false)
  }

  async function handleExportToMiro(board: Board) {
    setMiroExportingId(board.id)
    const [{ data: shapesData }, { data: connsData }] = await Promise.all([
      supabase.from('shapes').select('*').eq('board_id', board.id).order('sort_order', { ascending: true }),
      supabase.from('connections').select('*').eq('board_id', board.id),
    ])
    const doc: CanvasDoc = {
      version: DERIVA_VERSION, exportedAt: new Date().toISOString(), theme: 'dark',
      viewport: { x: 0, y: 0, scale: 1 },
      shapes: (shapesData ?? []).map(shapeFromDb),
      connections: (connsData ?? []).map(connFromDb),
    }
    try {
      const { miroUrl } = await miroExportBoard(board.name, doc)
      setMiroExportingId(null)
      window.open(miroUrl, '_blank')
    } catch (err) {
      setMiroExportingId(null)
      alert(String(err))
    }
  }

  async function openMiroImport() {
    setMiroImportOpen(true)
    setMiroImportBoards(null)
    try {
      setMiroImportBoards(await miroListBoards())
    } catch (err) {
      alert(String(err))
      setMiroImportOpen(false)
    }
  }

  async function handlePickMiroBoard(mb: { id: string; name: string }) {
    if (!user) return
    setMiroImportBusyId(mb.id)
    try {
      const { doc, skippedCount } = await miroImportBoard(mb.id)
      const { boardId, error: err } = await persistImportedDoc(doc, mb.name, user.id)
      if (err || !boardId) { alert(`Error al importar: ${err}`); return }
      if (skippedCount > 0) {
        alert(`Se omitieron ${skippedCount} elemento(s) de Miro sin equivalente en Deriva (imágenes, tablas, docs, etc).`)
      }
      navigate(`/board/${boardId}`)
    } catch (err) {
      alert(String(err))
    } finally {
      setMiroImportBusyId(null)
      setMiroImportOpen(false)
    }
  }

  async function handleExportBoard(board: Board) {
    const [{ data: shapesData }, { data: connsData }] = await Promise.all([
      supabase.from('shapes').select('*').eq('board_id', board.id).order('sort_order', { ascending: true }),
      supabase.from('connections').select('*').eq('board_id', board.id),
    ])
    const { viewport, theme } = useCanvasStore.getState()
    const shapes = (shapesData ?? []).map(shapeFromDb)
    exportToJson({
      version: DERIVA_VERSION,
      exportedAt: new Date().toISOString(),
      theme,
      viewport,
      shapeSchema: buildShapeSchema(shapes),
      shapes,
      connections: (connsData ?? []).map(connFromDb),
    }, `${board.name}.json`)
  }

  async function handleDelete(board: Board) {
    const ok = window.confirm(
      `¿Eliminar "${board.name}"?\n\n` +
      `Esta acción es irreversible: se perderán todas las figuras, ` +
      `conexiones e imágenes de este lienzo.`
    )
    if (!ok) return

    const { error: err } = await deleteBoardCascade(board.id)
    if (err) {
      console.error('[BoardList] delete board failed:', err)
      alert(`Error al eliminar: ${err}`)
      return
    }

    setBoards((prev) => prev.filter((b) => b.id !== board.id))
    setSelectedIds((prev) => prev.filter((id) => id !== board.id))
  }

  function toggleSelected(boardId: string) {
    setSelectedIds((prev) => prev.includes(boardId)
      ? prev.filter((id) => id !== boardId)
      : [...prev, boardId])
  }

  async function handleDeleteSelected() {
    const targets = boards.filter((b) => selectedIds.includes(b.id))
    if (targets.length === 0) return

    // Name every board being destroyed: this is irreversible and a checkbox is
    // much easier to tick by accident than a per-card "Eliminar" button.
    const names = targets.map((b) => `· ${b.name}`).join('\n')
    const ok = window.confirm(
      `¿Eliminar ${targets.length} ${targets.length === 1 ? 'lienzo' : 'lienzos'}?\n\n${names}\n\n` +
      `Esta acción es irreversible: se perderán todas las figuras, ` +
      `conexiones e imágenes de ${targets.length === 1 ? 'ese lienzo' : 'esos lienzos'}.`
    )
    if (!ok) return

    setBulkDeleting(true)
    // Sequential, not Promise.all: each delete also purges that board's images
    // from Storage, and firing dozens of those at once is a good way to get
    // rate-limited halfway through. Failures are collected rather than
    // aborting, so one bad board doesn't strand the rest.
    const deleted: string[] = []
    const failed: { name: string; error: string }[] = []
    for (const board of targets) {
      const { error: err } = await deleteBoardCascade(board.id)
      if (err) failed.push({ name: board.name, error: err })
      else deleted.push(board.id)
    }
    setBulkDeleting(false)

    setBoards((prev) => prev.filter((b) => !deleted.includes(b.id)))
    setSelectedIds(failed.length > 0 ? selectedIds.filter((id) => !deleted.includes(id)) : [])

    if (failed.length > 0) {
      console.error('[BoardList] bulk delete failed for:', failed)
      alert(
        `No se pudieron eliminar ${failed.length} de ${targets.length}:\n\n` +
        failed.map((f) => `· ${f.name}: ${f.error}`).join('\n')
      )
    }
  }

  async function handleLogout() {
    await supabase.auth.signOut()
  }

  function startRename(board: Board) {
    setRenamingId(board.id)
    setRenameVal(board.name)
  }

  async function commitRename(board: Board) {
    const name = renameVal.trim() || board.name
    setRenamingId(null)
    if (name === board.name) return
    const { error: err } = await supabase.from('boards').update({ name }).eq('id', board.id)
    if (err) { console.error(err); return }
    setBoards((prev) => prev.map((b) => b.id === board.id ? { ...b, name } : b))
  }

  // ── Styles (inline, matching existing design language) ──────────────────────

  const PAGE: React.CSSProperties = {
    // #root is height:100% / overflow:hidden (index.css, so the canvas board
    // never scrolls the document) — the list page therefore has to be its own
    // scroll container, or any board list taller than the viewport just gets
    // clipped with no scrollbar. The header inside stays `position: sticky`,
    // which pins it to the top of THIS scroller.
    height: '100%',
    overflowY: 'auto',
    background: t.canvas,
    fontFamily: 'Inter, sans-serif',
    color: t.textPrimary,
  }

  const HEADER: React.CSSProperties = {
    position: 'sticky', top: 0, zIndex: 10,
    background: t.surfaceBg,
    backdropFilter: 'blur(16px)',
    borderBottom: `1px solid ${t.surfaceBorder}`,
    padding: '0 32px',
    height: 56,
    display: 'flex', alignItems: 'center', gap: 14,
  }

  const LOGO: React.CSSProperties = {
    width: 32, height: 32, borderRadius: 8,
    background: 'linear-gradient(135deg,#6366f1 0%,#8b5cf6 100%)',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    fontSize: 14, fontWeight: 800, color: '#fff', letterSpacing: '-0.5px',
    flexShrink: 0,
  }

  const BODY: React.CSSProperties = {
    maxWidth: 900, margin: '0 auto', padding: '40px 24px',
  }

  const ROW_HEADER: React.CSSProperties = {
    display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between',
    marginBottom: 28,
  }

  const TITLE: React.CSSProperties = {
    fontSize: 22, fontWeight: 700, color: t.textPrimary, letterSpacing: '-0.4px',
  }

  const SECTION_TITLE: React.CSSProperties = {
    fontSize: 15, fontWeight: 700, color: t.textPrimary, letterSpacing: '-0.3px',
    margin: '32px 0 14px',
  }

  const BTN_PRIMARY: React.CSSProperties = {
    display: 'flex', alignItems: 'center', gap: 6,
    padding: '8px 16px', borderRadius: 8, border: 'none',
    background: '#6366f1', color: '#fff', fontSize: 13, fontWeight: 600,
    cursor: creating || atBoardLimit ? 'not-allowed' : 'pointer', opacity: creating || atBoardLimit ? 0.6 : 1,
    fontFamily: 'Inter, sans-serif',
  }

  const GRID: React.CSSProperties = {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))',
    gap: 16,
  }

  const CARD: React.CSSProperties = {
    background: t.cardBg,
    border: `1px solid ${t.surfaceBorder}`,
    borderRadius: 12,
    padding: '18px 18px 14px',
    display: 'flex', flexDirection: 'column', gap: 6,
    boxShadow: t.mode === 'dark' ? '0 2px 12px rgba(0,0,0,0.4)' : '0 2px 8px rgba(0,0,0,0.07)',
  }

  const BTN_GHOST: React.CSSProperties = {
    padding: '5px 10px', borderRadius: 6, border: 'none',
    background: 'transparent', fontSize: 12, fontWeight: 500,
    cursor: 'pointer', fontFamily: 'Inter, sans-serif',
    color: t.textSecondary,
  }

  const BTN_DANGER: React.CSSProperties = {
    ...BTN_GHOST, color: 'rgba(248,113,113,0.75)',
  }

  const BTN_OPEN: React.CSSProperties = {
    padding: '5px 12px', borderRadius: 6, border: `1px solid ${t.accent}`,
    background: 'transparent', fontSize: 12, fontWeight: 600,
    cursor: 'pointer', fontFamily: 'Inter, sans-serif', color: t.accent,
  }

  const BTN_SECONDARY: React.CSSProperties = {
    display: 'flex', alignItems: 'center', gap: 6,
    padding: '8px 16px', borderRadius: 8, border: `1px solid ${t.surfaceBorder}`,
    background: 'transparent', color: t.textPrimary, fontSize: 13, fontWeight: 600,
    cursor: importing || atBoardLimit ? 'not-allowed' : 'pointer', opacity: importing || atBoardLimit ? 0.6 : 1,
    fontFamily: 'Inter, sans-serif',
  }

  const CARD_EXPORT_BTN: React.CSSProperties = {
    width: 26, height: 26, borderRadius: 6, border: 'none',
    background: 'transparent', color: t.textSecondary, cursor: 'pointer',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
  }

  const THEME_BTN: React.CSSProperties = {
    width: 34, height: 34, borderRadius: 8,
    background: t.elemBg, border: `1px solid ${t.elemBorder}`,
    color: t.elemColor, cursor: 'pointer',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
  }

  const USER_EMAIL: React.CSSProperties = {
    marginLeft: 'auto',
    fontSize: 12.5, color: t.textSecondary,
    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 220,
  }

  const LOGOUT_BTN: React.CSSProperties = {
    width: 34, height: 34, borderRadius: 8,
    background: t.elemBg, border: `1px solid ${t.elemBorder}`,
    color: t.elemColor, cursor: 'pointer',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
  }

  // ── Board card (compartida entre las tres secciones: propios, compartidos
  // conmigo, y —solo para el admin— el resto) ─────────────────────────────────

  function renderCard(board: Board) {
    const role = roleFor(board)
    const canEdit = role === 'owner' || role === 'editor'
    const isOwner = role === 'owner'
    // Solo tiene sentido en "Otros lienzos": ahí el admin ve boards que no son
    // suyos ni tiene compartidos, así que conviene mostrar de quién son.
    const showOwnerEmail = isAdmin && board.owner_id !== user?.id && !collabRoles[board.id]
    const isSelected = selectedIds.includes(board.id)
    return (
      <div key={board.id} style={{
        ...CARD,
        position: 'relative',
        ...(isSelected ? { borderColor: t.accent, boxShadow: `0 0 0 1px ${t.accent}` } : {}),
      }}>
        {/* Selection checkbox — only where a delete is actually permitted, so
            nothing selectable can turn out to be undeletable at confirm time. */}
        {isOwner && (
          <input
            type="checkbox"
            checked={isSelected}
            onChange={() => toggleSelected(board.id)}
            title="Seleccionar para eliminar en lote"
            style={{
              position: 'absolute', top: 14, right: 14,
              width: 16, height: 16, accentColor: t.accent, cursor: 'pointer',
            }}
          />
        )}
        {role !== 'owner' && (
          <span style={{
            alignSelf: 'flex-start', fontSize: 10.5, fontWeight: 600,
            padding: '2px 8px', borderRadius: 999, marginBottom: 2,
            background: role === 'editor' ? 'rgba(99,102,241,0.15)' : 'rgba(148,163,184,0.18)',
            color: role === 'editor' ? t.accent : t.textSecondary,
          }}>
            {role === 'editor' ? 'Compartido · Editor' : 'Compartido · Solo lectura'}
          </span>
        )}
        {/* Name (editable) */}
        {renamingId === board.id ? (
          <input
            ref={renameRef}
            value={renameVal}
            onChange={(e) => setRenameVal(e.target.value)}
            onBlur={() => commitRename(board)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitRename(board)
              if (e.key === 'Escape') setRenamingId(null)
            }}
            style={{
              fontSize: 15, fontWeight: 600, color: t.textPrimary,
              background: t.inputBg, border: `1px solid ${t.accent}`,
              borderRadius: 5, padding: '2px 6px', outline: 'none',
              fontFamily: 'Inter, sans-serif', width: '100%',
            }}
          />
        ) : (
          <div style={{
            fontSize: 15, fontWeight: 600, color: t.textPrimary,
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            cursor: 'default',
            // Keep a long name from sliding under the selection checkbox
            paddingRight: isOwner ? 22 : 0,
          }}>
            {board.name}
          </div>
        )}

        <div style={{ fontSize: 11, color: t.textMuted }}>
          {showOwnerEmail && <>{ownerEmails[board.owner_id] ?? board.owner_id} · </>}
          {fmtRelative(board.updated_at)}
        </div>

        {/* Actions */}
        <div style={{ display: 'flex', gap: 4, marginTop: 10, alignItems: 'center' }}>
          <button style={BTN_OPEN} onClick={() => navigate(`/board/${board.id}`)}>
            Abrir
          </button>
          {canEdit && (
            <button style={BTN_GHOST} onClick={() => startRename(board)}>
              Renombrar
            </button>
          )}
          <button style={{ ...CARD_EXPORT_BTN, marginLeft: 'auto' }}
            title="Exportar lienzo (.json)" onClick={() => handleExportBoard(board)}>
            <ExportIcon />
          </button>
          <button style={CARD_EXPORT_BTN}
            title={miroConnected ? 'Exportar a Miro' : 'Conectá tu cuenta de Miro primero'}
            disabled={!miroConnected || miroExportingId === board.id}
            onClick={() => handleExportToMiro(board)}>
            {miroExportingId === board.id ? '…' : <MiroIcon />}
          </button>
          {isOwner && (
            <button style={CARD_EXPORT_BTN}
              title="Compartir lienzo" onClick={() => setSharingBoard(board)}>
              <ShareIcon />
            </button>
          )}
          {isOwner && (
            <button style={BTN_DANGER}
              onClick={() => handleDelete(board)}>
              Eliminar
            </button>
          )}
        </div>
      </div>
    )
  }

  // ── Render ──────────────────────────────────────────────────────────────────

  return (
    <div style={PAGE}>
      {/* Header */}
      <header style={HEADER}>
        <div style={LOGO}>D</div>
        <span style={{ fontSize: 15, fontWeight: 700, color: t.textPrimary, letterSpacing: '-0.3px' }}>
          Deriva
        </span>
        {user && <span style={USER_EMAIL} title={user.email}>{user.email}</span>}
        <button
          style={{ ...LOGOUT_BTN, width: 'auto', padding: '0 12px', gap: 6 }}
          title={miroConnected ? 'Desconectar tu cuenta de Miro' : 'Conectar tu cuenta de Miro'}
          onClick={miroConnected ? handleMiroDisconnect : handleMiroConnect}
        >
          <MiroIcon />
          <span style={{ fontSize: 12, fontWeight: 600 }}>{miroConnected ? 'Miro ✓' : 'Conectar Miro'}</span>
        </button>
        {isAdmin && (
          <button style={LOGOUT_BTN} title="Administrar usuarios" onClick={() => navigate('/admin')}>
            <UsersIcon />
          </button>
        )}
        <button style={THEME_BTN} title={t.mode === 'dark' ? 'Modo claro' : 'Modo oscuro'}
          onClick={toggleTheme}>
          {t.mode === 'dark' ? <SunIcon /> : <MoonIcon />}
        </button>
        <button style={LOGOUT_BTN} title="Cerrar sesión" onClick={handleLogout}>
          <LogoutIcon />
        </button>
      </header>

      {/* Body */}
      <main style={BODY}>
        <div style={ROW_HEADER}>
          <h1 style={TITLE}>Lienzos</h1>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
            <div style={{ display: 'flex', gap: 8 }}>
              <button style={BTN_SECONDARY} onClick={handleImportClick} disabled={importing || atBoardLimit}
                title={atBoardLimit ? boardLimitMsg : undefined}>
                <ImportIcon />
                {importing ? 'Importando…' : 'Importar'}
              </button>
              <button style={BTN_SECONDARY} onClick={openMiroImport} disabled={!miroConnected || atBoardLimit}
                title={!miroConnected ? 'Conectá tu cuenta de Miro primero' : atBoardLimit ? boardLimitMsg : undefined}>
                <MiroIcon />
                Importar desde Miro
              </button>
              <button style={BTN_PRIMARY} onClick={handleNew} disabled={creating || atBoardLimit}
                title={atBoardLimit ? boardLimitMsg : undefined}>
                <PlusIcon />
                {creating ? 'Creando…' : 'Nuevo lienzo'}
              </button>
            </div>
            {atBoardLimit && (
              <span style={{ fontSize: 11.5, color: t.textMuted }}>{boardLimitMsg}</span>
            )}
          </div>
          <input
            ref={importInputRef}
            type="file"
            accept=".json,application/json"
            style={{ display: 'none' }}
            onChange={handleImportFile}
          />
        </div>

        {/* Bulk-selection bar — only present while something is ticked, so the
            page looks exactly as before until the user opts into selecting. */}
        {selectedIds.length > 0 && (
          <div style={{
            display: 'flex', alignItems: 'center', gap: 12,
            marginBottom: 20, padding: '10px 16px', borderRadius: 10,
            background: t.accentBg, border: `1px solid ${t.accent}`,
          }}>
            <span style={{ fontSize: 13, fontWeight: 600, color: t.textPrimary }}>
              {selectedIds.length} {selectedIds.length === 1 ? 'lienzo seleccionado' : 'lienzos seleccionados'}
            </span>
            <button
              style={{ ...BTN_GHOST, marginLeft: 'auto', color: t.textSecondary }}
              disabled={bulkDeleting}
              // Every board that shows a checkbox, which for the admin also
              // covers the "Otros lienzos" section (roleFor grants them 'owner').
              onClick={() => setSelectedIds(boards.filter((b) => roleFor(b) === 'owner').map((b) => b.id))}>
              Seleccionar todos
            </button>
            <button
              style={{ ...BTN_GHOST, color: t.textSecondary }}
              disabled={bulkDeleting}
              onClick={() => setSelectedIds([])}>
              Cancelar
            </button>
            <button
              style={{
                padding: '6px 14px', borderRadius: 7, border: 'none',
                background: 'rgba(248,113,113,0.9)', color: '#fff',
                fontSize: 12.5, fontWeight: 600, fontFamily: 'Inter, sans-serif',
                cursor: bulkDeleting ? 'default' : 'pointer', opacity: bulkDeleting ? 0.6 : 1,
              }}
              disabled={bulkDeleting}
              onClick={handleDeleteSelected}>
              {bulkDeleting ? 'Eliminando…' : `Eliminar ${selectedIds.length}`}
            </button>
          </div>
        )}

        {loading && (
          <div style={{ textAlign: 'center', padding: 60, color: t.textMuted, fontSize: 14 }}>
            Cargando…
          </div>
        )}

        {error && (
          <div style={{ color: 'rgba(248,113,113,0.9)', fontSize: 13, padding: '16px 0' }}>
            Error: {error}
          </div>
        )}

        {!loading && !error && boards.length === 0 && (
          <div style={{ textAlign: 'center', padding: 60 }}>
            <p style={{ color: t.textMuted, fontSize: 15, marginBottom: 20 }}>
              No tenés lienzos todavía.
            </p>
            <button style={BTN_PRIMARY} onClick={handleNew} disabled={creating || atBoardLimit}
              title={atBoardLimit ? boardLimitMsg : undefined}>
              <PlusIcon />
              Crear el primero
            </button>
          </div>
        )}

        {!loading && !error && boards.length > 0 && (
          <>
            <h2 style={{ ...SECTION_TITLE, marginTop: 0 }}>Mis lienzos</h2>
            {myBoards.length === 0 ? (
              <div style={{ color: t.textMuted, fontSize: 13, padding: '4px 0 8px' }}>
                No tenés lienzos propios todavía.
              </div>
            ) : (
              <div style={GRID}>{myBoards.map(renderCard)}</div>
            )}

            {sharedWithMe.length > 0 && (
              <>
                <h2 style={SECTION_TITLE}>Compartidos por otros (conmigo)</h2>
                <div style={GRID}>{sharedWithMe.map(renderCard)}</div>
              </>
            )}

            {isAdmin && otherBoards.length > 0 && (
              <>
                <h2 style={SECTION_TITLE}>Otros lienzos</h2>
                <div style={GRID}>{otherBoards.map(renderCard)}</div>
              </>
            )}
          </>
        )}

        {sharingBoard && (
          <ShareModal
            boardId={sharingBoard.id}
            boardName={sharingBoard.name}
            onClose={() => setSharingBoard(null)}
          />
        )}

        {miroImportOpen && (
          <div
            onClick={() => setMiroImportOpen(false)}
            style={{ position: 'fixed', inset: 0, zIndex: 500, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                background: t.cardBg, border: `1px solid ${t.surfaceBorder}`, borderRadius: 12,
                padding: 24, width: 380, maxHeight: '70vh', overflowY: 'auto',
              }}
            >
              <h2 style={{ fontSize: 15, fontWeight: 700, marginBottom: 14 }}>Importar desde Miro</h2>
              {miroImportBoards === null && <div style={{ color: t.textMuted, fontSize: 13 }}>Cargando tus boards de Miro…</div>}
              {miroImportBoards?.length === 0 && <div style={{ color: t.textMuted, fontSize: 13 }}>No encontramos boards en tu cuenta de Miro.</div>}
              {miroImportBoards?.map((mb) => (
                <button
                  key={mb.id}
                  onClick={() => handlePickMiroBoard(mb)}
                  disabled={miroImportBusyId !== null}
                  style={{
                    display: 'block', width: '100%', textAlign: 'left',
                    padding: '10px 12px', borderRadius: 8, border: `1px solid ${t.surfaceBorder}`,
                    background: 'transparent', color: t.textPrimary, fontSize: 13, fontFamily: 'Inter, sans-serif',
                    marginBottom: 6, cursor: miroImportBusyId !== null ? 'not-allowed' : 'pointer',
                    opacity: miroImportBusyId !== null && miroImportBusyId !== mb.id ? 0.5 : 1,
                  }}
                >
                  {miroImportBusyId === mb.id ? 'Importando…' : mb.name}
                </button>
              ))}
            </div>
          </div>
        )}
      </main>
    </div>
  )
}

// ── Icons ────────────────────────────────────────────────────────────────────

function PlusIcon() {
  return <svg width="13" height="13" viewBox="0 0 13 13" fill="none"
    stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <path d="M6.5 1v11M1 6.5h11" />
  </svg>
}

function SunIcon() {
  return <svg width="15" height="15" viewBox="0 0 16 16" fill="none"
    stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
    <circle cx="8" cy="8" r="3" />
    <path d="M8 1v2M8 13v2M1 8h2M13 8h2M3.05 3.05l1.41 1.41M11.54 11.54l1.41 1.41M3.05 12.95l1.41-1.41M11.54 4.46l1.41-1.41" />
  </svg>
}

function MiroIcon() {
  return <svg width="14" height="14" viewBox="0 0 16 16" fill="none"
    stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 13.5L9.5 2.5M6.5 13.5L11 2.5M2.5 13.5h11" />
  </svg>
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

function MoonIcon() {
  return <svg width="15" height="15" viewBox="0 0 16 16" fill="none"
    stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
    <path d="M13.5 10A6 6 0 016 2.5a6 6 0 100 11 6 6 0 007.5-3.5z" />
  </svg>
}

function LogoutIcon() {
  return <svg width="15" height="15" viewBox="0 0 16 16" fill="none"
    stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M6 2H3.5a1 1 0 00-1 1v10a1 1 0 001 1H6M10.5 11.5L14 8l-3.5-3.5M14 8H6" />
  </svg>
}

function UsersIcon() {
  return <svg width="15" height="15" viewBox="0 0 16 16" fill="none"
    stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="6" cy="5.5" r="2.3" />
    <path d="M1.5 14c0-2.5 2-4 4.5-4s4.5 1.5 4.5 4" />
    <path d="M11 3.2c1 .3 1.7 1.2 1.7 2.3S12 7.5 11 7.8M14.5 14c0-2.2-1.6-3.6-3.5-3.95" />
  </svg>
}

function ImportIcon() {
  return <svg width="14" height="14" viewBox="0 0 16 16" fill="none"
    stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M8 10V1M5 4l3-3 3 3" />
    <path d="M2.5 11v2.5h11V11" />
  </svg>
}

function ExportIcon() {
  return <svg width="14" height="14" viewBox="0 0 16 16" fill="none"
    stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M8 1v9M5 7l3 3 3-3" />
    <path d="M2.5 11v2.5h11V11" />
  </svg>
}
