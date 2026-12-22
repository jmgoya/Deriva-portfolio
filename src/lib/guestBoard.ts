import { supabase, GUEST_BOARD_KEY as STORAGE_KEY } from './supabase'

// Each anonymous visitor gets their own ephemeral board (see migration 016)
// instead of the old single shared public board. The id is remembered here so
// reopening "Probar sin registrarte" in the same browser reuses it instead of
// spawning a new one every click.

// Sync on purpose — used by App.tsx's router, which can't await a DB call.
export function getStoredGuestBoardId(): string | null {
  return localStorage.getItem(STORAGE_KEY)
}

export async function getOrCreateGuestBoardId(): Promise<string> {
  const stored = getStoredGuestBoardId()
  if (stored) {
    const { data } = await supabase.from('boards').select('id').eq('id', stored).eq('is_guest', true).maybeSingle()
    if (data) return stored
  }

  // El id se genera acá y se guarda ANTES del insert: es lo que el cliente
  // presenta en el header que RLS exige (ver supabase.ts y la migración 023).
  const id = crypto.randomUUID()
  localStorage.setItem(STORAGE_KEY, id)

  const { data, error } = await supabase
    .from('boards')
    .insert({ id, name: 'Lienzo de invitado', is_guest: true })
    .select('id')
    .single()
  if (error || !data) {
    localStorage.removeItem(STORAGE_KEY)
    throw error ?? new Error('No se pudo crear el lienzo de invitado')
  }
  return id
}
