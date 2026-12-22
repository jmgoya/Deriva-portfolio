import type { VercelRequest, VercelResponse } from '@vercel/node'
import { randomUUID } from 'node:crypto'
import { getUserFromAuthHeader } from '../_lib/supabaseAdmin.js'
import { getValidMiroToken } from '../_lib/miroAuth.js'
import { isSupportedMiroItem, miroItemToDerivaShape, miroConnectorToDerivaConnection } from '../_lib/miroConvert.js'
import type { MiroItem, MiroConnector } from '../_lib/miroConvert.js'
import type { Shape, Connection } from '../../src/types/index.js'

// No se importa src/utils/persistence.ts acá: mezcla lógica pura (DERIVA_VERSION,
// CanvasDoc) con un helper de descarga que usa `document`, y este proyecto de
// TS (tsconfig.api.json) no tiene lib DOM — se duplica la constante de versión
// en vez de arrastrar ese archivo entero al build del servidor.
const DERIVA_VERSION = 1 as const

async function miroGetAll<T>(token: string, path: string): Promise<T[]> {
  const out: T[] = []
  let cursor: string | undefined
  do {
    const url = new URL(`https://api.miro.com/v2${path}`)
    url.searchParams.set('limit', '50')
    if (cursor) url.searchParams.set('cursor', cursor)
    const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } })
    if (!r.ok) throw new Error(`Miro API ${path} failed: ${r.status} ${await r.text()}`)
    const body = (await r.json()) as { data: T[]; cursor?: string }
    out.push(...body.data)
    cursor = body.cursor
  } while (cursor)
  return out
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' })

  try {
    const user = await getUserFromAuthHeader(req.headers.authorization)
    if (!user) return res.status(401).json({ error: 'unauthorized' })

    const token = await getValidMiroToken(user.id)
    if (!token) return res.status(409).json({ error: 'not_connected' })

    const { miroBoardId } = req.body as { miroBoardId?: string }
    if (!miroBoardId) return res.status(400).json({ error: 'invalid_body' })

    const [items, connectors] = await Promise.all([
      miroGetAll<MiroItem>(token, `/boards/${miroBoardId}/items`),
      miroGetAll<MiroConnector>(token, `/boards/${miroBoardId}/connectors`),
    ])

    const skippedCount = items.filter((i) => !isSupportedMiroItem(i)).length
    const supported = items.filter(isSupportedMiroItem)

    // Frames primero, para tener el id de Deriva del contenedor disponible
    // cuando se procesan sus miembros (item.parent.id apunta al id de Miro).
    const idMap = new Map<string, string>() // Miro item id -> Deriva shape id
    const frames = supported.filter((i) => i.type === 'frame')
    const rest = supported.filter((i) => i.type !== 'frame')

    const shapes: Shape[] = []
    for (const f of frames) {
      const newId = randomUUID()
      idMap.set(f.id, newId)
      shapes.push(miroItemToDerivaShape(f, newId, undefined))
    }
    for (const it of rest) {
      const newId = randomUUID()
      idMap.set(it.id, newId)
      const containerDerivaId = it.parent?.id ? idMap.get(it.parent.id) : undefined
      shapes.push(miroItemToDerivaShape(it, newId, containerDerivaId))
    }

    const connections: Connection[] = []
    for (const c of connectors) {
      const conn = miroConnectorToDerivaConnection(c, randomUUID(), idMap)
      if (conn) connections.push(conn)
    }

    res.status(200).json({
      doc: {
        version: DERIVA_VERSION,
        exportedAt: new Date().toISOString(),
        theme: 'dark',
        viewport: { x: 0, y: 0, scale: 1 },
        shapes, connections,
      },
      skippedCount,
      droppedConnectorCount: connectors.length - connections.length,
    })
  } catch (err) {
    console.error('[miro/import] failed:', err)
    res.status(502).json({ error: 'miro_import_failed', detail: String(err) })
  }
}
