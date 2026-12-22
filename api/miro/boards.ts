import type { VercelRequest, VercelResponse } from '@vercel/node'
import { getUserFromAuthHeader } from '../_lib/supabaseAdmin.js'
import { getValidMiroToken } from '../_lib/miroAuth.js'

interface MiroBoardsResponse {
  data: { id: string; name: string }[]
  cursor?: string
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'method_not_allowed' })

  try {
    const user = await getUserFromAuthHeader(req.headers.authorization)
    if (!user) return res.status(401).json({ error: 'unauthorized' })

    const token = await getValidMiroToken(user.id)
    if (!token) return res.status(409).json({ error: 'not_connected' })

    const boards: { id: string; name: string }[] = []
    let cursor: string | undefined
    do {
      const url = new URL('https://api.miro.com/v2/boards')
      url.searchParams.set('limit', '50')
      if (cursor) url.searchParams.set('cursor', cursor)
      const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } })
      if (!r.ok) return res.status(502).json({ error: 'miro_api_error', detail: await r.text() })
      const body = (await r.json()) as MiroBoardsResponse
      boards.push(...body.data.map((b) => ({ id: b.id, name: b.name || 'Sin título' })))
      cursor = body.cursor
    } while (cursor)

    res.status(200).json({ boards })
  } catch (err) {
    console.error('[miro/boards] failed:', err)
    res.status(500).json({ error: String(err) })
  }
}
