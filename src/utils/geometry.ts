import type { Shape, ShapeAnchor } from '../types'
import type { Viewport } from '../store'
import { shapeVertices } from '../shapes/schema'

const DEG2RAD = Math.PI / 180

// Single source of truth for viewport zoom bounds — also enforced in the store's
// setViewport (belt-and-suspenders) so nothing can ever push scale toward zero.
// That matters beyond "you can't zoom out forever": alignment-snap thresholds
// are screen-pixels-divided-by-scale (utils/snap.ts), so a near-zero scale turns
// an 8px snap threshold into a effectively-infinite one in world units — anything
// on the board would then "snap" to anything else, however far away. A stray
// shape at extreme coordinates (any bug, anywhere, could produce one) combined
// with "Ajustar a pantalla" computing a tiny scale to fit it was enough to
// amplify a small mistake into a multi-billion-unit jump on the next drag.
export const MIN_VIEWPORT_SCALE = 0.025
export const MAX_VIEWPORT_SCALE = 20

/** Viewport that fits all shapes' bounding box into a canvasW×canvasH area, or null if empty. */
export function computeFitViewport(
  shapes: Shape[],
  canvasW: number, canvasH: number,
  pad = 80,
): Viewport | null {
  if (shapes.length === 0) return null
  const xs = shapes.flatMap((sh) => [sh.x, sh.x + sh.width])
  const ys = shapes.flatMap((sh) => [sh.y, sh.y + sh.height])
  const minX = Math.min(...xs), maxX = Math.max(...xs)
  const minY = Math.min(...ys), maxY = Math.max(...ys)
  const scale = Math.max(MIN_VIEWPORT_SCALE, Math.min(
    (canvasW - pad * 2) / Math.max(maxX - minX, 1),
    (canvasH - pad * 2) / Math.max(maxY - minY, 1),
    MAX_VIEWPORT_SCALE, 2
  ))
  const cx = (minX + maxX) / 2
  const cy = (minY + maxY) / 2
  return { scale, x: canvasW / 2 - cx * scale, y: canvasH / 2 - cy * scale }
}

/** Unrotated bounding box of a shape set, or null if empty — same convention as computeFitViewport. */
export function shapesBoundingBox(shapes: Shape[]): { minX: number; minY: number; maxX: number; maxY: number } | null {
  if (shapes.length === 0) return null
  const xs = shapes.flatMap((sh) => [sh.x, sh.x + sh.width])
  const ys = shapes.flatMap((sh) => [sh.y, sh.y + sh.height])
  return {
    minX: Math.min(...xs), maxX: Math.max(...xs),
    minY: Math.min(...ys), maxY: Math.max(...ys),
  }
}

/** World-space rect currently visible in a canvasW×canvasH viewport. */
function viewportWorldRect(viewport: Viewport, canvasW: number, canvasH: number) {
  return {
    minX: -viewport.x / viewport.scale,
    minY: -viewport.y / viewport.scale,
    maxX: (canvasW - viewport.x) / viewport.scale,
    maxY: (canvasH - viewport.y) / viewport.scale,
  }
}

// The canvas plane itself has no size limit (shapes can live at any x/y — see
// docs/manual-ia.md) — what's actually finite is the WINDOW you're looking
// through. Pasting/duplicating repeatedly (both offset a growing amount from
// the original) is the one path that can walk new shapes off the edge of that
// window without the user ever panning — so newly added content silently
// lands somewhere they're not looking. This nudges the viewport to include it.
/**
 * Smallest zoom-out/pan adjustment that brings `newShapes` into view without
 * shrinking what's already visible — null if they're already fully in view
 * (the common case; most pastes/duplicates land well inside the window).
 * Never zooms IN past the current scale, only out.
 */
export function viewportToInclude(
  viewport: Viewport,
  canvasW: number, canvasH: number,
  newShapes: Shape[],
  pad = 80,
): Viewport | null {
  const box = shapesBoundingBox(newShapes)
  if (!box) return null
  const cur = viewportWorldRect(viewport, canvasW, canvasH)
  if (box.minX >= cur.minX && box.maxX <= cur.maxX && box.minY >= cur.minY && box.maxY <= cur.maxY) {
    return null // already fully on-screen
  }
  const minX = Math.min(cur.minX, box.minX), maxX = Math.max(cur.maxX, box.maxX)
  const minY = Math.min(cur.minY, box.minY), maxY = Math.max(cur.maxY, box.maxY)
  const scale = Math.max(MIN_VIEWPORT_SCALE, Math.min(
    (canvasW - pad * 2) / Math.max(maxX - minX, 1),
    (canvasH - pad * 2) / Math.max(maxY - minY, 1),
    viewport.scale, // never zoom in to "include" something — only out or unchanged
  ))
  const cx = (minX + maxX) / 2
  const cy = (minY + maxY) / 2
  return { scale, x: canvasW / 2 - cx * scale, y: canvasH / 2 - cy * scale }
}

/** Intersection of the center→target ray with a convex polygon (local space, center=0,0). */
function polygonBorderPoint(
  cx: number, cy: number,
  pts: number[],
  rotDeg: number,
  targetX: number, targetY: number,
): { x: number; y: number } {
  const θ   = rotDeg * DEG2RAD
  const cos = Math.cos(θ)
  const sin = Math.sin(θ)

  // Transform target into shape-local space (rotate by -θ)
  const ddx = targetX - cx, ddy = targetY - cy
  const lx  =  cos * ddx + sin * ddy
  const ly  = -sin * ddx + cos * ddy

  if (Math.hypot(lx, ly) < 1e-6) return { x: cx, y: cy }

  const n = pts.length / 2
  let bestT = Infinity
  let bestX = 0, bestY = 0

  for (let i = 0; i < n; i++) {
    const ax = pts[i * 2],              ay = pts[i * 2 + 1]
    const bx = pts[((i + 1) % n) * 2], by = pts[((i + 1) % n) * 2 + 1]
    const ex = bx - ax, ey = by - ay

    // Ray: (t·lx, t·ly).  Edge: (ax + s·ex, ay + s·ey).
    // Solve for t and s via Cramer's rule.
    const D = ex * ly - ey * lx
    if (Math.abs(D) < 1e-10) continue   // ray parallel to edge

    const t = (ex * ay - ey * ax) / D
    const s = (lx * ay - ly * ax) / D

    if (t < -1e-6 || s < -1e-6 || s > 1 + 1e-6) continue
    if (t < bestT) {
      bestT = t
      bestX = ax + s * ex
      bestY = ay + s * ey
    }
  }

  if (bestT === Infinity) return { x: cx, y: cy }

  // Rotate best local intersection back to canvas space
  return {
    x: cx + cos * bestX - sin * bestY,
    y: cy + sin * bestX + cos * bestY,
  }
}

/** Border point for any shape type, dispatching to polygon or rect logic as needed. */
export function shapeBorderPoint(
  shape: Shape,
  targetX: number, targetY: number,
): { x: number; y: number } {
  const cx  = shape.x + shape.width  / 2
  const cy  = shape.y + shape.height / 2
  if (shape.type === 'circle') {
    return ellipseBorderPoint(cx, cy, shape.width / 2, shape.height / 2, shape.rotation, targetX, targetY)
  }
  const pts = shapeVertices(shape.type, shape.width, shape.height)
  if (pts) return polygonBorderPoint(cx, cy, pts, shape.rotation, targetX, targetY)
  return rectBorderPoint(cx, cy, shape.width, shape.height, shape.rotation, targetX, targetY)
}

/** Intersection of the center→target segment with the border of a (possibly rotated) ellipse. */
export function ellipseBorderPoint(
  cx: number, cy: number,
  rx: number, ry: number,
  rotDeg: number,
  targetX: number, targetY: number,
): { x: number; y: number } {
  const θ = rotDeg * DEG2RAD
  const cos = Math.cos(θ)
  const sin = Math.sin(θ)

  // Translate + rotate target into ellipse-local (unrotated) space
  const dx = targetX - cx
  const dy = targetY - cy
  const lx = cos * dx + sin * dy   // rotate by -θ
  const ly = -sin * dx + cos * dy

  if (lx === 0 && ly === 0) return { x: cx + rx, y: cy }

  // Parametric angle that places the border point closest to target direction
  const angle = Math.atan2(ly / ry, lx / rx)
  const blx = rx * Math.cos(angle)
  const bly = ry * Math.sin(angle)

  // Rotate back to canvas space
  return {
    x: cx + cos * blx - sin * bly,
    y: cy + sin * blx + cos * bly,
  }
}

/** Intersection of the center→target segment with the border of a rotated rectangle. */
export function rectBorderPoint(
  cx: number, cy: number,
  w: number, h: number,
  rotDeg: number,
  targetX: number, targetY: number,
): { x: number; y: number } {
  const θ = rotDeg * DEG2RAD
  const cos = Math.cos(θ)
  const sin = Math.sin(θ)

  // Target in rect-local space
  const dx = targetX - cx
  const dy = targetY - cy
  const lx = cos * dx + sin * dy
  const ly = -sin * dx + cos * dy

  if (lx === 0 && ly === 0) return { x: cx + w / 2, y: cy }

  const hw = w / 2
  const hh = h / 2
  let t = Infinity
  if (lx !== 0) t = Math.min(t, Math.abs(hw / lx))
  if (ly !== 0) t = Math.min(t, Math.abs(hh / ly))

  const blx = lx * t
  const bly = ly * t

  return {
    x: cx + cos * blx - sin * bly,
    y: cy + sin * blx + cos * bly,
  }
}

/** Canvas position for a normalized anchor (px, py ∈ {-1,0,1}) on a (possibly rotated) shape.
 *  Ray-casts from the center toward the bounding-box grid direction and lands on the shape's
 *  *real* drawn contour (via shapeBorderPoint) — for rectangle/rounded-rect this is numerically
 *  identical to the old bbox-fraction formula, but for triangle/hexagon/diamond/parallelogram it
 *  now sits on the actual polygon edge instead of the bounding box, which doesn't match those
 *  shapes' silhouette. */
export function anchorCanvasPos(
  shape: Shape,
  anchor: ShapeAnchor,
): { x: number; y: number } {
  const cx = shape.x + shape.width  / 2
  const cy = shape.y + shape.height / 2
  if (anchor.px === 0 && anchor.py === 0) return { x: cx, y: cy }

  const lx  = anchor.px * shape.width  / 2
  const ly  = anchor.py * shape.height / 2
  const rad = shape.rotation * Math.PI / 180
  const targetX = cx + lx * Math.cos(rad) - ly * Math.sin(rad)
  const targetY = cy + lx * Math.sin(rad) + ly * Math.cos(rad)
  return shapeBorderPoint(shape, targetX, targetY)
}

/** The 9 fixed anchor positions (corners, edge midpoints, center) available on a shape. */
export const ANCHOR_POINTS: ShapeAnchor[] = [
  { px: -1, py: -1 }, { px: 0, py: -1 }, { px: 1, py: -1 },
  { px: -1, py:  0 }, { px: 0, py:  0 }, { px: 1, py:  0 },
  { px: -1, py:  1 }, { px: 0, py:  1 }, { px: 1, py:  1 },
]

/** Nearest of the 9 fixed anchors to a canvas-space target point. */
export function nearestAnchor(
  shape: Shape,
  targetX: number, targetY: number,
): ShapeAnchor {
  let best = ANCHOR_POINTS[0]
  let bestD = Infinity
  for (const a of ANCHOR_POINTS) {
    const p = anchorCanvasPos(shape, a)
    const d = Math.hypot(p.x - targetX, p.y - targetY)
    if (d < bestD) { bestD = d; best = a }
  }
  return best
}

/** Border-to-border anchor points between two shapes.
 *  Uses stored anchors when present; falls back to nearest-border auto-detection. */
export function anchorPoints(
  from: Shape,
  to: Shape,
  fromAnchor?: ShapeAnchor,
  toAnchor?: ShapeAnchor,
): { start: { x: number; y: number }; end: { x: number; y: number } } {
  const fcx = from.x + from.width  / 2
  const fcy = from.y + from.height / 2
  const tcx = to.x   + to.width    / 2
  const tcy = to.y   + to.height   / 2

  const start = fromAnchor
    ? anchorCanvasPos(from, fromAnchor)
    : shapeBorderPoint(from, tcx, tcy)

  const end = toAnchor
    ? anchorCanvasPos(to, toAnchor)
    : shapeBorderPoint(to, fcx, fcy)

  return { start, end }
}

export interface ConnectionGeometry {
  start: { x: number; y: number }
  end: { x: number; y: number }
  cp: { x: number; y: number }
  cp1: { x: number; y: number }
  cp2: { x: number; y: number }
}

/** Full bezier geometry for a connection — border/anchor points plus the two
 *  control points derived from the optional curve offset. Single source of
 *  truth for both the normal React render (ConnectionArrow) and the imperative
 *  per-frame update while dragging shapes (ShapeNode), so a dragged shape's
 *  connections visibly follow it instead of jumping only once the drag ends. */
export function connectionGeometry(
  from: Shape, to: Shape,
  fromAnchor: ShapeAnchor | undefined, toAnchor: ShapeAnchor | undefined,
  curve: { dx: number; dy: number } | undefined,
): ConnectionGeometry {
  const { start, end } = anchorPoints(from, to, fromAnchor, toAnchor)
  const midX = (start.x + end.x) / 2
  const midY = (start.y + end.y) / 2
  const cp   = { x: midX + (curve?.dx ?? 0), y: midY + (curve?.dy ?? 0) }
  const cp1  = { x: start.x + (2 / 3) * (cp.x - start.x), y: start.y + (2 / 3) * (cp.y - start.y) }
  const cp2  = { x: end.x   + (2 / 3) * (cp.x - end.x),   y: end.y   + (2 / 3) * (cp.y - end.y)   }
  return { start, end, cp, cp1, cp2 }
}

type Pt = { x: number; y: number }

/** Point on the cubic bezier a connection draws, at parameter `t` in [0,1]
 *  (0 = start anchor, 1 = end anchor). Used to place a connection's label. */
export function bezierPointAt(g: ConnectionGeometry, t: number): Pt {
  const u = 1 - t
  const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t
  return {
    x: a * g.start.x + b * g.cp1.x + c * g.cp2.x + d * g.end.x,
    y: a * g.start.y + b * g.cp1.y + c * g.cp2.y + d * g.end.y,
  }
}

/** The `t` in [0,1] whose point on the curve is closest to (x, y). Used to turn
 *  a label drag into a position along the line: coarse sampling to pick a
 *  neighbourhood, then a few bisection-style refinements inside it — the curve
 *  is a single short bezier, so this converges well below one pixel without
 *  needing to solve the quintic properly. */
export function nearestTOnBezier(g: ConnectionGeometry, x: number, y: number): number {
  const dist2 = (t: number) => {
    const p = bezierPointAt(g, t)
    return (p.x - x) ** 2 + (p.y - y) ** 2
  }
  const STEPS = 40
  let bestT = 0, bestD = Infinity
  for (let i = 0; i <= STEPS; i++) {
    const t = i / STEPS
    const d = dist2(t)
    if (d < bestD) { bestD = d; bestT = t }
  }
  let span = 1 / STEPS
  for (let i = 0; i < 12; i++) {
    span /= 2
    const lo = Math.max(0, bestT - span), hi = Math.min(1, bestT + span)
    const dLo = dist2(lo), dHi = dist2(hi)
    if (dLo < bestD && dLo <= dHi) { bestD = dLo; bestT = lo }
    else if (dHi < bestD)          { bestD = dHi; bestT = hi }
  }
  return bestT
}

/** Arrowhead triangle points for a line ending at `tip`, coming from direction `from`. */
export function arrowHeadPoints(
  tip: { x: number; y: number },
  from: { x: number; y: number },
  strokeWidth: number,
): number[] {
  const pLen   = strokeWidth * 4 + 5
  const pWidth = strokeWidth * 3 + 4
  const angle = Math.atan2(tip.y - from.y, tip.x - from.x)
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  return [
    tip.x, tip.y,
    tip.x - pLen * cos + (pWidth / 2) * sin,
    tip.y - pLen * sin - (pWidth / 2) * cos,
    tip.x - pLen * cos - (pWidth / 2) * sin,
    tip.y - pLen * sin + (pWidth / 2) * cos,
  ]
}

/** Crow's-foot ("patitas") marker for a line ending at `tip`, coming from
 *  direction `from` — the many-side of a relational cardinality. Returned as
 *  three separate open segments (flat point pairs), NOT a closed polygon like
 *  arrowHeadPoints: the foot is drawn as strokes, never filled. The outer two
 *  splay to the same half-width the arrowhead uses at the same stroke width, so
 *  the two markers read as the same visual size. */
export function crowFootSegments(
  tip: { x: number; y: number },
  from: { x: number; y: number },
  strokeWidth: number,
): number[][] {
  const pLen   = strokeWidth * 4 + 5
  const pWidth = strokeWidth * 3 + 4
  const angle = Math.atan2(tip.y - from.y, tip.x - from.x)
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  // Base of the foot: back along the line from the tip; the three toes all
  // start there and fan out to the tip's own edge.
  const baseX = tip.x - pLen * cos
  const baseY = tip.y - pLen * sin
  const offX = (pWidth / 2) * sin
  const offY = (pWidth / 2) * cos
  return [
    [baseX, baseY, tip.x, tip.y],                    // center toe
    [baseX, baseY, tip.x + offX, tip.y - offY],      // one side
    [baseX, baseY, tip.x - offX, tip.y + offY],      // the other
  ]
}

/** BFS cycle check: returns true if adding fromId→toId would create a cycle. */
export function wouldCreateCycle(
  fromId: string,
  toId: string,
  connections: { fromShapeId: string; toShapeId: string }[],
): boolean {
  const adj = new Map<string, string[]>()
  for (const c of connections) {
    if (!adj.has(c.fromShapeId)) adj.set(c.fromShapeId, [])
    adj.get(c.fromShapeId)!.push(c.toShapeId)
  }
  const visited = new Set<string>()
  const queue = [toId]
  while (queue.length) {
    const cur = queue.shift()!
    if (cur === fromId) return true
    if (visited.has(cur)) continue
    visited.add(cur)
    for (const next of adj.get(cur) ?? []) queue.push(next)
  }
  return false
}
