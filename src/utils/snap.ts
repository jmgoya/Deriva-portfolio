import type { Shape } from '../types'

// Alignment snapping (move + resize) — same idea as the existing rotation snap
// (SelectionTransformer.tsx: snap to 0/45/90°) but for position/size against
// neighboring shapes' edges and centers, so aligning things by eye isn't
// necessary. Deliberately ignores rotation (snaps axis-aligned bounding boxes)
// — matches what most editors do by default and keeps this tractable.

export const SNAP_PX = 8 // screen pixels; caller converts to world units via viewport.scale
// Hard ceiling on the world-unit threshold, independent of viewport.scale — scale
// is clamped elsewhere (utils/geometry.ts MIN_VIEWPORT_SCALE) so this shouldn't
// ever bind, but a threshold this cheap to bound is worth bounding twice: a
// runaway scale (however it happened) turning an 8px snap into an effectively
// unlimited one is exactly how one bad shape position once turned into a
// multi-billion-unit jump on the next drag.
export const MAX_SNAP_THRESHOLD = 500

interface Edges { left: number; center: number; right: number }
function edgesOf(pos: number, size: number): Edges {
  return { left: pos, center: pos + size / 2, right: pos + size }
}

export interface AxisSnap {
  delta: number   // add to the dragged shape's center to align
  guide: number   // world-space coordinate of the matched edge, for the guide line
}

function bestAxisSnap(myEdges: Edges, others: Edges[], threshold: number): AxisSnap | null {
  let best: AxisSnap | null = null
  let bestDist = Infinity
  for (const o of others) {
    for (const mine of [myEdges.left, myEdges.center, myEdges.right]) {
      for (const theirs of [o.left, o.center, o.right]) {
        const dist = Math.abs(mine - theirs)
        if (dist <= threshold && dist < bestDist) {
          bestDist = dist
          best = { delta: theirs - mine, guide: theirs }
        }
      }
    }
  }
  return best
}

export interface MoveSnapResult {
  x: number | null; y: number | null
  guideX: number | null; guideY: number | null
}

/** Snap a shape being dragged (given its proposed center) to nearby shapes' edges/centers. */
export function computeMoveSnap(
  centerX: number, centerY: number, width: number, height: number,
  others: Shape[], scale: number,
): MoveSnapResult {
  const threshold = Math.min(SNAP_PX / scale, MAX_SNAP_THRESHOLD)
  const myX = edgesOf(centerX - width / 2, width)
  const myY = edgesOf(centerY - height / 2, height)
  const otherX = others.map((o) => edgesOf(o.x, o.width))
  const otherY = others.map((o) => edgesOf(o.y, o.height))

  const snapX = bestAxisSnap(myX, otherX, threshold)
  const snapY = bestAxisSnap(myY, otherY, threshold)

  return {
    x: snapX ? centerX + snapX.delta : null,
    y: snapY ? centerY + snapY.delta : null,
    guideX: snapX ? snapX.guide : null,
    guideY: snapY ? snapY.guide : null,
  }
}

/** Nearest candidate to `value` within `threshold`, or null. Used for resize edge-snapping,
 *  where only one edge moves at a time (the anchor being dragged). */
export function nearestEdgeSnap(value: number, candidates: number[], threshold: number): number | null {
  let best: number | null = null
  let bestDist = Infinity
  for (const c of candidates) {
    const dist = Math.abs(value - c)
    if (dist <= threshold && dist < bestDist) { bestDist = dist; best = c }
  }
  return best
}

/** Flat list of left/center/right edge coordinates for a set of shapes, one axis at a time. */
export function axisEdges(shapes: Shape[], axis: 'x' | 'y'): number[] {
  return shapes.flatMap((s) =>
    axis === 'x' ? [s.x, s.x + s.width / 2, s.x + s.width] : [s.y, s.y + s.height / 2, s.y + s.height]
  )
}
