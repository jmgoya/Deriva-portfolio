import type { VercelRequest, VercelResponse } from '@vercel/node'
import { getUserFromAgentToken } from '../_lib/agentAuth.js'
import { getSupabaseAdmin } from '../_lib/supabaseAdmin.js'
import { DERIVA_VERSION, buildShapeSchema, shapeFromDb, connFromDb, type CanvasDoc } from '../../src/utils/canvasDoc.js'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'method_not_allowed' })

  try {
    const user = await getUserFromAgentToken(req.headers.authorization)
    if (!user) return res.status(401).json({ error: 'unauthorized' })

    const boardId = req.query.boardId
    if (typeof boardId !== 'string' || !boardId) return res.status(400).json({ error: 'invalid_query' })

    const admin = getSupabaseAdmin()

    const { data: board, error: boardErr } = await admin
      .from('boards')
      .select('id, name, owner_id')
      .eq('id', boardId)
      .maybeSingle()
    if (boardErr) throw boardErr
    // service role bypassea RLS: el chequeo de dueño se hace acá a mano,
    // mismo criterio que la policy owner_select_boards (004_auth.sql).
    if (!board || board.owner_id !== user.id) return res.status(404).json({ error: 'not_found' })

    const { data: shapesData, error: shapesErr } = await admin
      .from('shapes')
      .select('*')
      .eq('board_id', boardId)
      .order('sort_order', { ascending: true })
    if (shapesErr) throw shapesErr

    const { data: connsData, error: connsErr } = await admin
      .from('connections')
      .select('*')
      .eq('board_id', boardId)
    if (connsErr) throw connsErr

    const shapes = (shapesData ?? []).map(shapeFromDb)
    const connections = (connsData ?? []).map(connFromDb)

    const doc: CanvasDoc = {
      version: DERIVA_VERSION,
      exportedAt: new Date().toISOString(),
      theme: 'dark',
      viewport: { x: 0, y: 0, scale: 1 },
      shapeSchema: buildShapeSchema(shapes),
      shapes,
      connections,
    }

    res.status(200).json({ boardId: board.id, boardName: board.name, doc })
  } catch (err) {
    console.error('[agent/read-board] failed:', err)
    res.status(500).json({ error: 'read_board_failed', detail: String(err) })
  }
}
