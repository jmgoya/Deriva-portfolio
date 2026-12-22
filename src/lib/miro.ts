import { supabase } from './supabase'
import type { CanvasDoc } from '../utils/persistence'

async function authHeader(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  return token ? { Authorization: `Bearer ${token}` } : {}
}

export async function miroStatus(): Promise<{ connected: boolean }> {
  const r = await fetch('/api/miro/status', { headers: await authHeader() })
  if (!r.ok) return { connected: false }
  return r.json()
}

export async function miroConnect(): Promise<void> {
  const r = await fetch('/api/miro/authorize', { method: 'POST', headers: await authHeader() })
  if (!r.ok) throw new Error('No se pudo iniciar la conexión con Miro')
  const { url } = await r.json()
  window.location.href = url
}

export async function miroDisconnect(): Promise<void> {
  await fetch('/api/miro/disconnect', { method: 'POST', headers: await authHeader() })
}

export async function miroListBoards(): Promise<{ id: string; name: string }[]> {
  const r = await fetch('/api/miro/boards', { headers: await authHeader() })
  if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? 'Error al listar boards de Miro')
  const { boards } = await r.json()
  return boards
}

export async function miroExportBoard(name: string, doc: CanvasDoc): Promise<{ miroUrl: string }> {
  const r = await fetch('/api/miro/export', {
    method: 'POST',
    headers: { ...(await authHeader()), 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, shapes: doc.shapes, connections: doc.connections }),
  })
  if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? 'Error al exportar a Miro')
  return r.json()
}

export async function miroImportBoard(miroBoardId: string): Promise<{ doc: CanvasDoc; skippedCount: number }> {
  const r = await fetch('/api/miro/import', {
    method: 'POST',
    headers: { ...(await authHeader()), 'Content-Type': 'application/json' },
    body: JSON.stringify({ miroBoardId }),
  })
  if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? 'Error al importar desde Miro')
  return r.json()
}
