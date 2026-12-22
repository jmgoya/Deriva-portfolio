import type { Connection, ConnectionLabel } from '../types'
import type { ThemeMode } from '../theme'
import { bezierPointAt, type ConnectionGeometry } from './geometry'

// Geometry of the chip drawn behind a connection's text. Shared by the Konva
// renderer (ConnectionArrow) and the HTML edit overlay (ConnectionLabelEditor)
// so the textarea lands exactly on top of what it replaces, instead of the box
// jumping size the moment you start or stop editing.

export const LABEL_PAD_X = 7
export const LABEL_PAD_Y = 3
export const LABEL_LINE_HEIGHT = 1.25

export const DEFAULT_LABEL_FONT_SIZE = 13

/** A blank label styled for the current theme — the starting point when the
 *  user adds text to a connection that didn't have any. Colors are stored per
 *  label (like every other color in Deriva), so switching themes later leaves
 *  existing labels alone; this only picks the initial pair. */
export function defaultConnectionLabel(mode: ThemeMode, content = ''): ConnectionLabel {
  return {
    content,
    fontFamily: 'Inter',
    fontSize: DEFAULT_LABEL_FONT_SIZE,
    color: mode === 'dark' ? 'rgba(255,255,255,0.88)' : 'rgba(15,15,35,0.88)',
    // Matches the canvas background rather than being transparent: the whole
    // point of the chip is to punch a hole in the line it sits on.
    bgFill: mode === 'dark' ? 'rgba(19,19,31,0.92)' : 'rgba(240,240,248,0.92)',
    position: 0.5,
  }
}

/** True when the connection has a label with something actually in it —
 *  a label whose content is blank draws nothing. */
export function hasLabelText(connection: Connection): boolean {
  return !!connection.label && connection.label.content.trim() !== ''
}

/** A label with every style field guaranteed present, or null when there's
 *  nothing to draw.
 *
 *  Content is the only field anything upstream can be counted on to supply: an
 *  imported JSON file, a board saved before some field existed, or a hand-built
 *  `{ "content": "sí" }` all arrive partial. Without this, a missing fontSize
 *  reaches the measurement as `undefined`, the chip's width comes out NaN, and
 *  the label renders at Konva's own defaults in a box positioned nowhere. */
export function resolveConnectionLabel(
  label: ConnectionLabel | undefined,
  mode: ThemeMode,
): ConnectionLabel | null {
  if (!label || typeof label.content !== 'string' || label.content.trim() === '') return null
  const d = defaultConnectionLabel(mode)
  return {
    content: label.content,
    fontFamily: label.fontFamily || d.fontFamily,
    fontSize: Number.isFinite(label.fontSize) ? label.fontSize : d.fontSize,
    color: label.color || d.color,
    bgFill: label.bgFill || d.bgFill,
    position: Number.isFinite(label.position) ? Math.max(0, Math.min(1, label.position)) : 0.5,
  }
}

// ── Text measurement ──────────────────────────────────────────────────────────
// One reused offscreen 2D context. Konva can measure a Text node, but only once
// it exists — and the chip has to be sized *before* the Text is created, so the
// measurement has to be available synchronously during render.

let measureCtx: CanvasRenderingContext2D | null = null

function ctx(): CanvasRenderingContext2D | null {
  if (measureCtx) return measureCtx
  if (typeof document === 'undefined') return null
  measureCtx = document.createElement('canvas').getContext('2d')
  return measureCtx
}

/** Width in world units of the widest line in `content`. Falls back to a rough
 *  per-character estimate if no 2D context is available (SSR, tests). */
function textWidth(content: string, fontFamily: string, fontSize: number): number {
  const lines = content.split('\n')
  const c = ctx()
  if (!c) return Math.max(...lines.map((l) => l.length)) * fontSize * 0.55
  c.font = `${fontSize}px ${fontFamily}, sans-serif`
  return Math.max(...lines.map((l) => c.measureText(l).width))
}

export interface LabelBox {
  /** Center of the chip, in world coordinates. */
  cx: number
  cy: number
  width: number
  height: number
  /** Top-left corner, for Konva nodes that position by corner. */
  x: number
  y: number
}

/** Where a connection's label sits and how big it is. Takes an already-resolved
 *  label (see resolveConnectionLabel) — every field is known to be present, so
 *  the measurement can't silently produce NaN. */
export function connectionLabelBox(
  geometry: ConnectionGeometry,
  label: ConnectionLabel,
): LabelBox | null {
  if (label.content.trim() === '') return null
  const p = bezierPointAt(geometry, label.position)
  const lines = label.content.split('\n')
  const width  = textWidth(label.content, label.fontFamily, label.fontSize) + LABEL_PAD_X * 2
  const height = lines.length * label.fontSize * LABEL_LINE_HEIGHT + LABEL_PAD_Y * 2
  return {
    cx: p.x, cy: p.y,
    width, height,
    x: p.x - width / 2,
    y: p.y - height / 2,
  }
}
