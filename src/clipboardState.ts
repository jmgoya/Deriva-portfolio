import type { Shape, Connection } from './types'

interface ClipboardData {
  shapes: Shape[]
  connections: Connection[]
}

// Simple mutable singleton (same pattern as dragState/ctrlState) — an in-app
// clipboard, not the OS clipboard, scoped to copy/paste within the canvas.
export const clipboard: { data: ClipboardData | null; pasteCount: number } = {
  data: null,
  pasteCount: 0,
}
