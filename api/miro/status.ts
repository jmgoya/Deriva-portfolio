import type { VercelRequest, VercelResponse } from '@vercel/node'
import { getUserFromAuthHeader, getSupabaseAdmin } from '../_lib/supabaseAdmin.js'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'method_not_allowed' })

  try {
    const user = await getUserFromAuthHeader(req.headers.authorization)
    if (!user) return res.status(401).json({ error: 'unauthorized' })

    const { data } = await getSupabaseAdmin()
      .from('miro_connections')
      .select('connected_at')
      .eq('user_id', user.id)
      .maybeSingle()

    res.status(200).json({ connected: !!data, connectedAt: data?.connected_at ?? null })
  } catch (err) {
    console.error('[miro/status] failed:', err)
    res.status(500).json({ error: String(err) })
  }
}
