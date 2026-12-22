import type { VercelRequest, VercelResponse } from '@vercel/node'
import { getUserFromAuthHeader, getSupabaseAdmin } from '../_lib/supabaseAdmin.js'

// Diagnóstico de configuración — GET /api/miro/debug (con sesión de Deriva).
// Devuelve un chequeo por cada precondición del flujo de OAuth, sin exponer
// ningún secreto (nunca el valor de MIRO_CLIENT_SECRET ni SUPABASE_SERVICE_ROLE_KEY,
// solo si están seteados o no). Pensado para diagnosticar "me da error al
// conectar" sin tener que ir a buscar logs de Vercel.
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'method_not_allowed' })

  // El diagnóstico expone configuración del despliegue: solo con sesión válida.
  try {
    if (!(await getUserFromAuthHeader(req.headers.authorization))) {
      return res.status(401).json({ error: 'unauthorized' })
    }
  } catch (err) {
    console.error('[miro/debug] auth failed:', err)
    return res.status(500).json({ error: 'auth_check_failed' })
  }

  const checks: Record<string, unknown> = {}

  // 1. Variables de entorno — solo se informa presencia/ausencia, nunca el valor
  //    de las secretas. MIRO_REDIRECT_URI sí se muestra completa: no es secreta,
  //    y compararla carácter por carácter contra lo registrado en Miro es el
  //    chequeo manual más útil (el error más común de configuración).
  checks.env = {
    VITE_SUPABASE_URL: !!process.env.VITE_SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: !!process.env.SUPABASE_SERVICE_ROLE_KEY,
    MIRO_CLIENT_ID: !!process.env.MIRO_CLIENT_ID,
    MIRO_CLIENT_SECRET: !!process.env.MIRO_CLIENT_SECRET,
    MIRO_REDIRECT_URI: process.env.MIRO_REDIRECT_URI ?? null,
  }

  // 2. Conectividad a Supabase + que la migración 014 esté aplicada.
  try {
    const admin = getSupabaseAdmin()
    const [conn, state] = await Promise.all([
      admin.from('miro_connections').select('user_id', { count: 'exact', head: true }),
      admin.from('miro_oauth_states').select('state', { count: 'exact', head: true }),
    ])
    checks.database = {
      reachable: true,
      miro_connections_table: conn.error ? `error: ${conn.error.message}` : 'ok',
      miro_oauth_states_table: state.error ? `error: ${state.error.message}` : 'ok',
    }
  } catch (err) {
    checks.database = { reachable: false, error: String(err) }
  }

  // 3. Sesión de Deriva del que está pidiendo el diagnóstico (opcional, no bloquea).
  try {
    const user = await getUserFromAuthHeader(req.headers.authorization)
    checks.derivaSession = user ? { authenticated: true, userId: user.id } : { authenticated: false }
  } catch (err) {
    checks.derivaSession = { authenticated: false, error: String(err) }
  }

  // 4. La URL de autorización tal cual se la mandaríamos a Miro (con state de
  //    prueba) — pegarla en una pestaña nueva del navegador muestra el error
  //    real de Miro si client_id o redirect_uri no coinciden con lo registrado.
  if (process.env.MIRO_CLIENT_ID && process.env.MIRO_REDIRECT_URI) {
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: process.env.MIRO_CLIENT_ID,
      redirect_uri: process.env.MIRO_REDIRECT_URI,
      state: 'debug-test',
    })
    checks.sampleAuthorizeUrl = `https://miro.com/oauth/authorize?${params.toString()}`
  } else {
    checks.sampleAuthorizeUrl = null
  }

  res.status(200).json(checks)
}
