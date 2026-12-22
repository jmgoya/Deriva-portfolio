import { useState, useEffect, useRef } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { Stage, Layer, Line, Rect } from 'react-konva'
import type Konva from 'konva'
import { useCanvasStore } from '../store'
import { useSupabasePersistence } from '../hooks/useSupabasePersistence'
import { shapeBorderPoint, nearestAnchor, viewportToInclude, MIN_VIEWPORT_SCALE, MAX_VIEWPORT_SCALE } from '../utils/geometry'
import { findContainerAt, containerRenderOrder } from '../utils/graph'
import { SHAPE_PRESETS } from '../shapes/presets'
import { snapGuides } from '../snapGuideState'
import { ShapeNode } from './ShapeNode'
import { ConnectionArrow } from './ConnectionArrow'
import { SelectionTransformer } from './SelectionTransformer'
import { TextEditor } from './TextEditor'
import { RichTextEditor } from './RichTextEditor'
import { TableEditor } from './TableEditor'
import { ConnectionLabelEditor } from './ConnectionLabelEditor'
import { PropertiesPanel } from './PropertiesPanel'
import { Toolbar, SIDEBAR_W } from './Toolbar'
import { BoardTitleBar } from './BoardTitleBar'
import { Welcome } from './Welcome'
import { drag } from '../dragState'
import { ctrl } from '../ctrlState'
import { clipboard } from '../clipboardState'
import { cloneShapes } from '../utils/clone'
import { useTheme } from '../theme'
import { removeStorageImages, imagePaths } from '../utils/storage'
import type { Connection, Shape } from '../types'

const SCALE_BY  = 1.08
const MIN_SCALE = MIN_VIEWPORT_SCALE
const MAX_SCALE = MAX_VIEWPORT_SCALE

function makeId() {
  return crypto.randomUUID()
}

function selectedSubgraph(store: ReturnType<typeof useCanvasStore.getState>) {
  const ids = store.selectedShapeIds
  const shapes = store.shapes.filter((s) => ids.includes(s.id))
  const connections = store.connections.filter((c) => ids.includes(c.fromShapeId) && ids.includes(c.toShapeId))
  return { shapes, connections }
}

// AABB intersection for lasso — approximates rotated shapes
function shapeIntersectsRect(sh: Shape, minX: number, minY: number, maxX: number, maxY: number) {
  const cx  = sh.x + sh.width  / 2
  const cy  = sh.y + sh.height / 2
  const hw  = sh.width  / 2
  const hh  = sh.height / 2
  const rot = sh.rotation * Math.PI / 180
  const aabbHW = hw * Math.abs(Math.cos(rot)) + hh * Math.abs(Math.sin(rot))
  const aabbHH = hw * Math.abs(Math.sin(rot)) + hh * Math.abs(Math.cos(rot))
  return cx - aabbHW < maxX && cx + aabbHW > minX &&
         cy - aabbHH < maxY && cy + aabbHH > minY
}

export function Canvas() {
  const { boardId } = useParams<{ boardId: string }>()
  const navigate    = useNavigate()

  useSupabasePersistence(boardId!, () => navigate('/'))

  const boardStatus         = useCanvasStore((s) => s.boardStatus)
  const boardRole           = useCanvasStore((s) => s.boardRole)
  const readOnly            = boardRole === 'viewer'
  const shapes              = useCanvasStore((s) => s.shapes)
  const connections         = useCanvasStore((s) => s.connections)
  const viewport            = useCanvasStore((s) => s.viewport)
  const setViewport         = useCanvasStore((s) => s.setViewport)
  const fitToScreen         = useCanvasStore((s) => s.fitToScreen)
  const setSelectedShapeIds = useCanvasStore((s) => s.setSelectedShapeIds)
  const setSelectedConnectionId = useCanvasStore((s) => s.setSelectedConnectionId)
  const closePanel          = useCanvasStore((s) => s.closePanel)
  const removeShapes        = useCanvasStore((s) => s.removeShapes)
  const removeConnection    = useCanvasStore((s) => s.removeConnection)
  const addShape            = useCanvasStore((s) => s.addShape)
  const addConnection       = useCanvasStore((s) => s.addConnection)
  const t = useTheme()

  const [size, setSize]   = useState({ width: window.innerWidth, height: window.innerHeight })
  const stageRef          = useRef<Konva.Stage>(null)

  // Pan state
  const isPanning    = useRef(false)
  const lastPointer  = useRef({ x: 0, y: 0 })
  const [spaceDown, setSpaceDown] = useState(false)
  const spaceRef     = useRef(false)

  // Lasso — fully ref-based to avoid stale closures between mousemove / mouseup
  const lassoBox     = useRef<{ x1: number; y1: number; x2: number; y2: number } | null>(null)
  const lassoRectRef = useRef<Konva.Rect>(null)
  // Flag so Stage onClick doesn't clear the selection that lasso just made
  const lassoDidSelect = useRef(false)

  // Alignment snap guide lines — same ref-based approach, registered into the
  // snapGuideState singleton so ShapeNode's drag handler and SelectionTransformer's
  // resize handler can show/hide them without going through React state.
  const guideXRef = useRef<Konva.Line>(null)
  const guideYRef = useRef<Konva.Line>(null)
  useEffect(() => {
    snapGuides.x = guideXRef.current
    snapGuides.y = guideYRef.current
  }, [])

  // Drag-from-sidebar ghost
  const [dragOver, setDragOver] = useState<{ x: number; y: number; type: Shape['type'] } | null>(null)

  // Connection drawing
  const [connectFrom, setConnectFrom]       = useState<string | null>(null)
  const [connectPreview, setConnectPreview] = useState<{ x: number; y: number } | null>(null)
  const isConnecting = connectFrom !== null

  // ── Native wheel listener (passive:false required for preventDefault) ────────
  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    const container = stage.container()

    function onWheel(e: WheelEvent) {
      e.preventDefault()
      const stored = useCanvasStore.getState().viewport
      // Read actual Stage position — may lead the store if pan is in progress
      // (non-null: `stage` was checked above and never reassigned; TS can't see that across the closure)
      const stageX = stage!.x()
      const stageY = stage!.y()
      const rect     = container.getBoundingClientRect()
      const pointerX = e.clientX - rect.left
      const pointerY = e.clientY - rect.top
      const dir      = e.deltaY < 0 ? 1 : -1
      const newScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE,
        stored.scale * (dir > 0 ? SCALE_BY : 1 / SCALE_BY)
      ))
      const at = { x: (pointerX - stageX) / stored.scale, y: (pointerY - stageY) / stored.scale }
      useCanvasStore.getState().setViewport({
        scale: newScale,
        x: pointerX - at.x * newScale,
        y: pointerY - at.y * newScale,
      })
    }

    container.addEventListener('wheel', onWheel, { passive: false })
    return () => container.removeEventListener('wheel', onWheel)
  }, []) // runs once after mount when stageRef is ready

  // ── Window resize ────────────────────────────────────────────────────────────
  useEffect(() => {
    const onResize = () => setSize({ width: window.innerWidth, height: window.innerHeight })
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  // ── Keyboard shortcuts ───────────────────────────────────────────────────────
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // Track Ctrl/Meta for multi-select (Konva events don't reliably expose this)
      if (e.key === 'Control' || e.key === 'Meta') ctrl.held = true

      const target = e.target as HTMLElement
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target?.isContentEditable) return

      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault(); spaceRef.current = true; setSpaceDown(true)
      }
      if (e.code === 'Escape') {
        setSelectedShapeIds([])
        setSelectedConnectionId(null)
        closePanel()
        setConnectFrom(null)
        setConnectPreview(null)
      }
      if ((e.code === 'Delete' || e.code === 'Backspace') && !readOnly) {
        const store = useCanvasStore.getState()
        if (store.selectedShapeIds.length > 0) {
          const toDelete = store.shapes.filter((s) => store.selectedShapeIds.includes(s.id))
          removeStorageImages(imagePaths(toDelete))
          removeShapes(store.selectedShapeIds)
        } else if (store.selectedConnectionId) {
          removeConnection(store.selectedConnectionId)
        }
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'f') {
        e.preventDefault()
        fitToScreen(window.innerWidth - SIDEBAR_W, window.innerHeight)
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'a') {
        e.preventDefault()
        setSelectedShapeIds(useCanvasStore.getState().shapes.map((s) => s.id))
      }
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        useCanvasStore.temporal.getState().undo()
      }
      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) {
        e.preventDefault()
        useCanvasStore.temporal.getState().redo()
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
        const store = useCanvasStore.getState()
        if (store.selectedShapeIds.length > 0) {
          clipboard.data = selectedSubgraph(store)
          clipboard.pasteCount = 0
        }
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v' && clipboard.data && !readOnly) {
        e.preventDefault()
        clipboard.pasteCount += 1
        const offset = 24 * clipboard.pasteCount
        const { boardId: activeBoardId } = useCanvasStore.getState()
        cloneShapes(clipboard.data.shapes, clipboard.data.connections, offset, offset, activeBoardId)
          .then(({ shapes: ns, connections: nc }) => {
            ns.forEach((s) => addShape(s))
            nc.forEach((c) => addConnection(c))
            setSelectedShapeIds(ns.map((s) => s.id))
            keepVisible(ns)
          })
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd' && !readOnly) {
        const store = useCanvasStore.getState()
        if (store.selectedShapeIds.length > 0) {
          e.preventDefault()
          const { shapes: selShapes, connections: selConns } = selectedSubgraph(store)
          cloneShapes(selShapes, selConns, 24, 24, store.boardId)
            .then(({ shapes: ns, connections: nc }) => {
              ns.forEach((s) => addShape(s))
              nc.forEach((c) => addConnection(c))
              setSelectedShapeIds(ns.map((s) => s.id))
              keepVisible(ns)
            })
        }
      }
    }
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Control' || e.key === 'Meta') ctrl.held = false
      if (e.code === 'Space') { spaceRef.current = false; setSpaceDown(false) }
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup',   onKeyUp)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup',   onKeyUp)
    }
  }, [setSelectedShapeIds, setSelectedConnectionId, removeShapes, removeConnection, fitToScreen, readOnly])

  // Cancel connection on window mouseup (handles release outside the Stage)
  useEffect(() => {
    if (!isConnecting) return
    const stop = () => { setConnectFrom(null); setConnectPreview(null) }
    window.addEventListener('mouseup', stop)
    return () => window.removeEventListener('mouseup', stop)
  }, [isConnecting])

  // Paste/duplicate offset their clones a growing amount from the original
  // (see Ctrl+V/Ctrl+D below) — repeat either enough times and the new shapes
  // walk off the edge of the current view with no visible sign anything
  // happened. Nudge the viewport out just enough to keep new content in
  // frame; a no-op (returns null) whenever it already fits.
  function keepVisible(newShapes: Shape[]) {
    const nv = viewportToInclude(useCanvasStore.getState().viewport, size.width - SIDEBAR_W, size.height, newShapes)
    if (nv) setViewport(nv)
  }

  // ── Drag-from-sidebar ────────────────────────────────────────────────────────
  function toCanvas(clientX: number, clientY: number) {
    const { x: vx, y: vy, scale } = useCanvasStore.getState().viewport
    return { x: (clientX - SIDEBAR_W - vx) / scale, y: (clientY - vy) / scale }
  }
  function dropSize(type: Shape['type']) {
    const { scale } = useCanvasStore.getState().viewport
    if (type === 'container') {
      return {
        w: Math.max(160, Math.min(700, Math.round(340 / scale))),
        h: Math.max(120, Math.min(500, Math.round(240 / scale))),
      }
    }
    // Tables are only ever dropped through a preset, which sizes the shape from
    // its own rows (buildTableShape) — this is just the drop-preview outline, so
    // it uses that same fixed size instead of the generic viewport-scaled one.
    if (type === 'table') return { w: 230, h: 130 }
    return {
      w: Math.max(60, Math.min(400, Math.round(160 / scale))),
      h: Math.max(50, Math.min(300, Math.round(120 / scale))),
    }
  }
  function handleDragOver(e: React.DragEvent<HTMLDivElement>) {
    if (!drag.type) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
    setDragOver({ ...toCanvas(e.clientX, e.clientY), type: drag.type })
  }
  function handleDragLeave() { setDragOver(null) }
  function handleDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault()
    setDragOver(null)
    const type = drag.type
    if (!type) return
    const presetId = drag.presetId
    drag.type = null
    drag.presetId = null
    const pos = toCanvas(e.clientX, e.clientY)

    if (presetId) {
      const preset = SHAPE_PRESETS.find((p) => p.id === presetId)
      if (!preset) return
      const built = preset.build(pos.x, pos.y)
      const container = built[0]
      container.containerId = findContainerAt(useCanvasStore.getState().shapes, container.id, pos.x, pos.y)
      built.forEach((s) => addShape(s))
      return
    }

    const { w, h } = dropSize(type)
    const newId = makeId()
    addShape({
      id: newId, type,
      x: pos.x - w / 2, y: pos.y - h / 2,
      width: w, height: h, rotation: 0,
      fill: 'rgba(99,102,241,0.35)',
      stroke: { color: 'rgba(99,102,241,1)', width: 2, style: 'solid' },
      text: { content: '', fontFamily: 'Inter', fontSize: 15, color: 'rgba(255,255,255,1)', rotation: 0, align: 'center', verticalAlign: 'middle', bold: false, italic: false },
      containerId: findContainerAt(useCanvasStore.getState().shapes, newId, pos.x, pos.y),
    })
  }

  // ── Stage mouse events ───────────────────────────────────────────────────────
  function handleMouseDown(e: Konva.KonvaEventObject<MouseEvent>) {
    const onEmptyCanvas = e.target === stageRef.current
    // Pan: Space+drag, or right-click on empty canvas only (not on a shape/connection)
    if (spaceRef.current || (e.evt.button === 2 && onEmptyCanvas)) {
      isPanning.current = true
      lastPointer.current = { x: e.evt.clientX, y: e.evt.clientY }
      e.evt.preventDefault()
      return
    }
    // Start lasso when left-clicking on empty canvas (not on a shape, not connecting)
    if (e.evt.button === 0 && onEmptyCanvas && !isConnecting) {
      const pos = stageRef.current?.getRelativePointerPosition()
      if (!pos) return
      lassoBox.current = { x1: pos.x, y1: pos.y, x2: pos.x, y2: pos.y }
      lassoDidSelect.current = false
      // Show the lasso rect (start at zero size)
      const r = lassoRectRef.current
      if (r) {
        r.x(pos.x); r.y(pos.y); r.width(0); r.height(0)
        r.visible(true)
        r.getLayer()?.batchDraw()
      }
    }
  }

  function handleMouseMove(e: Konva.KonvaEventObject<MouseEvent>) {
    // Pan — update Stage directly to avoid React re-renders on every frame
    if (isPanning.current) {
      const dx = e.evt.clientX - lastPointer.current.x
      const dy = e.evt.clientY - lastPointer.current.y
      lastPointer.current = { x: e.evt.clientX, y: e.evt.clientY }
      const stage = stageRef.current
      if (stage) {
        stage.x(stage.x() + dx)
        stage.y(stage.y() + dy)
        stage.batchDraw()
      }
      return
    }
    // Connection preview
    if (isConnecting) {
      const pos = stageRef.current?.getRelativePointerPosition()
      if (pos) setConnectPreview({ x: pos.x, y: pos.y })
      return
    }
    // Update lasso rect imperatively (no React state = no re-render on every frame)
    if (lassoBox.current) {
      const pos = stageRef.current?.getRelativePointerPosition()
      if (!pos) return
      lassoBox.current.x2 = pos.x
      lassoBox.current.y2 = pos.y
      const r = lassoRectRef.current
      if (r) {
        const x = Math.min(lassoBox.current.x1, pos.x)
        const y = Math.min(lassoBox.current.y1, pos.y)
        r.x(x); r.y(y)
        r.width(Math.abs(pos.x - lassoBox.current.x1))
        r.height(Math.abs(pos.y - lassoBox.current.y1))
        r.getLayer()?.batchDraw()
      }
    }
  }

  function handleMouseUp(e: Konva.KonvaEventObject<MouseEvent>) {
    // Sync pan position to store when releasing (single write, not every frame)
    if (isPanning.current) {
      isPanning.current = false
      const stage = stageRef.current
      if (stage) setViewport({ x: stage.x(), y: stage.y() })
      return
    }
    isPanning.current = false

    // Finalize connection
    if (isConnecting) {
      const targetId = findShapeId(e.target)
      if (targetId && targetId !== connectFrom) {
        const fromShape = shapes.find((s) => s.id === connectFrom)
        const toShape    = shapes.find((s) => s.id === targetId)
        if (fromShape && toShape) {
          const fromCenter = { x: toShape.x + toShape.width / 2, y: toShape.y + toShape.height / 2 }
          const toCenter   = { x: fromShape.x + fromShape.width / 2, y: fromShape.y + fromShape.height / 2 }
          addConnection({
            id: makeId(),
            fromShapeId: connectFrom!,
            toShapeId: targetId,
            // Fixed anchors — pinned to the border, don't re-aim as shapes move.
            fromAnchor: nearestAnchor(fromShape, fromCenter.x, fromCenter.y),
            toAnchor:   nearestAnchor(toShape, toCenter.x, toCenter.y),
            style: { color: 'rgba(165,180,252,1)', width: 2, style: 'solid' },
            arrowHead: true,
          } as Connection)
        }
      }
      setConnectFrom(null)
      setConnectPreview(null)
      return
    }

    // Finalize lasso — read bounds from ref, no stale closure
    if (lassoBox.current) {
      const { x1, y1, x2, y2 } = lassoBox.current
      const minX = Math.min(x1, x2), maxX = Math.max(x1, x2)
      const minY = Math.min(y1, y2), maxY = Math.max(y1, y2)

      // Hide lasso rect
      const r = lassoRectRef.current
      if (r) { r.visible(false); r.getLayer()?.batchDraw() }
      lassoBox.current = null

      if (maxX - minX > 4 || maxY - minY > 4) {
        // Lasso is additive — union with existing selection
        // Note: setSelectedShapeIds already clears selectedConnectionId internally
        const hit  = shapes.filter((sh) => shapeIntersectsRect(sh, minX, minY, maxX, maxY)).map((sh) => sh.id)
        const prev = useCanvasStore.getState().selectedShapeIds
        setSelectedShapeIds([...new Set([...prev, ...hit])])
        lassoDidSelect.current = true   // block onClick from clearing selection
      } else {
        // Tiny movement = simple click on empty canvas → deselect
        setSelectedShapeIds([])
      }
    }
  }

  // onClick fires after mouseUp — guard against clearing a fresh lasso selection
  function handleStageClick(e: Konva.KonvaEventObject<MouseEvent>) {
    if (lassoDidSelect.current) {
      lassoDidSelect.current = false
      return
    }
    if (e.target === stageRef.current) {
      setSelectedShapeIds([])
      setSelectedConnectionId(null)
      closePanel()
    }
  }

  function findShapeId(node: Konva.Node): string | null {
    const ids = new Set(useCanvasStore.getState().shapes.map((s) => s.id))
    let cur: Konva.Node | null = node
    while (cur) {
      if (ids.has(cur.id())) return cur.id()
      cur = cur.getParent() as Konva.Node | null
    }
    return null
  }

  function handleConnectionStart(fromShapeId: string) {
    if (readOnly) return
    setConnectFrom(fromShapeId)
    const pos = stageRef.current?.getRelativePointerPosition()
    if (pos) setConnectPreview({ x: pos.x, y: pos.y })
  }

  // Connection preview arrow start point
  const fromShape    = connectFrom ? shapes.find((s) => s.id === connectFrom) : null
  const previewStart = fromShape && connectPreview ? shapeBorderPoint(fromShape, connectPreview.x, connectPreview.y) : null

  const isDraggable = !spaceDown && !isConnecting && !readOnly
  const cursor = spaceDown    ? (isPanning.current ? 'grabbing' : 'grab')
               : isConnecting ? 'crosshair'
               : 'default'

  const sc = viewport.scale

  return (
    <>
      <Toolbar stageRef={stageRef} />
      <div
        style={{
          paddingLeft: SIDEBAR_W, width: '100vw', height: '100vh', overflow: 'hidden',
          backgroundColor: t.canvas,
          backgroundImage: `radial-gradient(circle, ${t.canvasDot} 1px, transparent 1px)`,
          backgroundSize: '28px 28px',
        }}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <Stage
          ref={stageRef}
          width={size.width - SIDEBAR_W}
          height={size.height}
          x={viewport.x}
          y={viewport.y}
          scaleX={sc}
          scaleY={sc}
          style={{ background: 'transparent', cursor, display: 'block' }}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onClick={handleStageClick}
          onContextMenu={(e) => e.evt.preventDefault()}
        >
          <Layer>
            {containerRenderOrder(shapes).map((shape) => (
              <ShapeNode
                key={shape.id}
                shape={shape}
                draggable={isDraggable}
                onConnectionStart={handleConnectionStart}
              />
            ))}

            {connections.map((c) => <ConnectionArrow key={c.id} connection={c} />)}

            {/* Connection preview line */}
            {previewStart && connectPreview && (
              <Line
                points={[previewStart.x, previewStart.y, connectPreview.x, connectPreview.y]}
                stroke="rgba(20,184,166,0.8)"
                strokeWidth={2 / sc}
                dash={[8 / sc, 5 / sc]}
                lineCap="round"
                listening={false}
              />
            )}

            {/* Lasso rect — managed imperatively, always in the DOM */}
            <Rect
              ref={lassoRectRef}
              visible={false}
              fill="rgba(99,102,241,0.08)"
              stroke="rgba(99,102,241,0.65)"
              strokeWidth={1 / sc}
              dash={[6 / sc, 4 / sc]}
              listening={false}
            />

            {/* Alignment snap guides — managed imperatively (snapGuideState.ts) */}
            <Line ref={guideXRef} visible={false} points={[]}
              stroke="rgba(236,72,153,0.9)" strokeWidth={1 / sc} listening={false} />
            <Line ref={guideYRef} visible={false} points={[]}
              stroke="rgba(236,72,153,0.9)" strokeWidth={1 / sc} listening={false} />

            {/* Drag-from-sidebar ghost */}
            {dragOver && (() => {
              const w  = Math.max(60, Math.min(400, Math.round(160 / sc)))
              const h  = Math.max(50, Math.min(300, Math.round(120 / sc)))
              return <Rect x={dragOver.x - w / 2} y={dragOver.y - h / 2} width={w} height={h}
                fill="rgba(99,102,241,0.15)" stroke="rgba(99,102,241,0.8)"
                strokeWidth={2 / sc} dash={[8 / sc, 5 / sc]} listening={false} />
            })()}

            <SelectionTransformer stageRef={stageRef} />
          </Layer>
        </Stage>
      </div>

      <BoardTitleBar boardId={boardId!} />
      {shapes.length === 0 && boardStatus === 'ready' && <Welcome />}
      <TextEditor />
      <RichTextEditor />
      <TableEditor />
      <ConnectionLabelEditor />
      <PropertiesPanel />

      {/* Loading / error overlay */}
      {boardStatus !== 'ready' && (
        <div style={{
          position: 'fixed', inset: 0, display: 'flex', alignItems: 'center',
          justifyContent: 'center', zIndex: 500,
          background: t.mode === 'dark' ? 'rgba(10,10,20,0.75)' : 'rgba(240,240,250,0.75)',
          backdropFilter: 'blur(6px)', fontFamily: 'Inter, sans-serif',
          flexDirection: 'column', gap: 10,
        }}>
          {boardStatus === 'loading' && (
            <>
              <svg width="28" height="28" viewBox="0 0 28 28" fill="none"
                style={{ animation: 'spin 1s linear infinite' }}>
                <circle cx="14" cy="14" r="11" stroke="rgba(99,102,241,0.25)" strokeWidth="3" />
                <path d="M14 3a11 11 0 0111 11" stroke="#6366f1" strokeWidth="3" strokeLinecap="round" />
                <style>{`@keyframes spin { to { transform: rotate(360deg) } }`}</style>
              </svg>
              <span style={{ color: t.textSecondary, fontSize: 13 }}>Cargando lienzo…</span>
            </>
          )}
          {boardStatus === 'error' && (
            <span style={{ color: 'rgba(248,113,113,0.9)', fontSize: 13 }}>
              No se pudo conectar con Supabase. Comprueba las credenciales en .env.local.
            </span>
          )}
        </div>
      )}
    </>
  )
}
