import { getSupabaseAdmin } from './supabaseAdmin.js'

const TOKEN_URL = 'https://api.miro.com/v1/oauth/token'

function env(name: string): string {
  const v = process.env[name]
  if (!v) throw new Error(`Missing env var ${name}`)
  return v
}

interface MiroTokenResponse {
  access_token: string
  refresh_token: string
  expires_in: number // segundos, típicamente 3599
  token_type: string
  user_id: string
  team_id: string
}

export function miroAuthorizeUrl(state: string): string {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: env('MIRO_CLIENT_ID'),
    redirect_uri: env('MIRO_REDIRECT_URI'),
    state,
  })
  return `https://miro.com/oauth/authorize?${params.toString()}`
}

export async function exchangeCodeForTokens(code: string): Promise<MiroTokenResponse> {
  const params = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: env('MIRO_CLIENT_ID'),
    client_secret: env('MIRO_CLIENT_SECRET'),
    code,
    redirect_uri: env('MIRO_REDIRECT_URI'),
  })
  const res = await fetch(`${TOKEN_URL}?${params.toString()}`, { method: 'POST' })
  if (!res.ok) throw new Error(`Miro token exchange failed: ${res.status} ${await res.text()}`)
  return (await res.json()) as MiroTokenResponse
}

async function refreshTokens(refreshToken: string): Promise<MiroTokenResponse> {
  const params = new URLSearchParams({
    grant_type: 'refresh_token',
    client_id: env('MIRO_CLIENT_ID'),
    client_secret: env('MIRO_CLIENT_SECRET'),
    refresh_token: refreshToken,
  })
  const res = await fetch(`${TOKEN_URL}?${params.toString()}`, { method: 'POST' })
  if (!res.ok) throw new Error(`Miro token refresh failed: ${res.status} ${await res.text()}`)
  return (await res.json()) as MiroTokenResponse
}

// Devuelve un access_token vigente para este usuario, refrescándolo (y
// persistiendo el nuevo par de tokens) si ya venció. null si el usuario
// nunca conectó Miro.
export async function getValidMiroToken(userId: string): Promise<string | null> {
  const { data } = await getSupabaseAdmin()
    .from('miro_connections')
    .select('access_token, refresh_token, expires_at')
    .eq('user_id', userId)
    .maybeSingle()
  if (!data) return null

  const expiresAt = new Date(data.expires_at).getTime()
  // Margen de 60s para no arrancar una llamada con un token a punto de vencer.
  if (expiresAt - Date.now() > 60_000) return data.access_token

  const fresh = await refreshTokens(data.refresh_token)
  const expiresAtNew = new Date(Date.now() + fresh.expires_in * 1000).toISOString()
  await getSupabaseAdmin()
    .from('miro_connections')
    .update({ access_token: fresh.access_token, refresh_token: fresh.refresh_token, expires_at: expiresAtNew })
    .eq('user_id', userId)
  return fresh.access_token
}

// El team de Miro al que pertenece la conexión — la creación de un board
// nuevo (POST /v2/boards) requiere policy.teamId.
export async function getMiroTeamId(userId: string): Promise<string | null> {
  const { data } = await getSupabaseAdmin()
    .from('miro_connections')
    .select('miro_team_id')
    .eq('user_id', userId)
    .maybeSingle()
  return data?.miro_team_id ?? null
}

export async function saveMiroConnection(userId: string, tokens: MiroTokenResponse): Promise<void> {
  const expiresAt = new Date(Date.now() + tokens.expires_in * 1000).toISOString()
  await getSupabaseAdmin().from('miro_connections').upsert({
    user_id: userId,
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    expires_at: expiresAt,
    miro_user_id: tokens.user_id,
    miro_team_id: tokens.team_id,
  })
}
