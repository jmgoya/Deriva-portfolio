import type Konva from 'konva'

// Imperative guide-line registry — same mutable-singleton idea as dragState.ts/
// ctrlState.ts. Canvas.tsx mounts the actual <Line> nodes once (as plain Konva
// nodes, not React state), and this object holds refs to them so ShapeNode's
// drag handler and SelectionTransformer's resize handler can show/move/hide
// them directly via Konva's imperative API — updating React state on every
// mousemove frame would re-render the whole tree for no reason.
export const snapGuides: { x: Konva.Line | null; y: Konva.Line | null } = { x: null, y: null }

const REACH = 20000 // world units either side of the snap point — plenty for any real board

export function showGuideX(worldX: number) {
  const line = snapGuides.x
  if (!line) return
  line.points([worldX, -REACH, worldX, REACH])
  line.visible(true)
  line.getLayer()?.batchDraw()
}

export function showGuideY(worldY: number) {
  const line = snapGuides.y
  if (!line) return
  line.points([-REACH, worldY, REACH, worldY])
  line.visible(true)
  line.getLayer()?.batchDraw()
}

export function hideGuideX() {
  if (snapGuides.x?.visible()) { snapGuides.x.visible(false); snapGuides.x.getLayer()?.batchDraw() }
}
export function hideGuideY() {
  if (snapGuides.y?.visible()) { snapGuides.y.visible(false); snapGuides.y.getLayer()?.batchDraw() }
}
export function hideGuides() {
  hideGuideX()
  hideGuideY()
}
