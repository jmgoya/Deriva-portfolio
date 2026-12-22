import type { ShapeType } from './types'

// Mutable singleton: tracks which shape type is being dragged from the sidebar.
// Can't use dataTransfer.getData() during dragover (browser security), so we store it here.
// presetId set alongside `type` means "build this preset" (shapes/presets.ts) instead of
// a single plain shape of `type` — `type` still carries a real ShapeType (always 'container'
// for presets today) so the existing ghost-preview code needs no preset-awareness of its own.
export const drag = { type: null as ShapeType | null, presetId: null as string | null }
