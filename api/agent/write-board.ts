import type { VercelRequest, VercelResponse } from '@vercel/node'
import { randomUUID } from 'node:crypto'
import { getUserFromAgentToken } from '../_lib/agentAuth.js'
import { getSupabaseAdmin } from '../_lib/supabaseAdmin.js'
import { parseImport, shapeToDb, connToDb } from '../../src/utils/canvasDoc.js'
import type { CanvasDoc } from '../../src/utils/canvasDoc.js'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' })

  try {
    const user = await getUserFromAgentToken(req.headers.authorization)
    if (!user) return res.status(401).json({ error: 'unauthorized' })

    const { boardId, boardName, doc: rawDoc } = req.body as {
      boardId?: string
      boardName?: string
      doc?: unknown
    }
    const doc = parseImport(rawDoc) as CanvasDoc | null
    if (!doc) return res.status(400).json({ error: 'invalid_doc' })

    const admin = getSupabaseAdmin()
    let targetBoardId = boardId

    if (targetBoardId) {
      const { data: board, error: boardErr } = await admin
        .from('boards')
        .select('id, owner_id')
        .eq('id', targetBoardId)
        .maybeSingle()
      if (boardErr) throw boardErr
      // service role bypassea RLS: mismo chequeo de dueño que en read-board.
      if (!board || board.owner_id !== user.id) return res.status(404).json({ error: 'not_found' })
    } else {
      const { data: newBoard, error: createErr } = await admin
        .from('boards')
        .insert({ name: boardName || 'Sin título', owner_id: user.id })
        .select('id')
        .single()
      if (createErr) throw createErr
      targetBoardId = newBoard.id as string
    }

    // IDs propios solo si faltan — no se pisan los que ya vienen, porque las
    // connections referencian shapes por ese mismo id (si el agente quiere
    // conectar formas, tiene que mandar el mismo id en shape.id y en
    // connection.fromShapeId/toShapeId).
    const shapes = doc.shapes.map((s) => ({ ...s, id: s.id || randomUUID() }))
    const connections = doc.connections.map((c) => ({ ...c, id: c.id || randomUUID() }))

    // Snapshot completo: upsert de lo que viene + borrado de lo que ya no
    // está — mismo patrón exacto que syncToSupabase en useSupabasePersistence.ts.
    if (shapes.length > 0) {
      const { error } = await admin.from('shapes').upsert(shapes.map((s, i) => shapeToDb(s, targetBoardId!, i)))
      if (error) throw error
      await admin
        .from('shapes')
        .delete()
        .eq('board_id', targetBoardId)
        .not('id', 'in', `(${shapes.map((s) => s.id).join(',')})`)
    } else {
      await admin.from('shapes').delete().eq('board_id', targetBoardId)
    }

    if (connections.length > 0) {
      const { error } = await admin.from('connections').upsert(connections.map((c) => connToDb(c, targetBoardId!)))
      if (error) throw error
      await admin
        .from('connections')
        .delete()
        .eq('board_id', targetBoardId)
        .not('id', 'in', `(${connections.map((c) => c.id).join(',')})`)
    } else {
      await admin.from('connections').delete().eq('board_id', targetBoardId)
    }

    res.status(200).json({
      boardId: targetBoardId,
      boardName: boardName || undefined,
      shapeCount: shapes.length,
      connectionCount: connections.length,
    })
  } catch (err) {
    console.error('[agent/write-board] failed:', err)
    res.status(500).json({ error: 'write_board_failed', detail: String(err) })
  }
}
