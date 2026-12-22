import type { VercelRequest, VercelResponse } from '@vercel/node'
import { getUserFromAuthHeader, getSupabaseAdmin } from '../_lib/supabaseAdmin.js'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' })

  try {
    const user = await getUserFromAuthHeader(req.headers.authorization)
    if (!user) return res.status(401).json({ error: 'unauthorized' })

    await getSupabaseAdmin().from('miro_connections').delete().eq('user_id', user.id)
    res.status(200).json({ ok: true })
  } catch (err) {
    console.error('[miro/disconnect] failed:', err)
    res.status(500).json({ error: String(err) })
  }
}
