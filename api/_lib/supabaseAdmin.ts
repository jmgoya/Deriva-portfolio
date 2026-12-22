import { createClient, type SupabaseClient } from '@supabase/supabase-js'

// Server-only: usa la service role key (bypassea RLS) para leer/escribir
// miro_connections/miro_oauth_states, que no tienen ninguna policy para el
// cliente. process.env acá (no import.meta.env — esto corre en Node, no en
// el bundle de Vite) reusa VITE_SUPABASE_URL porque Vercel expone TODAS las
// env vars del proyecto a las funciones serverless sin importar el prefijo;
// el prefijo VITE_ solo controla qué entra al bundle del navegador.
//
// Lazy a propósito: si se creara el cliente a nivel de módulo (top-level),
// una env var faltante tira el `throw` en el momento en que Vercel CARGA el
// archivo — antes de que corra el try/catch de cualquier handler — y la
// respuesta que le llega al cliente es un 500 genérico sin explicar qué
// falta. Envuelto en una función, el error recién ocurre dentro del try/catch
// de cada endpoint, que sí puede devolver un mensaje claro.
let cached: SupabaseClient | null = null

export function getSupabaseAdmin(): SupabaseClient {
  if (cached) return cached
  const url = process.env.VITE_SUPABASE_URL
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url) throw new Error('missing_env:VITE_SUPABASE_URL')
  if (!serviceRoleKey) throw new Error('missing_env:SUPABASE_SERVICE_ROLE_KEY')
  cached = createClient(url, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } })
  return cached
}

// Resuelve el usuario de Deriva a partir del Bearer token que manda el
// cliente (la sesión de Supabase ya vigente en el navegador) — mismo patrón
// que cualquier verificación de JWT contra Supabase Auth.
export async function getUserFromAuthHeader(authHeader: string | undefined): Promise<{ id: string } | null> {
  const token = authHeader?.match(/^Bearer (.+)$/)?.[1]
  if (!token) return null
  const { data, error } = await getSupabaseAdmin().auth.getUser(token)
  if (error || !data.user) return null
  return { id: data.user.id }
}
