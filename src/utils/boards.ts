import { supabase } from '../lib/supabase'
import { removeStorageImages } from './storage'
import { shapeToDb, connToDb, type CanvasDoc } from './persistence'

// Storage files must be removed BEFORE the board row itself — the storage RLS
// policies check ownership by joining back to this board row, so once the board
// is gone that check can never pass again and the files would be orphaned
// forever.
export async function deleteBoardCascade(boardId: string): Promise<{ error: string | null }> {
  const { data: imgRows } = await supabase
    .from('shapes')
    .select('image_path')
    .eq('board_id', boardId)
    .eq('type', 'image')
    .not('image_path', 'is', null)

  if (imgRows && imgRows.length > 0) {
    await removeStorageImages(imgRows.map((r) => r.image_path as string))
  }

  const { error } = await supabase.from('boards').delete().eq('id', boardId)
  return { error: error?.message ?? null }
}

// Crea un board NUEVO a partir de un CanvasDoc ya parseado (nunca sobrescribe
// uno existente) e inserta sus shapes/connections. Comparte camino entre
// "Importar (.json)" y "Importar desde Miro" — ambos terminan con el mismo
// documento en memoria, solo cambia de dónde salió.
export async function persistImportedDoc(
  doc: CanvasDoc, name: string, ownerId: string,
): Promise<{ boardId: string | null; error: string | null }> {
  const { data: board, error: boardErr } = await supabase
    .from('boards')
    .insert({ name, owner_id: ownerId })
    .select('id')
    .single()
  if (boardErr || !board) return { boardId: null, error: boardErr?.message ?? 'error desconocido' }

  if (doc.shapes.length > 0) {
    const { error: err } = await supabase.from('shapes').insert(doc.shapes.map((s, i) => shapeToDb(s, board.id, i)))
    if (err) return { boardId: null, error: `figuras: ${err.message}` }
  }
  if (doc.connections.length > 0) {
    const { error: err } = await supabase.from('connections').insert(doc.connections.map((c) => connToDb(c, board.id)))
    if (err) return { boardId: null, error: `conexiones: ${err.message}` }
  }

  return { boardId: board.id, error: null }
}
