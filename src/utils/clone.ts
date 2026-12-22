import { supabase } from '../lib/supabase'
import type { Shape, Connection } from '../types'

/**
 * Clones shapes (+ connections whose both ends are in the cloned set) with
 * fresh ids, offset by (dx, dy). Image shapes get their own copy of the
 * underlying Storage file — sharing image_path between two shapes would mean
 * deleting one later (which removes its file) breaks the other's image.
 */
export async function cloneShapes(
  shapesToClone: Shape[],
  connectionsToClone: Connection[],
  dx: number, dy: number,
  boardId: string | null,
): Promise<{ shapes: Shape[]; connections: Connection[] }> {
  const idMap = new Map<string, string>()

  const shapes = await Promise.all(shapesToClone.map(async (s) => {
    const newId = crypto.randomUUID()
    idMap.set(s.id, newId)

    let image_path = s.image_path
    if (s.type === 'image' && s.image_path && boardId) {
      const filename = s.image_path.split('/').pop() ?? 'copy'
      const newPath = `${boardId}/${crypto.randomUUID()}-${filename}`
      // Note: the copy response's `data.path` is bucket-prefixed (unlike upload()'s),
      // so use the `newPath` we requested rather than trusting the response value.
      const { error } = await supabase.storage.from('board-images').copy(s.image_path, newPath)
      if (!error) image_path = newPath
    }

    return { ...s, id: newId, x: s.x + dx, y: s.y + dy, image_path }
  }))

  const connections = connectionsToClone
    .filter((c) => idMap.has(c.fromShapeId) && idMap.has(c.toShapeId))
    .map((c) => ({
      ...c,
      id: crypto.randomUUID(),
      fromShapeId: idMap.get(c.fromShapeId)!,
      toShapeId: idMap.get(c.toShapeId)!,
    }))

  return { shapes, connections }
}
