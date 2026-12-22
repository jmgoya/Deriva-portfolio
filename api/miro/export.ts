import type { VercelRequest, VercelResponse } from '@vercel/node'
import { getUserFromAuthHeader } from '../_lib/supabaseAdmin.js'
import { getValidMiroToken, getMiroTeamId } from '../_lib/miroAuth.js'
import { buildFrameBody, buildShapeBody, buildTextBody, buildStickyBody, buildConnectorBody } from '../_lib/miroConvert.js'
import type { Shape, Connection } from '../../src/types/index.js'

async function miroPost(token: string, path: string, body: unknown): Promise<{ id: string; [k: string]: unknown }> {
  const r = await fetch(`https://api.miro.com/v2${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!r.ok) throw new Error(`Miro API ${path} failed: ${r.status} ${await r.text()}`)
  return (await r.json()) as { id: string; [k: string]: unknown }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' })

  try {
    const user = await getUserFromAuthHeader(req.headers.authorization)
    if (!user) return res.status(401).json({ error: 'unauthorized' })

    const token = await getValidMiroToken(user.id)
    if (!token) return res.status(409).json({ error: 'not_connected' })

    const { name, shapes, connections } = req.body as { name?: string; shapes: Shape[]; connections: Connection[] }
    if (!Array.isArray(shapes) || !Array.isArray(connections)) {
      return res.status(400).json({ error: 'invalid_body' })
    }

    const teamId = await getMiroTeamId(user.id)
    const board = await miroPost(token, '/boards', {
      name: (name || 'Lienzo de Deriva').slice(0, 60),
      ...(teamId ? { policy: { teamId } } : {}),
    })
    const boardId = board.id

    const idMap = new Map<string, string>() // Deriva shape id -> Miro item id
    const containers = shapes.filter((s) => s.type === 'container')
    const members = shapes.filter((s) => s.type !== 'container')

    for (const c of containers) {
      const created = await miroPost(token, `/boards/${boardId}/frames`, buildFrameBody(c))
      idMap.set(c.id, created.id)
    }

    for (const s of members) {
      const parentMiroId = s.containerId ? (idMap.get(s.containerId) ?? null) : null
      let created: { id: string }
      if (s.type === 'text') created = await miroPost(token, `/boards/${boardId}/texts`, buildTextBody(s, parentMiroId))
      else if (s.type === 'note') created = await miroPost(token, `/boards/${boardId}/sticky_notes`, buildStickyBody(s, parentMiroId))
      else created = await miroPost(token, `/boards/${boardId}/shapes`, buildShapeBody(s, parentMiroId))
      idMap.set(s.id, created.id)
    }

    for (const c of connections) {
      const fromId = idMap.get(c.fromShapeId)
      const toId = idMap.get(c.toShapeId)
      if (!fromId || !toId) continue // extremo no soportado (p.ej. imagen) -> se omite, no rompe el export
      await miroPost(token, `/boards/${boardId}/connectors`, buildConnectorBody(c, fromId, toId))
    }

    const miroUrl = (board.viewLink as string | undefined) ?? `https://miro.com/app/board/${boardId}/`
    res.status(200).json({ miroUrl, itemCount: idMap.size, connectorCount: connections.length })
  } catch (err) {
    console.error('[miro/export] failed:', err)
    res.status(502).json({ error: 'miro_export_failed', detail: String(err) })
  }
}
