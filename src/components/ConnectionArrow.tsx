import { useState } from 'react'
import { Group, Line, Circle, Rect, Text } from 'react-konva'
import type Konva from 'konva'
import type { KonvaEventObject } from 'konva/lib/Node'
import { useCanvasStore } from '../store'
import { anchorCanvasPos, nearestAnchor, ANCHOR_POINTS, connectionGeometry, arrowHeadPoints, crowFootSegments, nearestTOnBezier } from '../utils/geometry'
import { connectionEndMarker } from '../utils/connectionMarkers'
import { connectionLabelBox, resolveConnectionLabel, LABEL_PAD_X, LABEL_PAD_Y, LABEL_LINE_HEIGHT, defaultConnectionLabel } from '../utils/connectionLabels'
import type { Connection, ShapeAnchor } from '../types'

// ── Constants ──────────────────────────────────────────────────────────────────

const DASH: Record<string, number[]> = {
  solid: [], dashed: [12, 6], dotted: [3, 5],
}

// ── Helpers ────────────────────────────────────────────────────────────────────

function sameAnchor(a: ShapeAnchor | null, b: ShapeAnchor | undefined): boolean {
  if (!a || !b) return false
  return a.px === b.px && a.py === b.py
}

// ── Component ──────────────────────────────────────────────────────────────────

interface Props {
  connection: Connection
}

export function ConnectionArrow({ connection }: Props) {
  const shapes                  = useCanvasStore((s) => s.shapes)
  const viewport                = useCanvasStore((s) => s.viewport)
  const selectedConnectionId    = useCanvasStore((s) => s.selectedConnectionId)
  const setSelectedConnectionId = useCanvasStore((s) => s.setSelectedConnectionId)
  const openPanelForConnection  = useCanvasStore((s) => s.openPanelForConnection)
  const updateConnection        = useCanvasStore((s) => s.updateConnection)
  const editingConnectionId     = useCanvasStore((s) => s.editingConnectionId)
  const setEditingConnectionId  = useCanvasStore((s) => s.setEditingConnectionId)
  const themeMode               = useCanvasStore((s) => s.theme)
  const readOnly                = useCanvasStore((s) => s.boardRole) === 'viewer'

  const from = shapes.find((s) => s.id === connection.fromShapeId)
  const to   = shapes.find((s) => s.id === connection.toShapeId)
  if (!from || !to) return null

  const { start, end, cp, cp1, cp2 } = connectionGeometry(from, to, connection.fromAnchor, connection.toAnchor, connection.curve)
  const isSelected = selectedConnectionId === connection.id
  const sc = viewport.scale

  const color   = isSelected ? 'rgba(250,204,21,1)' : connection.style.color
  const strokeW = isSelected ? connection.style.width + 1 : connection.style.width
  const marker  = connectionEndMarker(connection)

  // ── Anchor drag state ─────────────────────────────────────────────────────────
  const [hovFrom, setHovFrom] = useState(false)
  const [hovTo,   setHovTo]   = useState(false)
  const [dragFrom, setDragFrom] = useState(false)
  const [dragTo,   setDragTo]   = useState(false)
  const [snapFrom, setSnapFrom] = useState<ShapeAnchor | null>(null)
  const [snapTo,   setSnapTo]   = useState<ShapeAnchor | null>(null)

  const showFromGrid = (hovFrom || dragFrom) && isSelected
  const showToGrid   = (hovTo   || dragTo)   && isSelected

  // From-handle drag — always resolves to one of the 9 fixed anchors, never "auto".
  // (non-null: `from`/`to` were checked above and never reassigned; TS can't see that across the closure)
  function onFromDragMove(e: KonvaEventObject<DragEvent>) {
    const node = e.target as Konva.Node
    setSnapFrom(nearestAnchor(from!, node.x(), node.y()))
  }
  function onFromDragEnd(e: KonvaEventObject<DragEvent>) {
    setDragFrom(false); setHovFrom(false)
    const node = e.target as Konva.Node
    updateConnection(connection.id, { fromAnchor: nearestAnchor(from!, node.x(), node.y()) })
    setSnapFrom(null)
  }

  // To-handle drag
  function onToDragMove(e: KonvaEventObject<DragEvent>) {
    const node = e.target as Konva.Node
    setSnapTo(nearestAnchor(to!, node.x(), node.y()))
  }
  function onToDragEnd(e: KonvaEventObject<DragEvent>) {
    setDragTo(false); setHovTo(false)
    const node = e.target as Konva.Node
    updateConnection(connection.id, { toAnchor: nearestAnchor(to!, node.x(), node.y()) })
    setSnapTo(null)
  }

  // Curve-handle drag (same logic as before)
  function handleCPDrag(e: KonvaEventObject<DragEvent>) {
    const node = e.target as Konva.Node
    const mx = (start.x + end.x) / 2
    const my = (start.y + end.y) / 2
    updateConnection(connection.id, { curve: { dx: node.x() - mx, dy: node.y() - my } })
  }
  function handleCPDragEnd(e: KonvaEventObject<DragEvent>) {
    const node = e.target as Konva.Node
    const mx = (start.x + end.x) / 2
    const my = (start.y + end.y) / 2
    const offX = node.x() - mx, offY = node.y() - my
    if (Math.hypot(offX, offY) < 10 / sc) {
      updateConnection(connection.id, { curve: undefined })
    } else {
      updateConnection(connection.id, { curve: { dx: offX, dy: offY } })
    }
  }
  function handleCPDblClick(e: KonvaEventObject<MouseEvent>) {
    e.cancelBubble = true
    updateConnection(connection.id, { curve: undefined })
  }

  // ── Click / context menu ──────────────────────────────────────────────────────
  function handleClick(e: KonvaEventObject<MouseEvent>) {
    if (e.evt.button !== 0) return
    e.cancelBubble = true
    setSelectedConnectionId(connection.id)
  }
  function handleContextMenu(e: KonvaEventObject<MouseEvent>) {
    e.cancelBubble = true
    e.evt.preventDefault()
    openPanelForConnection(connection.id)
  }

  // Double-clicking anywhere on the line edits its label, creating an empty one
  // on the spot if the connection had none — same gesture that edits a shape's
  // text, so there's nothing new to learn.
  // Structural param, not KonvaEventObject<MouseEvent>: the same handler serves
  // onDblClick and onDblTap, whose event types have nothing in common but this.
  function handleDblClick(e: { cancelBubble: boolean }) {
    if (readOnly) return
    e.cancelBubble = true
    if (!connection.label) {
      updateConnection(connection.id, { label: defaultConnectionLabel(themeMode) })
    }
    setEditingConnectionId(connection.id)
  }

  // ── Label ─────────────────────────────────────────────────────────────────────
  const geometry = { start, end, cp, cp1, cp2 }
  const label    = resolveConnectionLabel(connection.label, themeMode)
  // While the HTML textarea is open on top, the Konva copy underneath would
  // show through it at the old size — hide it for the duration.
  const labelBox = label && editingConnectionId !== connection.id
    ? connectionLabelBox(geometry, label)
    : null

  // Dragging the chip slides it along its own line rather than moving it freely:
  // the label belongs to the connection, so the only degree of freedom it has is
  // `position` (0..1). Konva reports where the pointer went; we project that
  // back onto the curve and let the re-render snap the chip there.
  function handleLabelDragEnd(e: KonvaEventObject<DragEvent>) {
    if (!labelBox || !label) return
    const node = e.target as Konva.Node
    const t = nearestTOnBezier(geometry, node.x() + labelBox.width / 2, node.y() + labelBox.height / 2)
    updateConnection(connection.id, { label: { ...label, position: t } })
  }

  // ── Anchor grid renderer ──────────────────────────────────────────────────────
  function AnchorGrid({ shape, active, snap: snapAnchor }: {
    shape: NonNullable<typeof from>
    active: ShapeAnchor | undefined
    snap: ShapeAnchor | null
  }) {
    return <>
      {ANCHOR_POINTS.map((a) => {
        const pos      = anchorCanvasPos(shape, a)
        const isSnap   = sameAnchor(snapAnchor, a)   // would snap here
        const isActive = sameAnchor(a as ShapeAnchor, active)  // currently attached here
        const r = (isSnap ? 7 : isActive ? 6 : 4.5) / sc
        return (
          <Circle
            key={`${a.px},${a.py}`}
            x={pos.x} y={pos.y}
            radius={r}
            fill={isSnap ? 'rgba(99,102,241,1)' : isActive ? 'rgba(20,184,166,0.85)' : 'rgba(255,255,255,0.9)'}
            stroke={isSnap ? 'white' : 'rgba(99,102,241,0.65)'}
            strokeWidth={1.5 / sc}
            listening={false}
          />
        )
      })}
    </>
  }

  const hr  = 6   / sc
  const hsw = 1.5 / sc
  const ehr = 5.5 / sc  // endpoint handle radius

  return (
    <Group onClick={handleClick} onContextMenu={handleContextMenu} onDblClick={handleDblClick} onDblTap={handleDblClick}>

      {/* ── Bezier curve ── */}
      <Line
        id={`${connection.id}-bezier`}
        bezier
        points={[start.x, start.y, cp1.x, cp1.y, cp2.x, cp2.y, end.x, end.y]}
        stroke={color}
        strokeWidth={strokeW}
        dash={DASH[connection.style.style]}
        lineCap="round"
        lineJoin="round"
        hitStrokeWidth={18}
      />

      {/* ── End marker: filled arrowhead, or crow's foot (cardinality) ── */}
      {marker === 'arrow' && (
        <Line
          id={`${connection.id}-arrow`}
          closed
          points={arrowHeadPoints(end, cp2, connection.style.width)}
          fill={color}
          strokeWidth={0}
          listening={false}
        />
      )}
      {marker === 'crow' && crowFootSegments(end, cp2, connection.style.width).map((points, i) => (
        <Line
          key={i}
          id={`${connection.id}-crow-${i}`}
          points={points}
          stroke={color}
          strokeWidth={strokeW}
          lineCap="round"
          listening={false}
        />
      ))}

      {/* ── Label chip: the "sí"/"no" of a decision, the name of a signal ── */}
      {labelBox && label && (
        <Group
          x={labelBox.x} y={labelBox.y}
          draggable={!readOnly}
          onDragEnd={handleLabelDragEnd}
          onMouseEnter={(e) => { const s = e.target.getStage(); if (s) s.container().style.cursor = 'move' }}
          onMouseLeave={(e) => { const s = e.target.getStage(); if (s) s.container().style.cursor = '' }}
        >
          <Rect
            width={labelBox.width} height={labelBox.height}
            fill={label.bgFill}
            cornerRadius={4}
            stroke={isSelected ? color : undefined}
            strokeWidth={isSelected ? 1 / sc : 0}
          />
          <Text
            x={LABEL_PAD_X} y={LABEL_PAD_Y}
            width={labelBox.width - LABEL_PAD_X * 2}
            text={label.content}
            fontFamily={label.fontFamily}
            fontSize={label.fontSize}
            lineHeight={LABEL_LINE_HEIGHT}
            fill={label.color}
            align="center"
            listening={false}
          />
        </Group>
      )}

      {/* ── Selected state ─────────────────────────────────────────── */}
      {isSelected && (
        <>
          {/* Curve guide lines */}
          <Line
            points={[start.x, start.y, cp.x, cp.y]}
            stroke="rgba(148,163,184,0.55)"
            strokeWidth={1 / sc}
            dash={[5 / sc, 4 / sc]}
            listening={false}
          />
          <Line
            points={[cp.x, cp.y, end.x, end.y]}
            stroke="rgba(148,163,184,0.55)"
            strokeWidth={1 / sc}
            dash={[5 / sc, 4 / sc]}
            listening={false}
          />

          {/* Curve control handle */}
          <Circle
            x={cp.x} y={cp.y}
            radius={hr}
            fill="white"
            stroke="rgba(99,102,241,1)"
            strokeWidth={hsw}
            draggable={!readOnly}
            onDragMove={handleCPDrag}
            onDragEnd={handleCPDragEnd}
            onDblClick={handleCPDblClick}
            onMouseEnter={(e) => { const s = e.target.getStage(); if (s) s.container().style.cursor = 'crosshair' }}
            onMouseLeave={(e) => { const s = e.target.getStage(); if (s) s.container().style.cursor = '' }}
            onClick={(e) => { e.cancelBubble = true }}
          />

          {/* Endpoint handle — FROM */}
          <Circle
            x={start.x} y={start.y}
            radius={ehr}
            fill="white"
            stroke="rgba(20,184,166,1)"
            strokeWidth={hsw}
            draggable={!readOnly}
            onMouseEnter={(e) => {
              setHovFrom(true)
              const s = e.target.getStage(); if (s) s.container().style.cursor = 'crosshair'
            }}
            onMouseLeave={(e) => {
              if (!dragFrom) setHovFrom(false)
              const s = e.target.getStage(); if (s) s.container().style.cursor = ''
            }}
            onDragStart={() => setDragFrom(true)}
            onDragMove={onFromDragMove}
            onDragEnd={onFromDragEnd}
            onClick={(e) => { e.cancelBubble = true }}
          />

          {/* Endpoint handle — TO */}
          <Circle
            x={end.x} y={end.y}
            radius={ehr}
            fill="white"
            stroke="rgba(20,184,166,1)"
            strokeWidth={hsw}
            draggable={!readOnly}
            onMouseEnter={(e) => {
              setHovTo(true)
              const s = e.target.getStage(); if (s) s.container().style.cursor = 'crosshair'
            }}
            onMouseLeave={(e) => {
              if (!dragTo) setHovTo(false)
              const s = e.target.getStage(); if (s) s.container().style.cursor = ''
            }}
            onDragStart={() => setDragTo(true)}
            onDragMove={onToDragMove}
            onDragEnd={onToDragEnd}
            onClick={(e) => { e.cancelBubble = true }}
          />
        </>
      )}

      {/* ── Anchor grids (visible on hover or drag of endpoint handles) ── */}
      {showFromGrid && (
        <AnchorGrid shape={from} active={connection.fromAnchor} snap={snapFrom} />
      )}
      {showToGrid && (
        <AnchorGrid shape={to} active={connection.toAnchor} snap={snapTo} />
      )}

    </Group>
  )
}
