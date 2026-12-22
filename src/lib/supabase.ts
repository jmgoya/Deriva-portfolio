import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string

if (!url || !key) {
  throw new Error('Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY — check .env.local')
}

export const GUEST_BOARD_KEY = 'deriva:guestBoardId'

// RLS solo deja ver a un anónimo el lienzo de invitado cuyo id presenta en este
// header (migración 023). Va únicamente a la API de datos: los demás servicios
// de Supabase no lo necesitan.
const fetchWithGuestBoard: typeof fetch = (input, init) => {
  const target = input instanceof Request ? input.url : String(input)
  const guestBoardId = localStorage.getItem(GUEST_BOARD_KEY)
  if (!guestBoardId || !target.startsWith(`${url}/rest/v1/`)) return fetch(input, init)
  const headers = new Headers(init?.headers)
  headers.set('x-guest-board', guestBoardId)
  return fetch(input, { ...init, headers })
}

export const supabase = createClient(url, key, { global: { fetch: fetchWithGuestBoard } })
