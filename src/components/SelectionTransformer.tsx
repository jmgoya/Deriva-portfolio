import { useCallback, useEffect, useRef, useState } from 'react'
import { Transformer, Circle, Group, Rect, Text as KonvaText } from 'react-konva'
import type Konva from 'konva'
import type { KonvaEventObject } from 'konva/lib/Node'
import { useCanvasStore } from '../store'
import { useTheme } from '../theme'
import { getAllDescendantIds } from '../utils/graph'
import { SNAP_PX, MAX_SNAP_THRESHOLD, nearestEdgeSnap, axisEdges } from '../utils/snap'
import { hideGuides, hideGuideX, hideGuideY, showGuideX, showGuideY } from '../snapGuideState'
import type { Shape } from '../types'

interface Props {
  stageRef: React.RefObject<Konva.Stage | null>
}

// ── Rotation snap ──────────────────────────────────────────────────────────────
const ROT_SNAP_EVERY = 45
const ROT_SNAP_ZONE  = 5

function angularDist(a: number, b: number): number {
  return Math.abs(((a - b + 180 + 360) % 360) - 180)
}

function applyRotSnap(angle: number): { value: number; snapped: boolean } {
  const norm = ((angle % 360) + 360) % 360
  for (let t = 0; t < 360; t += ROT_SNAP_EVERY) {
    if (angularDist(norm, t) <= ROT_SNAP_ZONE) {
      const diff = ((t - norm + 180 + 360) % 360) - 180
      return { value: Math.round((angle + diff) * 10) / 10, snapped: true }
    }
  }
  return { value: angle, snapped: false }
}

// ── Size / aspect snap ─────────────────────────────────────────────────────────
const SQUARE_SNAP_PX = 15
const TR_PAD = 2

const CORNER_ANCHORS = new Set(['top-left', 'top-right', 'bottom-left', 'bottom-right'])

type BBox = { x: number; y: number; width: number; height: number; rotation: number }

// ── Corner rotation handles (single-selection only) ────────────────────────────
function cornerHandles(shape: Shape, scale: number) {
  const cx  = shape.x + shape.width  / 2
  const cy  = shape.y + shape.height / 2
  const hw  = shape.width  / 2
  const hh  = shape.height / 2
  const rad = shape.rotation * Math.PI / 180
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  const off = 22 / scale
  const d   = off * 0.707

  return [
    { key: 'tl', lx: -hw - d, ly: -hh - d },
    { key: 'tr', lx:  hw + d, ly: -hh - d },
    { key: 'br', lx:  hw + d, ly:  hh + d },
    { key: 'bl', lx: -hw - d, ly:  hh + d },
  ].map(({ key, lx, ly }) => ({
    key,
    x: cx + lx * cos - ly * sin,
    y: cy + lx * sin + ly * cos,
  }))
}

// ── Floating label ─────────────────────────────────────────────────────────────
function FloatLabel({
  text, cx, topY, sc, snapped, t,
}: {
  text: string
  cx: number
  topY: number
  sc: number
  snapped: boolean
  t: ReturnType<typeof useTheme>
}) {
  const fontSize = 12 / sc
  const padX     = 7  / sc
  const padY     = 4  / sc
  const labelW   = text.length * fontSize * 0.64 + padX * 2
  const labelH   = fontSize + padY * 2
  const gap      = 12 / sc
  const bg = snapped
    ? t.accent
    : t.mode === 'dark' ? 'rgba(16,16,32,0.92)' : 'rgba(244,244,252,0.95)'
  const fg = snapped ? '#ffffff' : t.textPrimary

  return (
    <Group x={cx - labelW / 2} y={topY - labelH - gap} listening={false}>
      <Rect width={labelW} height={labelH} fill={bg} cornerRadius={3 / sc} />
      <KonvaText x={padX} y={padY} text={text} fontSize={fontSize} fill={fg}
        fontFamily="Inter, sans-serif" fontStyle="600" listening={false} />
    </Group>
  )
}

// ── Component ──────────────────────────────────────────────────────────────────
export function SelectionTransformer({ stageRef }: Props) {
  const t               = useTheme()
  const selectedShapeIds = useCanvasStore((s) => s.selectedShapeIds)
  const shapes          = useCanvasStore((s) => s.shapes)
  const connections     = useCanvasStore((s) => s.connections)
  const viewport        = useCanvasStore((s) => s.viewport)
  const updateShape     = useCanvasStore((s) => s.updateShape)
  const readOnly        = useCanvasStore((s) => s.boardRole) === 'viewer'
  const trRef           = useRef<Konva.Transformer>(null)

  // Single-selection shape (null when 0 or 2+ selected)
  const shape = selectedShapeIds.length === 1
    ? (shapes.find((s) => s.id === selectedShapeIds[0]) ?? null)
    : null

  // Rotation (single-selection only)
  const [rotating, setRotating] = useState(false)
  const rotRef = useRef({ startAngle: 0, startRot: 0, cx: 0, cy: 0 })

  // Resize live info (single-selection only)
  const [resizeInfo, setResizeInfo] = useState<{
    cx: number; cy: number; w: number; h: number; snapped: boolean
  } | null>(null)

  // Stable refs for callbacks
  const scaleRef        = useRef(viewport.scale)
  const selCountRef     = useRef(selectedShapeIds.length)
  useEffect(() => { scaleRef.current    = viewport.scale        }, [viewport.scale])
  useEffect(() => { selCountRef.current = selectedShapeIds.length }, [selectedShapeIds.length])

  // Per-transform state (set in onTransformStart, used by boundBoxFn)
  const isCornerDragRef     = useRef(false)
  const originalAspectRef   = useRef(1)

  // Attach / detach Transformer nodes
  useEffect(() => {
    const tr    = trRef.current
    const stage = stageRef.current
    if (!tr || !stage) return

    const nodes = readOnly ? [] : selectedShapeIds
      .map((id) => stage.findOne(`#${id}`))
      .filter((n): n is Konva.Node => n != null)
    tr.nodes(nodes)

    // Konva's Transformer wires its own native "drag every attached node
    // together" proxy onto EVERY node whenever 2+ are attached (internal
    // _proxyDrag, see Transformer.js). That fights with the passenger-based
    // group drag already implemented in ShapeNode's handleDragStart/Move/End,
    // which — unlike Konva's proxy — correctly cascades into container
    // members and connection descendants. Grabbing any selected shape used
    // to make Konva ALSO start a real native drag on every other selected
    // node, compounding on top of the manual passenger movement and causing
    // the group to jump/desync. Strip only the Transformer's own namespaced
    // dragstart/dragmove listeners so its native group-drag never engages;
    // its transform-change listeners (which keep the selection box glued to
    // the live position during resize/drag) are untouched.
    if (nodes.length > 1) {
      const ns = (tr as unknown as { _getEventNamespace(): string })._getEventNamespace()
      nodes.forEach((n) => n.off(`dragstart.${ns} dragmove.${ns}`))
    }

    tr.getLayer()?.batchDraw()
  }, [selectedShapeIds, stageRef, readOnly])

  // Rotation tracking (single-selection only)
  useEffect(() => {
    if (!rotating || !shape) return
    const stage = stageRef.current
    if (!stage) return

    const { startAngle, startRot, cx, cy } = rotRef.current
    const container = stage.container()
    container.style.cursor = 'crosshair'

    function onMove() {
      const pos = stage!.getRelativePointerPosition()
      if (!pos) return
      const raw = startRot + (Math.atan2(pos.y - cy, pos.x - cx) * 180 / Math.PI
                              - startAngle * 180 / Math.PI)
      updateShape(shape!.id, { rotation: applyRotSnap(raw).value })
    }

    function stop() {
      setRotating(false)
      container.style.cursor = ''
    }

    stage.on('mousemove.rot', onMove)
    stage.on('mouseup.rot',   stop)
    window.addEventListener('mouseup', stop)
    return () => {
      stage.off('mousemove.rot')
      stage.off('mouseup.rot')
      window.removeEventListener('mouseup', stop)
      container.style.cursor = ''
    }
  }, [rotating]) // eslint-disable-line react-hooks/exhaustive-deps

  function startRotation(e: KonvaEventObject<MouseEvent>, sh: Shape) {
    e.cancelBubble = true
    const stage = stageRef.current
    if (!stage) return
    const pos = stage.getRelativePointerPosition()
    if (!pos) return
    const cx = sh.x + sh.width  / 2
    const cy = sh.y + sh.height / 2
    rotRef.current = {
      startAngle: Math.atan2(pos.y - cy, pos.x - cx),
      startRot: sh.rotation, cx, cy,
    }
    setRotating(true)
  }

  // Called at the start of each transformer drag — captures anchor type and aspect ratio
  function handleTransformStart() {
    if (!shape || selCountRef.current !== 1) {
      isCornerDragRef.current = false
      return
    }
    const anchor = trRef.current?.getActiveAnchor() ?? ''
    isCornerDragRef.current   = CORNER_ANCHORS.has(anchor)
    originalAspectRef.current = shape.width / Math.max(1, shape.height)
  }

  // boundBoxFunc:
  //   - CORNER handles → maintain aspect ratio + optional square snap
  //   - SIDE handles   → free (only the indicated axis changes)
  //   - both           → alignment-snap the edge(s) actually being dragged
  //                       against every other shape's edges/centers
  const boundBoxFn = useCallback((_oldBox: BBox, newBox: BBox): BBox => {
    if (selCountRef.current !== 1) return newBox

    const pad2   = TR_PAD * 2
    const anchor = trRef.current?.getActiveAnchor() ?? ''
    const isCorner = CORNER_ANCHORS.has(anchor)

    let result = { ...newBox }

    if (isCorner) {
      // ── Aspect ratio for corners ───────────────────────────────────────────
      if (isCornerDragRef.current) {
        const ratio     = originalAspectRef.current
        const proposedW = Math.abs(newBox.width)  - pad2
        const proposedH = Math.abs(newBox.height) - pad2

        let finalW: number, finalH: number
        // Constrain by whichever dimension is proportionally tighter
        if (proposedW / ratio <= proposedH) {
          finalW = Math.max(1, proposedW)
          finalH = finalW / ratio
        } else {
          finalH = Math.max(1, proposedH)
          finalW = finalH * ratio
        }

        const newWP = finalW + pad2
        const newHP = finalH + pad2

        if (anchor === 'top-left') {
          result = { ...newBox, x: newBox.x + newBox.width - newWP, y: newBox.y + newBox.height - newHP, width: newWP, height: newHP }
        } else if (anchor === 'top-right') {
          result = { ...newBox, y: newBox.y + newBox.height - newHP, width: newWP, height: newHP }
        } else if (anchor === 'bottom-right') {
          result = { ...newBox, width: newWP, height: newHP }
        } else {
          result = { ...newBox, x: newBox.x + newBox.width - newWP, width: newWP, height: newHP }
        }
      }

      // ── Square snap (overrides aspect ratio when very close to 1:1) ────────
      {
        const w = result.width  - pad2
        const h = result.height - pad2
        if (w > 1 && h > 1 && Math.abs(w - h) <= Math.min(SQUARE_SNAP_PX / scaleRef.current, MAX_SNAP_THRESHOLD)) {
          const side = (w + h) / 2 + pad2
          if (anchor === 'top-left') {
            result = { ...result, x: result.x + result.width - side, y: result.y + result.height - side, width: side, height: side }
          } else if (anchor === 'top-right') {
            result = { ...result, y: result.y + result.height - side, width: side, height: side }
          } else if (anchor === 'bottom-right') {
            result = { ...result, width: side, height: side }
          } else {
            result = { ...result, x: result.x + result.width - side, width: side, height: side }
          }
        }
      }
    }

    // ── Alignment snap: the edge(s) this anchor moves, against every other
    // shape's edges/centers at the SAME level only (own container siblings, or
    // other top-level shapes — never across container boundaries) — same idea
    // as move-snap in ShapeNode, but only the free edge(s) move here instead of
    // the whole shape. Ignores TR_PAD (the border padding around the actual
    // shape) so the snapped position matches the real shape outline, not the
    // slightly-larger selection box.
    {
      const shapeId = trRef.current?.nodes()[0]?.id()
      const allShapes = useCanvasStore.getState().shapes
      const resizing = allShapes.find((s) => s.id === shapeId)
      const others = allShapes.filter((s) => s.id !== shapeId && s.containerId === resizing?.containerId)
      const threshold = Math.min(SNAP_PX / scaleRef.current, MAX_SNAP_THRESHOLD)
      const xEdges = axisEdges(others, 'x')
      const yEdges = axisEdges(others, 'y')

      const wantLeft   = anchor.includes('left')
      const wantRight  = anchor.includes('right')
      const wantTop    = anchor.includes('top')
      const wantBottom = anchor.includes('bottom')

      let snappedX: number | null = null
      let snappedY: number | null = null

      if (wantLeft) {
        const actual = result.x + TR_PAD
        const snapped = nearestEdgeSnap(actual, xEdges, threshold)
        if (snapped !== null) {
          const delta = snapped - actual
          result = { ...result, x: result.x + delta, width: result.width - delta }
          snappedX = snapped
        }
      } else if (wantRight) {
        const actual = result.x + result.width - TR_PAD
        const snapped = nearestEdgeSnap(actual, xEdges, threshold)
        if (snapped !== null) { result = { ...result, width: result.width + (snapped - actual) }; snappedX = snapped }
      }
      if (wantTop) {
        const actual = result.y + TR_PAD
        const snapped = nearestEdgeSnap(actual, yEdges, threshold)
        if (snapped !== null) {
          const delta = snapped - actual
          result = { ...result, y: result.y + delta, height: result.height - delta }
          snappedY = snapped
        }
      } else if (wantBottom) {
        const actual = result.y + result.height - TR_PAD
        const snapped = nearestEdgeSnap(actual, yEdges, threshold)
        if (snapped !== null) { result = { ...result, height: result.height + (snapped - actual) }; snappedY = snapped }
      }

      if (snappedX !== null) showGuideX(snappedX); else hideGuideX()
      if (snappedY !== null) showGuideY(snappedY); else hideGuideY()
    }

    return result
  }, [])

  // Live size label during resize
  function handleTransform() {
    if (!shape) return
    const nodes = trRef.current?.nodes()
    if (!nodes?.length) return
    const node = nodes[0] as Konva.Group
    const w = Math.round(Math.max(1, shape.width  * Math.abs(node.scaleX())))
    const h = Math.round(Math.max(1, shape.height * Math.abs(node.scaleY())))
    setResizeInfo({
      cx: node.x(), cy: node.y(), w, h,
      snapped: Math.abs(w - h) <= Math.min(SQUARE_SNAP_PX / scaleRef.current, MAX_SNAP_THRESHOLD),
    })
  }

  function handleTransformEnd() {
    setResizeInfo(null)
    hideGuides()
    const nodes = trRef.current?.nodes() as Konva.Group[] | undefined
    if (!nodes?.length) return

    nodes.forEach((node) => {
      const shapeId = node.id()
      const sh = shapes.find((s) => s.id === shapeId)
      if (!sh) return

      const sx   = Math.abs(node.scaleX())
      const sy   = Math.abs(node.scaleY())
      const newW = Math.max(1, sh.width  * sx)
      const newH = Math.max(1, sh.height * sy)
      node.scaleX(1)
      node.scaleY(1)

      const newCX = node.x()
      const newCY = node.y()

      updateShape(shapeId, {
        x: newCX - newW / 2,
        y: newCY - newH / 2,
        width:  newW,
        height: newH,
        rotation: node.rotation(),
        // Font size intentionally NOT scaled — matches Miro behavior
      })

      // Cascade position/size to descendants (single-shape resize only)
      if (selectedShapeIds.length === 1) {
        const oldCX = sh.x + sh.width  / 2
        const oldCY = sh.y + sh.height / 2

        getAllDescendantIds(shapeId, connections).forEach((descId) => {
          const desc = shapes.find((s) => s.id === descId)
          if (!desc) return

          const relX = sh.width  > 0 ? (desc.x + desc.width  / 2 - oldCX) / (sh.width  / 2) : 0
          const relY = sh.height > 0 ? (desc.y + desc.height / 2 - oldCY) / (sh.height / 2) : 0

          updateShape(descId, {
            x: newCX + relX * (newW / 2) - Math.max(1, desc.width  * sx) / 2,
            y: newCY + relY * (newH / 2) - Math.max(1, desc.height * sy) / 2,
            width:  Math.max(1, desc.width  * sx),
            height: Math.max(1, desc.height * sy),
          })
        })
      }
    })

    // React re-renders the shapes with new dimensions asynchronously.
    // Re-attach transformer nodes after the render so it recomputes its
    // bounding box from the updated children (otherwise the box stays stale
    // and a second resize compounds the error).
    requestAnimationFrame(() => {
      const tr = trRef.current
      if (!tr) return
      tr.nodes(tr.nodes())
      tr.getLayer()?.batchDraw()
    })
  }

  const sc = viewport.scale
  const r  = 6   / sc
  const sw = 1.5 / sc

  // ── Angle label (single selection, while rotating) ─────────────────────────
  let angleLabel = null
  if (rotating && shape) {
    const { snapped } = applyRotSnap(shape.rotation)
    const deg  = Math.round(((shape.rotation % 360) + 360) % 360)
    const cx   = shape.x + shape.width  / 2
    const cy   = shape.y + shape.height / 2
    const hw   = shape.width  / 2
    const hh   = shape.height / 2
    const rot  = shape.rotation * Math.PI / 180
    const halfAABBH = Math.abs(hw * Math.sin(rot)) + Math.abs(hh * Math.cos(rot))

    angleLabel = (
      <FloatLabel text={`${deg}°`} cx={cx} topY={cy - halfAABBH}
        sc={sc} snapped={snapped} t={t} />
    )
  }

  // ── Size label (single selection, while resizing) ──────────────────────────
  let sizeLabel = null
  if (resizeInfo) {
    const { cx, cy, w, h, snapped } = resizeInfo
    sizeLabel = (
      <FloatLabel text={snapped ? `${w} × ${w}  ⬛` : `${w} × ${h}`}
        cx={cx} topY={cy - h / 2}
        sc={sc} snapped={snapped} t={t} />
    )
  }

  return (
    <>
      <Transformer
        ref={trRef}
        keepRatio={false}
        rotateEnabled={false}
        padding={TR_PAD}
        borderStroke={t.accent}
        borderStrokeWidth={1.5}
        anchorStroke={t.accent}
        anchorFill="#ffffff"
        anchorSize={9}
        anchorCornerRadius={2}
        boundBoxFunc={boundBoxFn}
        onTransformStart={handleTransformStart}
        onTransform={handleTransform}
        onTransformEnd={handleTransformEnd}
      />

      {/* Corner rotation handles — single selection only */}
      {shape && !readOnly && cornerHandles(shape, sc).map(({ key, x, y }) => (
        <Circle
          key={key}
          x={x} y={y}
          radius={r}
          fill={t.accent}
          stroke="white"
          strokeWidth={sw}
          onMouseEnter={(e) => {
            const s = e.target.getStage()
            if (s) s.container().style.cursor = 'crosshair'
          }}
          onMouseLeave={(e) => {
            if (!rotating) {
              const s = e.target.getStage()
              if (s) s.container().style.cursor = ''
            }
          }}
          onMouseDown={(e) => startRotation(e, shape)}
        />
      ))}

      {angleLabel}
      {sizeLabel}
    </>
  )
}
