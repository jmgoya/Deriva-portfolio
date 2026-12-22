import { useRef, useState, useEffect } from 'react'
import type Konva from 'konva'
import type { KonvaEventObject } from 'konva/lib/Node'
import { Group, Rect, Line, Shape as KonvaShape, Circle, Text, Image as KonvaImage } from 'react-konva'
import { useCanvasStore } from '../store'
import { getAllDescendantIds, getAllContainerMembers, findContainerAt, resolveClickTarget } from '../utils/graph'
import { computeMoveSnap } from '../utils/snap'
import { connectionGeometry, arrowHeadPoints, crowFootSegments } from '../utils/geometry'
import { showGuideX, showGuideY, hideGuideX, hideGuideY, hideGuides } from '../snapGuideState'
import { ctrl } from '../ctrlState'
import { supabase } from '../lib/supabase'
import { RichText } from './RichText'
import { fontStyleOf } from '../utils/richText'
import { parseRgba } from '../utils/color'
import { shapeVertices, textInsetRect, SHAPE_GEOMETRY, UML_NOTE_FOLD, CONTAINER_HEADER_H } from '../shapes/schema'
import { TABLE_PADDING_X, cellAtPoint, tableLayout } from '../shapes/table'
import { connectionEndMarker } from '../utils/connectionMarkers'
import type { Shape, ShapeType, Connection } from '../types'

// Whole trimmed content must be a URL — \S+ (no whitespace) rather than .+
// rejects a URL followed by other text on a later line, since a real URL
// can't contain literal whitespace/newlines.
const URL_RE = /^https?:\/\/\S+$/i
const LINK_COLOR = '#4da6ff'

// Every shape-creation path defaults text to white (see shapes/presets.ts,
// Canvas.tsx, Toolbar.tsx) — used to tell "user never touched this color"
// apart from an explicit customization, so the link color styling only
// kicks in as a default, never as a forced override of a chosen color.
function isDefaultTextColor(color: string): boolean {
  const { r, g, b } = parseRgba(color)
  return r === 255 && g === 255 && b === 255
}

interface Props {
  shape: Shape
  draggable?: boolean
  onConnectionStart?: (fromShapeId: string) => void
}

const DASH_PATTERNS: Record<string, number[]> = {
  solid: [], dashed: [12, 6], dotted: [3, 5],
}
const CONNECT_HANDLES = [
  { key: 'n', lx:  0,   ly: -0.5 },
  { key: 's', lx:  0,   ly:  0.5 },
  { key: 'e', lx:  0.5, ly:  0   },
  { key: 'w', lx: -0.5, ly:  0   },
]

// Returns flat polygon points [x0,y0, x1,y1, ...] in local space (center = 0,0).
// Returns null for rect-based shapes (rectangle, rounded-rect, note, image, text).
// Backed by shapes/schema.ts — the single source of truth for shape geometry,
// also used by utils/geometry.ts for anchor/border math.
function polygonPts(type: ShapeType, w: number, h: number): number[] | null {
  return shapeVertices(type, w, h)
}

// Clip path for the text group (local space, center = 0,0).
function buildClipFunc(type: ShapeType, w: number, h: number) {
  return (ctx: Konva.Context) => {
    const hw = w / 2, hh = h / 2
    ctx.beginPath()
    const pts = shapeVertices(type, w, h)
    if (pts) {
      ctx.moveTo(pts[0], pts[1])
      for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1])
    } else {
      ctx.rect(-hw, -hh, w, h)
    }
    ctx.closePath()
  }
}

export function ShapeNode({ shape, draggable = true, onConnectionStart }: Props) {
  const { id, x, y, width, height, rotation, fill, stroke, text, type, containerId } = shape

  const moveShapesTo         = useCanvasStore((s) => s.moveShapesTo)
  const shapes               = useCanvasStore((s) => s.shapes)
  const viewport             = useCanvasStore((s) => s.viewport)
  const connections          = useCanvasStore((s) => s.connections)
  const selectedShapeIds     = useCanvasStore((s) => s.selectedShapeIds)
  const setSelectedShapeIds  = useCanvasStore((s) => s.setSelectedShapeIds)
  const toggleSelectShape    = useCanvasStore((s) => s.toggleSelectShape)
  const openPanelForShape    = useCanvasStore((s) => s.openPanelForShape)
  const editingShapeId       = useCanvasStore((s) => s.editingShapeId)
  const setEditingShapeId    = useCanvasStore((s) => s.setEditingShapeId)
  const setEditingCell       = useCanvasStore((s) => s.setEditingCell)
  const readOnly             = useCanvasStore((s) => s.boardRole) === 'viewer'

  const lastDragPos     = useRef({ x: 0, y: 0 })
  const groupRef        = useRef<Konva.Group>(null)
  const isSelected      = selectedShapeIds.includes(id)
  const isMultiSelected = isSelected && selectedShapeIds.length > 1
  const isEditing       = editingShapeId === id

  const cx = x + width / 2
  const cy = y + height / 2
  const hw = width / 2
  const hh = height / 2
  // Safe text area — the full box for rect-kind shapes, a smaller inscribed
  // rect for polygon-kind ones (triangle, hexagon, diamond, parallelogram,
  // uml-note) so wrapping/centering never runs text into a slanted/pointed edge.
  const textBox = textInsetRect(type, width, height)

  // Image loading (only for type === 'image')
  const [imgEl, setImgEl] = useState<HTMLImageElement | null>(null)
  useEffect(() => {
    if (type !== 'image' || !shape.image_path) return
    const { data } = supabase.storage.from('board-images').getPublicUrl(shape.image_path)
    const img = new window.Image()
    img.crossOrigin = 'anonymous'
    img.src = data.publicUrl
    img.onload = () => setImgEl(img)
    return () => { img.onload = null }
  }, [type, shape.image_path])

  // URL detection in text
  const isUrl = URL_RE.test(text.content.trim())

  const strokeProps = {
    stroke: stroke.color,
    strokeWidth: stroke.width,
    dash: DASH_PATTERNS[stroke.style],
  }
  const selShadow = isSelected
    ? { shadowColor: 'rgba(99,102,241,0.5)', shadowBlur: 12, shadowEnabled: true }
    : { shadowEnabled: false as const }

  // ── Shape rendering ──────────────────────────────────────────────────────────
  function renderShape() {
    switch (type) {
      case 'rectangle':
      case 'text':
        return <Rect x={-hw} y={-hh} width={width} height={height}
          fill={fill} {...strokeProps} {...selShadow} />

      case 'uml-actor': {
        const headR = Math.min(width, height) * 0.14
        const headCY = -hh + headR * 1.4
        const bodyTop = headCY + headR
        const bodyBottom = -hh + height * 0.72
        const armY = bodyTop + (bodyBottom - bodyTop) * 0.3
        return <>
          {/* Invisible full-bbox hit target — the visible lines alone are too thin to click reliably */}
          <Rect x={-hw} y={-hh} width={width} height={height} fill="transparent" />
          <Circle x={0} y={headCY} radius={headR} fill={fill} {...strokeProps} {...selShadow} listening={false} />
          <Line points={[0, bodyTop, 0, bodyBottom]} {...strokeProps} listening={false} />
          <Line points={[-hw * 0.6, armY, hw * 0.6, armY]} {...strokeProps} listening={false} />
          <Line points={[0, bodyBottom, -hw * 0.5, hh]} {...strokeProps} listening={false} />
          <Line points={[0, bodyBottom, hw * 0.5, hh]} {...strokeProps} listening={false} />
        </>
      }

      case 'rounded-rect': {
        const r = Math.min(hw, hh) * (SHAPE_GEOMETRY['rounded-rect'].cornerRadiusFraction ?? 0.2)
        return <Rect x={-hw} y={-hh} width={width} height={height}
          fill={fill} cornerRadius={r} {...strokeProps} {...selShadow} />
      }

      case 'circle':
        return <KonvaShape
          x={-hw} y={-hh} width={width} height={height}
          sceneFunc={(ctx, sh) => {
            ctx.beginPath()
            ctx.ellipse(hw, hh, hw, hh, 0, 0, Math.PI * 2)
            ctx.closePath()
            ctx.fillStrokeShape(sh)
          }}
          fill={fill} {...strokeProps} {...selShadow}
        />

      case 'container': {
        const headerH = CONTAINER_HEADER_H(height, text.fontSize)
        return <>
          <Rect x={-hw} y={-hh} width={width} height={height}
            fill={fill} {...strokeProps} {...selShadow} />
          <Rect x={-hw} y={-hh} width={width} height={headerH}
            fill="rgba(0,0,0,0.12)" listening={false} />
          <Line points={[-hw, -hh + headerH, hw, -hh + headerH]}
            stroke={stroke.color} strokeWidth={stroke.width} listening={false} />
        </>
      }

      case 'table': {
        // Everything below is one Konva Group (the shape's own) — the table
        // drags, resizes and rotates as a single unit, unlike the old
        // container-plus-text-rows aggregate it replaces. Individual cells stay
        // editable via hit-testing on double-click (see handleDblClick).
        const table = shape.table
        if (!table) {
          return <Rect x={-hw} y={-hh} width={width} height={height} fill={fill} {...strokeProps} {...selShadow} />
        }
        const fs = text.fontSize
        const layout = tableLayout(table, width, height, fs)
        const { columns: col } = layout
        const rowFont  = { fontFamily: text.fontFamily, fontSize: fs, fill: text.color }
        const ruleProps = { stroke: stroke.color, strokeWidth: Math.max(0.75, stroke.width * 0.6), listening: false as const }
        const titleTop = layout.titleY + layout.stereotypeH

        return <>
          <Rect x={-hw} y={-hh} width={width} height={height}
            fill={fill} {...strokeProps} {...selShadow} />
          {/* Title band */}
          <Rect x={-hw} y={layout.titleY} width={width} height={layout.titleH}
            fill="rgba(0,0,0,0.18)" listening={false} />
          {table.stereotype && (
            <Text x={-hw + TABLE_PADDING_X} y={layout.titleY} width={width - TABLE_PADDING_X * 2}
              height={layout.stereotypeH} text={table.stereotype}
              {...rowFont} fontSize={fs * 0.85} fontStyle="italic"
              align="center" verticalAlign="middle" wrap="none" ellipsis listening={false} />
          )}
          <Text x={-hw + TABLE_PADDING_X} y={titleTop} width={width - TABLE_PADDING_X * 2}
            height={layout.titleH - layout.stereotypeH} text={text.content}
            {...rowFont} fontStyle={fontStyleOf(text.bold, text.italic)}
            align={text.align} verticalAlign="middle" wrap="none" ellipsis listening={false} />

          {layout.sections.map((s, si) => (
            <Group key={s.section.id} listening={false}>
              {/* Separator above every band (the title's own bottom rule included) */}
              <Line points={[-hw, s.y, hw, s.y]} {...ruleProps} />
              {s.rows.map((r) => (
                <Group key={r.row.id}>
                  {col.keyW > 0 && (
                    <Text x={col.keyX} y={r.y} width={col.keyW} height={r.h}
                      text={r.row.key && r.row.key !== 'none' ? r.row.key : ''}
                      {...rowFont} fontSize={fs * 0.82} fontStyle="bold"
                      fill="rgba(250,204,21,0.95)"
                      align="left" verticalAlign="middle" wrap="none" ellipsis />
                  )}
                  <Text x={col.nameX} y={r.y} width={col.nameW} height={r.h}
                    text={r.row.name}
                    {...rowFont}
                    // Underlining primary keys is the usual relational-model
                    // convention, and reads even when colors are customized.
                    textDecoration={r.row.key === 'PK' || r.row.key === 'PK,FK' ? 'underline' : ''}
                    align="left" verticalAlign="middle" wrap="none" ellipsis />
                  {col.typeW > 0 && (
                    <Text x={col.typeX} y={r.y} width={col.typeW} height={r.h}
                      text={r.row.dataType ?? ''}
                      {...rowFont} fontSize={fs * 0.9} fill={text.color} opacity={0.72}
                      align="right" verticalAlign="middle" wrap="none" ellipsis />
                  )}
                </Group>
              ))}
              {/* Column rules — only inside the data bands, never across the title */}
              {si === 0 && col.keyW > 0 && (
                <Line points={[col.nameX, s.y, col.nameX, layout.top + height]} {...ruleProps} opacity={0.5} />
              )}
              {si === 0 && col.typeW > 0 && (
                <Line points={[col.typeX, s.y, col.typeX, layout.top + height]} {...ruleProps} opacity={0.5} />
              )}
            </Group>
          ))}
        </>
      }

      case 'note': {
        const fold = UML_NOTE_FOLD(width, height)
        const noteShadow = isSelected
          ? { shadowColor: 'rgba(99,102,241,0.5)', shadowBlur: 12, shadowOffsetX: 0, shadowOffsetY: 0, shadowEnabled: true }
          : { shadowColor: 'rgba(0,0,0,0.22)', shadowBlur: 8, shadowOffsetX: 3, shadowOffsetY: 3, shadowEnabled: true }
        return <>
          {/* Main body — x/y/width/height let Konva compute the correct bounding box
              for the Transformer; sceneFunc coords are in the Shape's local space (0,0 = top-left). */}
          <KonvaShape
            x={-hw} y={-hh} width={width} height={height}
            sceneFunc={(ctx, sh) => {
              ctx.beginPath()
              ctx.moveTo(0, 0)
              ctx.lineTo(width - fold, 0)
              ctx.lineTo(width, fold)
              ctx.lineTo(width, height)
              ctx.lineTo(0, height)
              ctx.closePath()
              ctx.fillStrokeShape(sh)
            }}
            fill={fill} {...strokeProps} {...noteShadow}
          />
          {/* Fold triangle */}
          <KonvaShape
            x={-hw} y={-hh} width={width} height={height}
            sceneFunc={(ctx, sh) => {
              ctx.beginPath()
              ctx.moveTo(width - fold, 0)
              ctx.lineTo(width - fold, fold)
              ctx.lineTo(width, fold)
              ctx.closePath()
              ctx.fillStrokeShape(sh)
            }}
            fill="rgba(0,0,0,0.13)"
            stroke={stroke.color}
            strokeWidth={stroke.width * 0.5}
            listening={false}
          />
        </>
      }

      case 'image':
        return <>
          {imgEl
            ? <KonvaImage image={imgEl} x={-hw} y={-hh} width={width} height={height}
                stroke={stroke.color} strokeWidth={stroke.width}
                {...(isSelected ? { shadowColor: 'rgba(99,102,241,0.5)', shadowBlur: 12, shadowEnabled: true } : { shadowEnabled: false })} />
            : <Rect x={-hw} y={-hh} width={width} height={height}
                fill="rgba(99,102,241,0.08)"
                stroke={isSelected ? 'rgba(99,102,241,0.7)' : 'rgba(148,163,184,0.3)'}
                strokeWidth={1} dash={[6, 4]} />
          }
        </>

      case 'uml-note': {
        const fold = UML_NOTE_FOLD(width, height)
        const pts = polygonPts(type, width, height)!
        return <>
          <Line closed points={pts} fill={fill} {...strokeProps} lineJoin="round" {...selShadow} />
          {/* Fold triangle accent, same corner the outline itself cuts */}
          <Line closed listening={false}
            points={[hw - fold, -hh, hw, -hh + fold, hw - fold, -hh + fold]}
            fill="rgba(0,0,0,0.13)" stroke={stroke.color} strokeWidth={stroke.width * 0.5} />
        </>
      }

      default: {
        // Polygon shapes: triangle, hexagon, diamond, parallelogram
        const pts = polygonPts(type, width, height) ?? [-hw, -hh, hw, -hh, hw, hh, -hw, hh]
        return <Line closed points={pts} fill={fill} {...strokeProps}
          lineJoin="round" {...selShadow} />
      }
    }
  }

  // ── Event handlers ───────────────────────────────────────────────────────────
  function handleClick(e: KonvaEventObject<MouseEvent>) {
    if (e.evt.button !== 0) return
    e.cancelBubble = true
    // Ctrl/Cmd + click on a shape whose text is a URL → open in new tab.
    // In read-only/viewer boards there's nothing to select or drag, so a
    // plain click opens the link directly without requiring the modifier.
    if (isUrl && (readOnly || e.evt.ctrlKey || e.evt.metaKey)) {
      window.open(text.content.trim(), '_blank', 'noopener,noreferrer')
      return
    }
    if (ctrl.held) {
      toggleSelectShape(id)
    } else {
      // First click on something inside a container selects the container
      // (or its outermost ancestor, for nested containers) instead of drilling
      // straight to the exact shape under the cursor. Clicking again once
      // that group is already selected drills one level deeper.
      setSelectedShapeIds([resolveClickTarget(id, shapes, selectedShapeIds)])
    }
  }

  function handleDblClick(e: KonvaEventObject<MouseEvent>) {
    e.cancelBubble = true
    setSelectedShapeIds([id])
    if (!draggable) return
    // Containers only edit their title from the header strip — the body is
    // reserved for hosting members, a stray double-click there is a no-op.
    if (type === 'container') {
      const local = groupRef.current?.getRelativePointerPosition()
      if (!local || local.y > -hh + CONTAINER_HEADER_H(height, text.fontSize)) return
    }
    // Tables edit ONE cell at a time — which one depends on where inside the
    // shape the double-click landed (title band, a row's name, its data type).
    if (type === 'table') {
      const local = groupRef.current?.getRelativePointerPosition()
      const cell = (local && shape.table)
        ? cellAtPoint(shape.table, width, height, text.fontSize, local.x, local.y)
        : null
      if (!cell) return
      setEditingCell(cell)
    }
    setEditingShapeId(id)
  }

  function handleContextMenu(e: KonvaEventObject<MouseEvent>) {
    e.cancelBubble = true
    e.evt.preventDefault()
    openPanelForShape(id)
  }

  // Konva node refs for every shape carried along this drag gesture (arrow-
  // descendants, this shape's own container members if it's a container, and
  // multi-select siblings) — resolved once at drag start, not recomputed every
  // frame. Moved directly via Konva during the drag (see handleDragMove) so
  // they're repositioned in the exact same paint frame as the shape actually
  // being dragged; the store is only written once, in handleDragEnd. Writing
  // to the store on every mousemove (the old approach) triggered a full
  // shapes-array re-render on every frame for every ShapeNode on the board,
  // which is what made passengers visibly lag behind the dragged shape.
  const passengersRef = useRef<{ id: string; node: Konva.Node }[]>([])

  // Connections whose endpoint(s) are moving this gesture — same imperative
  // treatment as the passenger shapes above: their Konva Line nodes get
  // repositioned directly on every drag frame (see handleDragMove), so a
  // dragged shape's connections visibly follow it instead of jumping into
  // place only once the drag ends and the store commits.
  const connectionRefsRef = useRef<{
    connection: Connection
    bezierNode: Konva.Line | undefined
    // Whichever end marker this connection draws: the single filled arrowhead
    // Line, or the crow's foot's three separate stroked segments.
    arrowNode: Konva.Line | undefined
    crowNodes: Konva.Line[]
  }[]>([])

  function handleDragStart(e: KonvaEventObject<DragEvent>) {
    lastDragPos.current = { x: cx, y: cy }
    const toMove = new Set<string>()
    if (isMultiSelected) {
      // Multi-selection drag: move exactly the shapes the user actually
      // selected, nothing more. Cascading into container members / connection
      // descendants here used to compound across every selected shape (each
      // one re-discovering the others' relations independently), which is
      // what caused groups to desync mid-drag. Relations (container members
      // left behind, connection lines) simply get redrawn from the committed
      // store state once the drag ends instead of tracked live — see the
      // (skipped) connectionRefsRef below and handleDragEnd.
      for (const sid of selectedShapeIds) {
        if (sid === id) continue
        toMove.add(sid)
      }
    } else {
      // Arrow descendants and container members alternate: an arrow can point
      // at a container (its members must ride along too), and a container's
      // member can itself have outgoing arrows (their arrow-descendants must
      // ride along too) — walk the frontier until both relations stop adding
      // anything new, instead of only expanding each relation once from the
      // shape being dragged directly.
      const frontier = [id]
      const seen = new Set([id])
      while (frontier.length > 0) {
        const current = frontier.pop()!
        for (const nid of getAllDescendantIds(current, connections)) {
          if (seen.has(nid)) continue
          seen.add(nid); toMove.add(nid); frontier.push(nid)
        }
        if (shapes.find((s) => s.id === current)?.type === 'container') {
          for (const nid of getAllContainerMembers(current, shapes)) {
            if (seen.has(nid)) continue
            seen.add(nid); toMove.add(nid); frontier.push(nid)
          }
        }
      }
    }
    toMove.delete(id)

    const stage = e.target.getStage()
    passengersRef.current = stage
      ? [...toMove]
          .map((pid) => stage.findOne(`#${pid}`))
          .filter((n): n is Konva.Node => n != null)
          .map((node) => ({ id: node.id(), node }))
      : []

    const movingIds = new Set(toMove)
    movingIds.add(id)
    connectionRefsRef.current = (stage && !isMultiSelected)
      ? connections
          .filter((c) => movingIds.has(c.fromShapeId) || movingIds.has(c.toShapeId))
          .map((c) => ({
            connection: c,
            bezierNode: stage.findOne(`#${c.id}-bezier`) as Konva.Line | undefined,
            arrowNode: stage.findOne(`#${c.id}-arrow`) as Konva.Line | undefined,
            crowNodes: [0, 1, 2]
              .map((i) => stage.findOne(`#${c.id}-crow-${i}`) as Konva.Line | undefined)
              .filter((n): n is Konva.Line => n != null),
          }))
          .filter((r) => r.bezierNode)
      : []
  }

  function handleDragMove(e: KonvaEventObject<DragEvent>) {
    const node = e.target as Konva.Node
    let nowX = node.x()
    let nowY = node.y()

    // Alignment snap against every shape NOT moving in this same gesture, at
    // the SAME level only: a top-level shape only aligns with other top-level
    // shapes, and a container's member only aligns with its own siblings
    // inside that same container — never across container boundaries.
    const excluded = new Set(passengersRef.current.map((p) => p.id))
    excluded.add(id)
    const candidates = shapes.filter((s) => !excluded.has(s.id) && s.containerId === containerId)
    const snap = computeMoveSnap(nowX, nowY, width, height, candidates, viewport.scale)
    if (snap.x !== null) nowX = snap.x
    if (snap.y !== null) nowY = snap.y
    if (snap.x !== null || snap.y !== null) { node.x(nowX); node.y(nowY) }
    if (snap.guideX !== null) showGuideX(snap.guideX); else hideGuideX()
    if (snap.guideY !== null) showGuideY(snap.guideY); else hideGuideY()

    const dx = nowX - lastDragPos.current.x
    const dy = nowY - lastDragPos.current.y
    lastDragPos.current = { x: nowX, y: nowY }

    // Move every passenger's own Konva node directly, in this same frame —
    // no React/store round-trip, so nothing can lag behind.
    for (const { node: pNode } of passengersRef.current) {
      pNode.x(pNode.x() + dx)
      pNode.y(pNode.y() + dy)
    }

    // Redraw connections attached to anything moving this gesture, using each
    // endpoint's LIVE center (the node we just moved, above) rather than the
    // store's still-stale position — otherwise lines only jump into place
    // once the drag ends and the store commits.
    if (connectionRefsRef.current.length > 0) {
      const liveCenter = new Map<string, { x: number; y: number }>()
      liveCenter.set(id, { x: nowX, y: nowY })
      for (const { id: pid, node: pNode } of passengersRef.current) {
        liveCenter.set(pid, { x: pNode.x(), y: pNode.y() })
      }
      const liveShape = (shapeId: string): Shape | undefined => {
        const sh = shapes.find((s) => s.id === shapeId)
        if (!sh) return undefined
        const center = liveCenter.get(shapeId)
        return center ? { ...sh, x: center.x - sh.width / 2, y: center.y - sh.height / 2 } : sh
      }
      for (const { connection, bezierNode, arrowNode, crowNodes } of connectionRefsRef.current) {
        const fromLive = liveShape(connection.fromShapeId)
        const toLive = liveShape(connection.toShapeId)
        if (!fromLive || !toLive) continue
        const { start, end, cp1, cp2 } = connectionGeometry(fromLive, toLive, connection.fromAnchor, connection.toAnchor, connection.curve)
        bezierNode?.points([start.x, start.y, cp1.x, cp1.y, cp2.x, cp2.y, end.x, end.y])
        const marker = connectionEndMarker(connection)
        if (arrowNode && marker === 'arrow') {
          arrowNode.points(arrowHeadPoints(end, cp2, connection.style.width))
        } else if (marker === 'crow' && crowNodes.length > 0) {
          const segments = crowFootSegments(end, cp2, connection.style.width)
          crowNodes.forEach((n, i) => n.points(segments[i]))
        }
      }
    }

    node.getLayer()?.batchDraw()
  }

  function handleDragEnd(e: KonvaEventObject<DragEvent>) {
    hideGuides()
    const node = e.target as Konva.Node
    const newCx = node.x(), newCy = node.y()

    // findContainerAt needs every shape's CURRENT position, but the store still
    // holds pre-drag coordinates for the dragged shape and its passengers (we
    // never write to it mid-drag — see handleDragMove) — so a plain container
    // that just moved would still contain its OLD bounds as far as `shapes` is
    // concerned, and a member checked against that stale box looks like it
    // fell outside and gets orphaned. Build a live overlay with where things
    // actually ended up before running any containment check.
    const liveById = new Map<string, { x: number; y: number }>()
    liveById.set(id, { x: newCx - hw, y: newCy - hh })
    for (const { id: pid, node: pNode } of passengersRef.current) {
      const sh = shapes.find((s) => s.id === pid)
      if (!sh) continue
      liveById.set(pid, { x: pNode.x() - sh.width / 2, y: pNode.y() - sh.height / 2 })
    }
    const liveShapes = shapes.map((sh) => {
      const live = liveById.get(sh.id)
      return live ? { ...sh, x: live.x, y: live.y } : sh
    })

    const updates = [{
      id, x: newCx - hw, y: newCy - hh,
      containerId: findContainerAt(liveShapes, id, newCx, newCy),
    }]
    for (const { id: pid, node: pNode } of passengersRef.current) {
      const sh = shapes.find((s) => s.id === pid)
      if (!sh) continue
      const pcx = pNode.x(), pcy = pNode.y()
      updates.push({
        id: pid, x: pcx - sh.width / 2, y: pcy - sh.height / 2,
        containerId: findContainerAt(liveShapes, pid, pcx, pcy),
      })
    }
    moveShapesTo(updates)
    passengersRef.current = []
    connectionRefsRef.current = []
  }

  function handleMouseEnter(e: KonvaEventObject<MouseEvent>) {
    const stage = e.target.getStage()
    if (!stage) return
    const cursor = (isUrl && (readOnly || ctrl.held)) ? 'pointer'
                 : draggable                          ? 'grab'
                 : 'default'
    stage.container().style.cursor = cursor
  }

  function handleMouseLeave(e: KonvaEventObject<MouseEvent>) {
    const stage = e.target.getStage()
    if (stage) stage.container().style.cursor = 'default'
  }

  return (
    <Group
      ref={groupRef}
      id={id}
      x={cx} y={cy}
      rotation={rotation}
      draggable={draggable}
      onClick={handleClick}
      onDblClick={handleDblClick}
      onContextMenu={handleContextMenu}
      onDragStart={handleDragStart}
      onDragMove={handleDragMove}
      onDragEnd={handleDragEnd}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      {renderShape()}

      {type === 'container' && text.content && !isEditing && (
        <Text
          x={-hw + 8} y={-hh} width={width - 16} height={CONTAINER_HEADER_H(height, text.fontSize)}
          text={text.content}
          fontFamily={text.fontFamily} fontSize={text.fontSize}
          fontStyle={fontStyleOf(text.bold, text.italic)}
          fill={text.color} align="left" verticalAlign="middle"
          wrap="none" ellipsis listening={false}
        />
      )}

      {/* Tables draw their own title and rows inside renderShape() — the generic
          single-text-box path below would double up on the title. */}
      {type !== 'container' && type !== 'table' && text.content && !isEditing && (
        <Group clipFunc={buildClipFunc(type, width, height)}>
          <Group rotation={text.rotation}>
            {type === 'text' ? (
              <RichText
                x={textBox.x} y={textBox.y}
                width={textBox.width} height={textBox.height}
                runs={text.runs ?? [{ text: text.content }]}
                fontFamily={text.fontFamily}
                fontSize={text.fontSize}
                color={text.color}
                align={text.align}
                verticalAlign={text.verticalAlign}
              />
            ) : (
              <Text
                x={textBox.x} y={textBox.y}
                width={textBox.width} height={textBox.height}
                text={text.content}
                fontFamily={text.fontFamily}
                fontSize={text.fontSize}
                fontStyle={fontStyleOf(text.bold, text.italic)}
                fill={isUrl && isDefaultTextColor(text.color) ? LINK_COLOR : text.color}
                textDecoration={isUrl ? 'underline' : ''}
                align={text.align}
                verticalAlign={text.verticalAlign}
                wrap="word"
              />
            )}
          </Group>
        </Group>
      )}

      {/* Connection handles — single selection only */}
      {isSelected && !isMultiSelected && CONNECT_HANDLES.map(({ key, lx, ly }) => (
        <Circle
          key={key}
          x={lx * width} y={ly * height}
          radius={6}
          fill="rgba(20,184,166,1)"
          stroke="white"
          strokeWidth={2}
          draggable={false}
          onMouseEnter={(e) => {
            const s = e.target.getStage()
            if (s) s.container().style.cursor = 'crosshair'
          }}
          onMouseLeave={(e) => {
            const s = e.target.getStage()
            if (s) s.container().style.cursor = 'default'
          }}
          onMouseDown={(e) => {
            e.cancelBubble = true
            onConnectionStart?.(id)
          }}
        />
      ))}
    </Group>
  )
}
