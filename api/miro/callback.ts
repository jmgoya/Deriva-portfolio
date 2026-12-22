import type { VercelRequest, VercelResponse } from '@vercel/node'
import { getSupabaseAdmin } from '../_lib/supabaseAdmin.js'
import { exchangeCodeForTokens, saveMiroConnection } from '../_lib/miroAuth.js'

const STATE_TTL_MS = 10 * 60 * 1000 // 10 minutos

// GET: este es el redirect_uri real que llama Miro, un navegador haciendo un
// GET plano — no puede llevar el Authorization header de Supabase, por eso el
// usuario se resuelve indirectamente vía la fila de miro_oauth_states que
// /api/miro/authorize ya dejó guardada.
export default async function handler(req: VercelRequest, res: VercelResponse) {
  // Miro manda esto si el usuario cancela el consentimiento, o si algo en la
  // config de la app (scopes, redirect_uri) está mal — antes de intentar nada,
  // mostrarlo tal cual en vez de un genérico "falta code".
  if (typeof req.query.error === 'string') {
    return res.status(400).send(`Miro devolvió un error: ${req.query.error} — ${req.query.error_description ?? ''}`)
  }

  const code = typeof req.query.code === 'string' ? req.query.code : null
  const state = typeof req.query.state === 'string' ? req.query.state : null
  if (!code || !state) return res.status(400).send('Falta code o state en la respuesta de Miro')

  try {
    const admin = getSupabaseAdmin()
    const { data: stateRow } = await admin
      .from('miro_oauth_states')
      .select('user_id, created_at')
      .eq('state', state)
      .maybeSingle()

    // Se borra apenas se lee, de un solo uso, sin importar si es válida o no.
    await admin.from('miro_oauth_states').delete().eq('state', state)

    if (!stateRow) return res.status(400).send('State inválido, ya usado, o la tabla miro_oauth_states no existe (¿corriste la migración 014?)')
    if (Date.now() - new Date(stateRow.created_at).getTime() > STATE_TTL_MS) {
      return res.status(400).send('State expirado, volvé a intentar conectar')
    }

    const tokens = await exchangeCodeForTokens(code)
    await saveMiroConnection(stateRow.user_id, tokens)
  } catch (err) {
    console.error('[miro/callback] failed:', err)
    return res.status(500).send(`No se pudo completar la conexión con Miro: ${String(err)}`)
  }

  res.writeHead(302, { Location: '/?miro=connected' })
  res.end()
}
