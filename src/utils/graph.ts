import type { Connection, Shape } from '../types'

export function getAllDescendantIds(shapeId: string, connections: Connection[]): string[] {
  const result: string[] = []
  const queue = [shapeId]
  const visited = new Set<string>([shapeId]) // seed = root so cycles don't re-add it
  while (queue.length > 0) {
    const current = queue.shift()!
    for (const c of connections) {
      if (c.arrowHead && c.fromShapeId === current && !visited.has(c.toShapeId)) {
        visited.add(c.toShapeId)
        result.push(c.toShapeId)
        queue.push(c.toShapeId)
      }
    }
  }
  return result
}

// Container membership tree (Shape.containerId), independent from the arrow
// hierarchy above. Recursive: a container's members can themselves be
// containers with their own members (nesting), so moving the outermost one
// must carry everything transitively underneath it.
export function getAllContainerMembers(containerId: string, shapes: Shape[]): string[] {
  const result: string[] = []
  const queue = [containerId]
  const visited = new Set<string>([containerId])
  while (queue.length > 0) {
    const current = queue.shift()!
    for (const sh of shapes) {
      if (sh.containerId === current && !visited.has(sh.id)) {
        visited.add(sh.id)
        result.push(sh.id)
        queue.push(sh.id)
      }
    }
  }
  return result
}

/** Render/paint order that keeps every container behind its own members, no
 *  matter which was created first in `shapes` (z-order otherwise just follows
 *  array position, so a container dropped around pre-existing shapes — or a
 *  member added before its container existed — would sit on top of them and
 *  steal their clicks). Root containers paint first (bottommost), containers
 *  nested inside them paint next by depth, and every non-container shape
 *  (members or not) always paints last — always visible, always clickable.
 *  Purely a render-order view; doesn't touch the store's actual array order,
 *  so bringToFront/sendToBack and sort_order persistence are unaffected. */
export function containerRenderOrder(shapes: Shape[]): Shape[] {
  const depthCache = new Map<string, number>()
  function depthOf(sh: Shape): number {
    if (sh.type !== 'container') return Infinity
    const cached = depthCache.get(sh.id)
    if (cached !== undefined) return cached
    depthCache.set(sh.id, 0) // provisional — guards against a malformed cycle recursing forever
    const parent = sh.containerId ? shapes.find((s) => s.id === sh.containerId) : undefined
    const d = parent && parent.type === 'container' ? depthOf(parent) + 1 : 0
    depthCache.set(sh.id, d)
    return d
  }
  return shapes
    .map((sh, i) => ({ sh, i, d: depthOf(sh) }))
    .sort((a, b) => a.d - b.d || a.i - b.i)
    .map((e) => e.sh)
}

/** Ancestor chain from the outermost container down to `id` itself, e.g.
 *  [rootContainer, innerContainer, clickedShape]. A shape with no container
 *  just returns [id]. */
export function containerAncestorChain(id: string, shapes: Shape[]): string[] {
  const chain: string[] = [id]
  const seen = new Set([id]) // cycle guard
  let current = shapes.find((s) => s.id === id)
  while (current?.containerId && !seen.has(current.containerId)) {
    chain.unshift(current.containerId)
    seen.add(current.containerId)
    current = shapes.find((s) => s.id === current!.containerId)
  }
  return chain
}

/** Click-to-select for nested containers: the first click on anything selects
 *  its outermost group, not the specific thing under the cursor. If that group
 *  (or any ancestor along the way) is already the sole selection, the next
 *  click drills one level deeper toward the clicked shape. Clicking something
 *  unrelated to the current selection always restarts from the outermost. */
export function resolveClickTarget(clickedId: string, shapes: Shape[], selectedShapeIds: string[]): string {
  const chain = containerAncestorChain(clickedId, shapes)
  if (selectedShapeIds.length === 1) {
    const idx = chain.indexOf(selectedShapeIds[0])
    if (idx !== -1 && idx < chain.length - 1) return chain[idx + 1]
    if (idx === chain.length - 1) return clickedId
  }
  return chain[0]
}

/** The smallest container whose bounds contain (x,y), excluding `excludeId` and
 *  anything already nested under it (prevents a container from becoming its own
 *  descendant). Ignores rotation — containers aren't expected to be rotated. */
export function findContainerAt(
  shapes: Shape[], excludeId: string, x: number, y: number,
): string | undefined {
  const forbidden = new Set([excludeId, ...getAllContainerMembers(excludeId, shapes)])
  let best: Shape | null = null
  for (const sh of shapes) {
    if (sh.type !== 'container' || forbidden.has(sh.id)) continue
    if (x < sh.x || x > sh.x + sh.width || y < sh.y || y > sh.y + sh.height) continue
    if (!best || sh.width * sh.height < best.width * best.height) best = sh
  }
  return best?.id
}
