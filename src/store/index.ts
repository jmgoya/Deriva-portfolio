import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { temporal } from 'zundo'
import type { Shape, Connection, ShapePatch } from '../types'
import type { ThemeMode } from '../theme'
import type { CanvasDoc } from '../utils/canvasDoc'
import type { TableCellRef } from '../shapes/table'
import { tableHeight } from '../shapes/table'
import { computeFitViewport, MIN_VIEWPORT_SCALE, MAX_VIEWPORT_SCALE } from '../utils/geometry'

// stroke/text are merged sub-object-by-sub-object against the shape's own
// current value rather than replaced outright — a patch only touching
// stroke.color must leave that same shape's stroke.width/style alone, which
// matters once one patch is applied to several shapes at once (updateShapes)
// whose stroke/text otherwise differ. Full-object patches (the existing
// single-shape call sites, which already spread the shape's current stroke/
// text before calling update) merge into themselves as a no-op, so this is
// backward-compatible.
function mergeShapePatch(sh: Shape, patch: ShapePatch): Shape {
  const stroke: Shape['stroke'] = patch.stroke ? { ...sh.stroke, ...patch.stroke } : sh.stroke
  const text: Shape['text']     = patch.text   ? { ...sh.text,   ...patch.text   } : sh.text
  const merged: Shape = { ...sh, ...patch, stroke, text }

  // A table's height is DERIVED from its content, never set independently:
  // adding a row, deleting one, or changing the font size has to resize the
  // shape to match, and a vertical resize drag has nothing meaningful to
  // stretch. Centralized here so every call site (panel, inline cell editor,
  // transformer, AI diff) gets it without having to remember.
  if (merged.type === 'table' && merged.table) {
    return { ...merged, height: tableHeight(merged.table, merged.text.fontSize) }
  }
  return merged
}

// Coalesces rapid updates (e.g. every mousemove frame while dragging) into a
// single undo step, committed shortly after the gesture settles.
export const HISTORY_DEBOUNCE_MS = 400
function debounce<A extends unknown[]>(fn: (...args: A) => void, ms: number): (...args: A) => void {
  let timer: ReturnType<typeof setTimeout> | null = null
  return (...args: A) => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => fn(...args), ms)
  }
}

export interface Viewport {
  x: number
  y: number
  scale: number
}

export type BoardStatus = 'loading' | 'ready' | 'error'
export type BoardRole = 'owner' | 'editor' | 'viewer'

interface CanvasState {
  shapes: Shape[]
  connections: Connection[]
  selectedShapeIds: string[]
  selectedConnectionId: string | null
  editingShapeId: string | null
  // Which cell of a 'table' shape the inline editor is on. Only meaningful
  // while editingShapeId points at a table; null for every other shape (whose
  // editor covers the whole shape, so there's nothing to disambiguate).
  editingCell: TableCellRef | null
  // Connection whose label is being typed into. Separate from editingShapeId
  // because a connection isn't a shape — the two editors never coexist, but
  // sharing one field would mean every shape lookup had to guard against an id
  // that isn't in `shapes` at all.
  editingConnectionId: string | null
  panelOpen: boolean
  viewport: Viewport
  theme: ThemeMode
  boardId: string | null
  boardStatus: BoardStatus
  // null mientras se resuelve; 'viewer' bloquea toda mutación de shapes/connections
  boardRole: BoardRole | null
  // true mientras hay cambios sin sincronizar con Supabase (debounce pendiente o el último intento falló)
  boardDirty: boolean
  // true si el board actual es un lienzo de invitado — sin cuenta propia; se
  // purga por antigüedad (+24h), no al cerrar la pestaña (ver AdminBoards.tsx)
  isGuestBoard: boolean

  addShape: (shape: Shape) => void
  updateShape: (id: string, patch: ShapePatch) => void
  // Applies the same patch to every shape in ids — one `set` call, so the
  // persistence subscriber (useSupabasePersistence) only sees one change and
  // debounces a single save, not one per shape (see PropertiesPanel multi-select).
  updateShapes: (ids: string[], patch: ShapePatch) => void
  removeShape: (id: string) => void
  removeShapes: (ids: string[]) => void
  // One commit for a whole drag gesture (dragged shape + every passenger it
  // carried along) — ShapeNode moves their Konva nodes directly frame-by-frame
  // during the drag itself and only calls this once, at drag end.
  moveShapesTo: (updates: { id: string; x: number; y: number; containerId?: string }[]) => void

  addConnection: (connection: Connection) => void
  updateConnection: (id: string, patch: Partial<Connection>) => void
  removeConnection: (id: string) => void

  setSelectedShapeIds: (ids: string[]) => void
  toggleSelectShape: (id: string) => void
  setSelectedConnectionId: (id: string | null) => void
  setEditingShapeId: (id: string | null) => void
  setEditingCell: (cell: TableCellRef | null) => void
  setEditingConnectionId: (id: string | null) => void
  setViewport: (vp: Partial<Viewport>) => void
  fitToScreen: (canvasW: number, canvasH: number) => void
  toggleTheme: () => void

  // Opens the properties panel for a specific object (atomic: select + open)
  openPanelForShape: (id: string) => void
  openPanelForConnection: (id: string) => void
  closePanel: () => void

  bringToFront: (id: string) => void
  sendToBack: (id: string) => void
  bringForward: (id: string) => void
  sendBackward: (id: string) => void

  setBoardId: (id: string) => void
  setBoardStatus: (status: BoardStatus) => void
  setBoardRole: (role: BoardRole | null) => void
  setBoardDirty: (dirty: boolean) => void
  setIsGuestBoard: (isGuest: boolean) => void

  loadCanvas: (doc: CanvasDoc) => void
  clearCanvas: () => void
  // Wholesale swap of content only (unlike loadCanvas, leaves viewport/theme/
  // selection untouched) — one `set` call so it's a single undo step, used by
  // the AI edit flow to apply an add/update/delete diff against the board.
  replaceContent: (shapes: Shape[], connections: Connection[]) => void
}

export const useCanvasStore = create<CanvasState>()(
  temporal(
    persist(
      (set, get) => ({
        shapes: [],
        connections: [],
        selectedShapeIds: [],
        selectedConnectionId: null,
        editingShapeId: null,
        editingCell: null,
        editingConnectionId: null,
        panelOpen: false,
        viewport: { x: 0, y: 0, scale: 1 },
        theme: 'dark' as ThemeMode,
        boardId: null,
        boardStatus: 'loading' as BoardStatus,
        boardRole: null,
        boardDirty: false,
        isGuestBoard: false,

        addShape: (shape) => {
          if (get().boardRole === 'viewer') return
          set((s) => ({ shapes: [...s.shapes, shape] }))
        },

        updateShape: (id, patch) => {
          if (get().boardRole === 'viewer') return
          set((s) => ({
            shapes: s.shapes.map((sh) => (sh.id === id ? mergeShapePatch(sh, patch) : sh)),
          }))
        },

        updateShapes: (ids, patch) => {
          if (get().boardRole === 'viewer') return
          const idSet = new Set(ids)
          set((s) => ({
            shapes: s.shapes.map((sh) => (idSet.has(sh.id) ? mergeShapePatch(sh, patch) : sh)),
          }))
        },

        removeShape: (id) => {
          if (get().boardRole === 'viewer') return
          set((s) => ({
            // Deleting a container frees its members (containerId cleared) rather
            // than deleting them too — never destroy data the user didn't select.
            shapes: s.shapes
              .filter((sh) => sh.id !== id)
              .map((sh) => (sh.containerId === id ? { ...sh, containerId: undefined } : sh)),
            connections: s.connections.filter(
              (c) => c.fromShapeId !== id && c.toShapeId !== id
            ),
            selectedShapeIds: s.selectedShapeIds.filter((sid) => sid !== id),
          }))
        },

        removeShapes: (ids) => {
          if (get().boardRole === 'viewer') return
          set((s) => {
            const idSet = new Set(ids)
            return {
              shapes: s.shapes
                .filter((sh) => !idSet.has(sh.id))
                .map((sh) => (sh.containerId && idSet.has(sh.containerId) ? { ...sh, containerId: undefined } : sh)),
              connections: s.connections.filter(
                (c) => !idSet.has(c.fromShapeId) && !idSet.has(c.toShapeId)
              ),
              selectedShapeIds: [],
            }
          })
        },

        moveShapesTo: (updates) => {
          if (get().boardRole === 'viewer') return
          set((s) => {
            const byId = new Map(updates.map((u) => [u.id, u]))
            return {
              shapes: s.shapes.map((sh) => {
                const u = byId.get(sh.id)
                return u ? { ...sh, x: u.x, y: u.y, containerId: u.containerId } : sh
              }),
            }
          })
        },

        addConnection: (connection) => {
          if (get().boardRole === 'viewer') return
          set((s) => ({ connections: [...s.connections, connection] }))
        },

        updateConnection: (id, patch) => {
          if (get().boardRole === 'viewer') return
          set((s) => ({
            connections: s.connections.map((c) => (c.id === id ? { ...c, ...patch } : c)),
          }))
        },

        removeConnection: (id) => {
          if (get().boardRole === 'viewer') return
          set((s) => ({
            connections: s.connections.filter((c) => c.id !== id),
            selectedConnectionId: null,
          }))
        },

        fitToScreen: (canvasW, canvasH) =>
          set((s) => {
            const viewport = computeFitViewport(s.shapes, canvasW, canvasH)
            return viewport ? { viewport } : {}
          }),

        // Selecting one or more shapes (plain click, lasso, Ctrl+A, paste…) opens
        // the panel the same way a plain click already does for one shape;
        // an empty selection closes it.
        setSelectedShapeIds: (ids) =>
          set({ selectedShapeIds: ids, selectedConnectionId: null, panelOpen: ids.length > 0 }),

        toggleSelectShape: (id) =>
          set((s) => {
            const newIds = s.selectedShapeIds.includes(id)
              ? s.selectedShapeIds.filter((sid) => sid !== id)
              : [...s.selectedShapeIds, id]
            return { selectedShapeIds: newIds, selectedConnectionId: null, panelOpen: newIds.length > 0 }
          }),

        setSelectedConnectionId: (id) =>
          set({ selectedConnectionId: id, selectedShapeIds: [], ...(id === null ? { panelOpen: false } : {}) }),

        // Leaving edit mode always drops the cell too — a stale cell reference
        // would point into a table that may no longer have that row.
        setEditingShapeId: (id) => set(id === null ? { editingShapeId: null, editingCell: null } : { editingShapeId: id }),

        setEditingCell: (cell) => set({ editingCell: cell }),

        // Editing a connection's label also selects it, so the properties panel
        // (with the label's font/color controls) is up while you type.
        setEditingConnectionId: (id) =>
          set(id === null
            ? { editingConnectionId: null }
            : { editingConnectionId: id, selectedConnectionId: id, selectedShapeIds: [], editingShapeId: null }),

        // Atomic: select + open panel in one update (avoids momentary closed state).
        // Right-clicking a shape that's already part of a bigger selection keeps
        // that whole selection (so it just opens the panel for the group), the
        // same way most apps' context-menu-on-a-multi-selection behaves — only
        // an unselected shape collapses the selection down to just itself.
        openPanelForShape: (id) =>
          set((s) => ({
            selectedShapeIds: s.selectedShapeIds.includes(id) && s.selectedShapeIds.length > 1
              ? s.selectedShapeIds
              : [id],
            selectedConnectionId: null,
            panelOpen: true,
          })),

        openPanelForConnection: (id) =>
          set({ selectedConnectionId: id, selectedShapeIds: [], panelOpen: true }),

        closePanel: () => set({ panelOpen: false }),
        setViewport: (vp) =>
          set((s) => ({
            viewport: {
              ...s.viewport, ...vp,
              scale: vp.scale === undefined ? s.viewport.scale
                : Math.max(MIN_VIEWPORT_SCALE, Math.min(MAX_VIEWPORT_SCALE, vp.scale)),
            },
          })),
        toggleTheme: () =>
          set((s) => ({ theme: s.theme === 'dark' ? 'light' : 'dark' })),

        bringToFront: (id) => {
          if (get().boardRole === 'viewer') return
          set((s) => {
            const idx = s.shapes.findIndex((sh) => sh.id === id)
            if (idx < 0 || idx === s.shapes.length - 1) return {}
            const arr = [...s.shapes]
            arr.push(arr.splice(idx, 1)[0])
            return { shapes: arr }
          })
        },

        sendToBack: (id) => {
          if (get().boardRole === 'viewer') return
          set((s) => {
            const idx = s.shapes.findIndex((sh) => sh.id === id)
            if (idx <= 0) return {}
            const arr = [...s.shapes]
            arr.unshift(arr.splice(idx, 1)[0])
            return { shapes: arr }
          })
        },

        bringForward: (id) => {
          if (get().boardRole === 'viewer') return
          set((s) => {
            const idx = s.shapes.findIndex((sh) => sh.id === id)
            if (idx < 0 || idx === s.shapes.length - 1) return {}
            const arr = [...s.shapes]
            ;[arr[idx], arr[idx + 1]] = [arr[idx + 1], arr[idx]]
            return { shapes: arr }
          })
        },

        sendBackward: (id) => {
          if (get().boardRole === 'viewer') return
          set((s) => {
            const idx = s.shapes.findIndex((sh) => sh.id === id)
            if (idx <= 0) return {}
            const arr = [...s.shapes]
            ;[arr[idx - 1], arr[idx]] = [arr[idx], arr[idx - 1]]
            return { shapes: arr }
          })
        },

        setBoardId: (id) => set({ boardId: id }),
        setBoardStatus: (status) => set({ boardStatus: status }),
        setBoardRole: (role) => set({ boardRole: role }),
        setBoardDirty: (dirty) => set({ boardDirty: dirty }),
        setIsGuestBoard: (isGuest) => set({ isGuestBoard: isGuest }),

        loadCanvas: (doc) => {
          if (get().boardRole === 'viewer') return
          set({
            shapes: doc.shapes.map((sh) => ({ ...sh, text: {
              ...sh.text,
              align: sh.text.align ?? 'center',
              verticalAlign: sh.text.verticalAlign ?? 'middle',
              bold: sh.text.bold ?? false,
              italic: sh.text.italic ?? false,
            } })),
            connections: doc.connections,
            viewport: doc.viewport,
            theme: doc.theme,
            selectedShapeIds: [],
            selectedConnectionId: null,
            editingShapeId: null,
            editingCell: null,
            editingConnectionId: null,
            panelOpen: false,
          })
        },

        clearCanvas: () => {
          if (get().boardRole === 'viewer') return
          set({
            shapes: [],
            connections: [],
            selectedShapeIds: [],
            selectedConnectionId: null,
            editingShapeId: null,
            editingCell: null,
            editingConnectionId: null,
            panelOpen: false,
            viewport: { x: 0, y: 0, scale: 1 },
          })
        },

        replaceContent: (shapes, connections) => {
          if (get().boardRole === 'viewer') return
          set({ shapes, connections })
        },
      }),
      {
        name: 'deriva-v1',
        // Only theme persists to localStorage; shapes/connections live in Supabase.
        partialize: (s) => ({
          theme: s.theme,
        }),
      }
    ),
    {
      // Undo/redo tracks only canvas content — not selection, viewport, theme, etc.
      partialize: (s) => ({ shapes: s.shapes, connections: s.connections }),
      equality: (a, b) => a.shapes === b.shapes && a.connections === b.connections,
      handleSet: (handleSet) => debounce(handleSet, HISTORY_DEBOUNCE_MS),
    }
  )
)
