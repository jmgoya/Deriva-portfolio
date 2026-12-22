import type { VercelRequest, VercelResponse } from '@vercel/node'
import { randomUUID } from 'node:crypto'
import { getUserFromAuthHeader, getSupabaseAdmin } from '../_lib/supabaseAdmin.js'
import { miroAuthorizeUrl } from '../_lib/miroAuth.js'

// POST, no GET: así el token de sesión de Supabase va en el header
// Authorization (fetch normal), nunca en un query string / log de acceso.
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' })

  try {
    const user = await getUserFromAuthHeader(req.headers.authorization)
    if (!user) return res.status(401).json({ error: 'unauthorized' })

    const state = randomUUID()
    const { error } = await getSupabaseAdmin().from('miro_oauth_states').insert({ state, user_id: user.id })
    if (error) return res.status(500).json({ error: error.message })

    res.status(200).json({ url: miroAuthorizeUrl(state) })
  } catch (err) {
    console.error('[miro/authorize] failed:', err)
    res.status(500).json({ error: String(err) })
  }
}
