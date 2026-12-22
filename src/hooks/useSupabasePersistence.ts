import { useEffect, useRef } from 'react'
import type { RealtimePostgresChangesPayload } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import { useCanvasStore, HISTORY_DEBOUNCE_MS, type BoardRole } from '../store'
import { ADMIN_EMAIL } from './useAuth'
import type { Shape, Connection } from '../types'
import { shapeToDb, shapeFromDb, connToDb, connFromDb } from '../utils/persistence'

const DEBOUNCE_MS = 2000

// ── Realtime ───────────────────────────────────────────────────────────────────
// El guardado (syncToSupabase) es "full snapshot": cada ciclo de debounce
// reescribe TODAS las shapes/connections del board, no solo la que cambió —
// así que un remitente recibe de vuelta, vía postgres_changes, un eco de cada
// fila que él mismo acaba de escribir (además de los cambios reales de otros
// colaboradores). shapesEqual/connectionsEqual filtran ese eco: si el valor
// entrante es idéntico al que ya está en el store, no disparamos setState.
type DbRow = Record<string, unknown>

function shapesEqual(a: Shape, b: Shape): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

function connectionsEqual(a: Connection, b: Connection): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

// ── Sync ───────────────────────────────────────────────────────────────────────

async function syncToSupabase(boardId: string, shapes: Shape[], connections: Connection[]): Promise<boolean> {
  try {
    // ── Shapes ──────────────────────────────────────────────────────────────────
    if (shapes.length > 0) {
      const { error } = await supabase
        .from('shapes')
        .upsert(shapes.map((s, i) => shapeToDb(s, boardId, i)))
      if (error) throw error
    }

    if (shapes.length > 0) {
      await supabase
        .from('shapes')
        .delete()
        .eq('board_id', boardId)
        .not('id', 'in', `(${shapes.map((s) => s.id).join(',')})`)
    } else {
      await supabase.from('shapes').delete().eq('board_id', boardId)
    }

    // ── Connections ─────────────────────────────────────────────────────────────
    if (connections.length > 0) {
      const { error } = await supabase
        .from('connections')
        .upsert(connections.map((c) => connToDb(c, boardId)))
      if (error) throw error
    }

    if (connections.length > 0) {
      await supabase
        .from('connections')
        .delete()
        .eq('board_id', boardId)
        .not('id', 'in', `(${connections.map((c) => c.id).join(',')})`)
    } else {
      await supabase.from('connections').delete().eq('board_id', boardId)
    }
    return true
  } catch (err) {
    console.error('[Supabase] sync failed:', err)
    return false
  }
}

// ── Hook ───────────────────────────────────────────────────────────────────────

export function useSupabasePersistence(boardId: string, onNotFound: () => void) {
  const setBoardId      = useCanvasStore((s) => s.setBoardId)
  const setBoardStatus  = useCanvasStore((s) => s.setBoardStatus)
  const setBoardRole    = useCanvasStore((s) => s.setBoardRole)
  const setBoardDirty   = useCanvasStore((s) => s.setBoardDirty)
  const setIsGuestBoard = useCanvasStore((s) => s.setIsGuestBoard)

  const timerRef        = useRef<ReturnType<typeof setTimeout> | null>(null)
  const savedShapesRef  = useRef<Shape[]>([])
  const savedConnsRef   = useRef<Connection[]>([])
  const channelRef      = useRef<ReturnType<typeof supabase.channel> | null>(null)
  // Ref-based guard: prevents any save until the initial load has completed.
  // More reliable than checking boardStatus in the subscriber because it lives
  // in the closure and cannot be affected by intermediate Zustand setState calls.
  const isLoadingRef   = useRef(true)

  useEffect(() => {
    let cancelled = false
    isLoadingRef.current = true
    console.log('[Persistence] boardId:', boardId)

    // Fetch completo de shapes+connections e hidratación del store — usado en
    // la carga inicial y también al reconectar el canal Realtime tras perder
    // la conexión, porque Realtime no garantiza entrega de eventos ocurridos
    // durante el corte (ver subscribeRealtime más abajo).
    async function fetchAndHydrate() {
      const { data: shapesData, error: shapesErr } = await supabase
        .from('shapes')
        .select('*')
        .eq('board_id', boardId)
        .order('sort_order', { ascending: true })
      if (shapesErr) throw shapesErr

      const { data: connsData, error: connsErr } = await supabase
        .from('connections')
        .select('*')
        .eq('board_id', boardId)
      if (connsErr) throw connsErr

      const shapes      = (shapesData ?? []).map(shapeFromDb)
      const connections = (connsData  ?? []).map(connFromDb)
      return { shapes, connections }
    }

    // ── Realtime: aplica un cambio remoto de una shape al store local ──────────
    function handleShapeChange(payload: RealtimePostgresChangesPayload<DbRow>) {
      if (isLoadingRef.current) return
      if (useCanvasStore.getState().boardId !== boardId) return // canal obsoleto de un board ya cerrado

      const state = useCanvasStore.getState()
      if (payload.eventType === 'DELETE') {
        const id = payload.old.id as string | undefined
        if (!id || !state.shapes.some((s) => s.id === id)) return // ya no está local: eco del propio delete
        const nextShapes = state.shapes.filter((s) => s.id !== id)
        savedShapesRef.current = nextShapes
        useCanvasStore.setState({ shapes: nextShapes })
        return
      }

      const incoming = shapeFromDb(payload.new)
      const idx = state.shapes.findIndex((s) => s.id === incoming.id)
      if (idx >= 0 && shapesEqual(state.shapes[idx], incoming)) return // eco del propio cambio: no-op
      const nextShapes = idx >= 0
        ? state.shapes.map((s, i) => (i === idx ? incoming : s))
        : [...state.shapes, incoming]
      savedShapesRef.current = nextShapes
      useCanvasStore.setState({ shapes: nextShapes })
    }

    // ── Realtime: aplica un cambio remoto de una connection al store local ─────
    function handleConnectionChange(payload: RealtimePostgresChangesPayload<DbRow>) {
      if (isLoadingRef.current) return
      if (useCanvasStore.getState().boardId !== boardId) return

      const state = useCanvasStore.getState()
      if (payload.eventType === 'DELETE') {
        const id = payload.old.id as string | undefined
        if (!id || !state.connections.some((c) => c.id === id)) return
        const nextConns = state.connections.filter((c) => c.id !== id)
        savedConnsRef.current = nextConns
        useCanvasStore.setState({ connections: nextConns })
        return
      }

      const incoming = connFromDb(payload.new)
      const idx = state.connections.findIndex((c) => c.id === incoming.id)
      if (idx >= 0 && connectionsEqual(state.connections[idx], incoming)) return
      const nextConns = idx >= 0
        ? state.connections.map((c, i) => (i === idx ? incoming : c))
        : [...state.connections, incoming]
      savedConnsRef.current = nextConns
      useCanvasStore.setState({ connections: nextConns })
    }

    async function init() {
      setBoardStatus('loading')

      try {
        // Verify the board exists (it was created explicitly in BoardList)
        const { data: { user } } = await supabase.auth.getUser()
        const { data: boardData } = await supabase
          .from('boards').select('id, owner_id, is_guest').eq('id', boardId).maybeSingle()

        if (!boardData) {
          if (!cancelled) onNotFound()
          return
        }

        // Guest boards (migración 016) used to schedule a delete-on-`pagehide`
        // here — removed: `pagehide` fires on a plain reload too (not just a
        // real close), which deleted the board out from under someone still
        // editing; getOrCreateGuestBoardId() then found its localStorage id
        // gone and silently spun up a brand-new empty board. Cleanup is now
        // purely time-based (see AdminBoards.tsx, "Lienzos de invitado +24h").
        setIsGuestBoard(!!boardData.is_guest)

        let role: BoardRole | null = boardData.owner_id === user?.id ? 'owner' : null
        if (!role) {
          const { data: collab } = await supabase
            .from('board_collaborators').select('role')
            .eq('board_id', boardId).eq('user_id', user?.id ?? '').maybeSingle()
          role = (collab?.role as BoardRole) ?? null
        }
        // Admin bypass (migración 013): el admin tiene acceso total vía RLS a
        // cualquier board aunque no sea dueño ni colaborador — sin esto, la UI
        // (Toolbar/BoardTitleBar/PropertiesPanel/etc., todas derivan de boardRole)
        // lo trataría igual que a un desconocido sin controles de edición.
        if (!role && ADMIN_EMAIL && user?.email === ADMIN_EMAIL) role = 'owner'
        if (cancelled) return
        setBoardRole(role)

        const { shapes, connections } = await fetchAndHydrate()
        if (cancelled) return

        // Hydrate store while boardStatus is still 'loading' (guards against spurious save)
        useCanvasStore.setState({ shapes, connections })

        // The hydration above still goes through the debounced undo-history
        // handleSet; wait it out before clearing so the initial load itself
        // never becomes an undoable step (and history never leaks across boards).
        setTimeout(() => useCanvasStore.temporal.getState().clear(), HISTORY_DEBOUNCE_MS + 100)

        // Track what we just loaded so the first subscription fire doesn't re-save
        savedShapesRef.current = shapes
        savedConnsRef.current  = connections
        // Mark load complete BEFORE flipping boardStatus to 'ready' so the
        // subscriber's isLoadingRef guard is already false when Zustand notifies.
        isLoadingRef.current = false

        setBoardId(boardId)
        setBoardDirty(false)
        setBoardStatus('ready')

        subscribeRealtime()
      } catch (err) {
        console.error('[Supabase] init failed:', err)
        if (!cancelled) setBoardStatus('error')
      }
    }

    // ── Realtime: un canal por board, cerrado en el cleanup de este efecto ─────
    // hadDisconnected distingue la primera vez que el canal queda SUBSCRIBED
    // (ya cubierta por el fetch de init()) de una reconexión tras CHANNEL_ERROR/
    // TIMED_OUT — Realtime no garantiza haber entregado los eventos ocurridos
    // durante el corte, así que en ese caso repetimos el fetch completo en vez
    // de confiar en que el estado local siga al día.
    let hadDisconnected = false
    function subscribeRealtime() {
      if (cancelled) return
      channelRef.current = supabase
        .channel(`board-${boardId}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'shapes', filter: `board_id=eq.${boardId}` },
          handleShapeChange
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'connections', filter: `board_id=eq.${boardId}` },
          handleConnectionChange
        )
        .subscribe((status) => {
          if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            hadDisconnected = true
            return
          }
          if (status === 'SUBSCRIBED' && hadDisconnected) {
            hadDisconnected = false
            fetchAndHydrate()
              .then(({ shapes, connections }) => {
                if (cancelled || useCanvasStore.getState().boardId !== boardId) return
                savedShapesRef.current = shapes
                savedConnsRef.current  = connections
                useCanvasStore.setState({ shapes, connections })
              })
              .catch((err) => console.error('[Supabase] reconnect refetch failed:', err))
          }
        })
    }

    init()

    const unsub = useCanvasStore.subscribe((state) => {
      if (isLoadingRef.current) return                // block until init() completes
      if (state.boardStatus !== 'ready') return
      // Viewers can never mutate shapes/connections (blocked in the store itself),
      // so this is a defensive no-op — but skip explicitly to avoid ever attempting
      // a write the RLS would reject anyway.
      if (state.boardRole === 'viewer') return
      if (
        state.shapes      === savedShapesRef.current &&
        state.connections === savedConnsRef.current
      ) return

      // Guard re-entry: calling setBoardDirty triggers this same subscriber again
      // (it subscribes to the whole store) — without the check it recurses forever.
      if (!state.boardDirty) setBoardDirty(true)

      if (timerRef.current) clearTimeout(timerRef.current)
      timerRef.current = setTimeout(async () => {
        // Double-check we're still loaded and the board hasn't been torn down
        if (isLoadingRef.current) return
        const { shapes, connections, boardId: activeBoardId } = useCanvasStore.getState()
        if (activeBoardId !== boardId) return   // stale timer from a previous board
        savedShapesRef.current = shapes
        savedConnsRef.current  = connections
        const ok = await syncToSupabase(boardId, shapes, connections)
        if (useCanvasStore.getState().boardId === boardId) setBoardDirty(!ok)
      }, DEBOUNCE_MS)
    })

    return () => {
      cancelled = true
      unsub()
      if (timerRef.current) clearTimeout(timerRef.current)
      if (channelRef.current) {
        supabase.removeChannel(channelRef.current)
        channelRef.current = null
      }
      useCanvasStore.temporal.getState().clear()
      // Reset board state so the next board starts clean
      useCanvasStore.setState({
        shapes: [],
        connections: [],
        boardId: null,
        boardStatus: 'loading',
        boardRole: null,
        boardDirty: false,
        isGuestBoard: false,
        selectedShapeIds: [],
        selectedConnectionId: null,
        editingShapeId: null,
        panelOpen: false,
      })
    }
  }, [boardId]) // eslint-disable-line react-hooks/exhaustive-deps
}
