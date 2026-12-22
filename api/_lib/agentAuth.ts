import { createHash } from 'node:crypto'
import { getSupabaseAdmin } from './supabaseAdmin.js'

// Resuelve el usuario de Deriva a partir de un token de acceso personal
// (tabla agent_tokens, ver migración 020) — no es un JWT de Supabase Auth
// como getUserFromAuthHeader en supabaseAdmin.ts, es para agentes externos
// que no pueden pasar por el login de Google.
export async function getUserFromAgentToken(authHeader: string | undefined): Promise<{ id: string } | null> {
  const token = authHeader?.match(/^Bearer (.+)$/)?.[1]
  if (!token) return null

  const tokenHash = createHash('sha256').update(token).digest('hex')
  const admin = getSupabaseAdmin()
  const { data, error } = await admin
    .from('agent_tokens')
    .select('user_id')
    .eq('token_hash', tokenHash)
    .maybeSingle()
  if (error || !data) return null

  // Fire-and-forget: no bloquea la respuesta por esto.
  void admin.from('agent_tokens').update({ last_used_at: new Date().toISOString() }).eq('token_hash', tokenHash)

  return { id: data.user_id as string }
}
