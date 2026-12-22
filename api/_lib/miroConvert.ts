// Mapeo Deriva <-> Miro REST API v2. Portado de los prototipos validados a
// mano en esta sesión (miro_to_deriva.mjs / deriva_to_miro.mjs, que usaban el
// DSL del conector MCP de Miro) — acá se apunta a los endpoints REST reales
// que va a llamar la app en producción, cuyos nombres de campo NO son
// necesariamente los mismos que los argumentos del DSL del MCP.
//
// ADVERTENCIA: la forma general (data/style/position/geometry/parent) está
// confirmada contra la documentación pública de Miro (create-shape-item,
// create-text-item, create-connector); el body exacto para "frames" no pudo
// confirmarse en vivo (404 puntual al buscar la referencia) y se armó
// siguiendo el mismo patrón consistente del resto de la v2 API — conviene
// verificarlo con una llamada real antes de confiar en el mapeo de contenedores.
import type { Shape, Connection, ShapeType } from '../../src/types/index.js'
import { parseRgba, toHex } from '../../src/utils/color.js'

// ── Tipos de figura ──────────────────────────────────────────────────────────

const DERIVA_TO_MIRO_SHAPE: Partial<Record<ShapeType, string>> = {
  rectangle: 'rectangle',
  'rounded-rect': 'round_rectangle',
  triangle: 'triangle',
  hexagon: 'hexagon',
  diamond: 'rhombus',
  parallelogram: 'parallelogram',
  // Sin equivalente nativo en Miro -> fallback a la figura más básica.
  'uml-actor': 'rectangle',
  'uml-note': 'rectangle',
  image: 'rectangle',
}

const MIRO_SHAPE_TO_DERIVA: Record<string, ShapeType> = {
  rectangle: 'rectangle',
  round_rectangle: 'rounded-rect',
  rhombus: 'diamond',
  triangle: 'triangle',
  hexagon: 'hexagon',
  parallelogram: 'parallelogram',
  // Cualquier otro tipo de shape de Miro sin equivalente directo -> fallback.
}

export function derivaTypeToMiroShape(type: ShapeType): string {
  return DERIVA_TO_MIRO_SHAPE[type] ?? 'rectangle'
}

export function miroShapeToDerivaType(miroShape: string): ShapeType {
  return MIRO_SHAPE_TO_DERIVA[miroShape] ?? 'rectangle'
}

// ── Color ────────────────────────────────────────────────────────────────────

function rgbaToHexOpacity(rgba: string): { hex: string; opacity: number } {
  const { r, g, b, a } = parseRgba(rgba)
  return { hex: toHex(r, g, b), opacity: a }
}

function hexOpacityToRgba(hex: string | undefined, opacity: number | undefined): string {
  const h = (hex ?? '#000000').replace('#', '')
  const r = parseInt(h.slice(0, 2), 16) || 0
  const g = parseInt(h.slice(2, 4), 16) || 0
  const b = parseInt(h.slice(4, 6), 16) || 0
  return `rgba(${r},${g},${b},${opacity ?? 1})`
}

function borderStyleToMiro(style: Shape['stroke']['style']): string {
  return style === 'dashed' ? 'dashed' : style === 'dotted' ? 'dotted' : 'normal'
}
function borderStyleFromMiro(style: string | undefined): Shape['stroke']['style'] {
  return style === 'dashed' ? 'dashed' : style === 'dotted' ? 'dotted' : 'solid'
}

// ── Export: Shape/Connection de Deriva -> body REST de Miro ───────────────────
// Posición: la REST API de Miro usa coordenadas ABSOLUTAS del board para
// position.x/y (a diferencia del DSL del conector MCP, que las vuelve
// relativas al frame padre por conveniencia) — el campo `parent` solo
// establece membresía, no cambia el sistema de coordenadas. Por eso acá NO
// hace falta restar el origen del contenedor: se copia x/y de Deriva tal cual,
// solo convirtiendo top-left -> centro.

export function buildFrameBody(container: Shape) {
  const { hex } = rgbaToHexOpacity(container.fill)
  return {
    data: { title: container.text.content || 'Contenedor', format: 'custom', type: 'freeform' },
    style: { fillColor: hex },
    position: { x: container.x + container.width / 2, y: container.y + container.height / 2, origin: 'center' },
    geometry: { width: container.width, height: container.height },
  }
}

export function buildShapeBody(shape: Shape, parentMiroId: string | null) {
  const fill = rgbaToHexOpacity(shape.fill)
  const stroke = rgbaToHexOpacity(shape.stroke.color)
  const textColor = rgbaToHexOpacity(shape.text.color)
  return {
    data: { shape: derivaTypeToMiroShape(shape.type), content: shape.text.content },
    style: {
      fillColor: fill.hex,
      borderColor: stroke.hex,
      borderWidth: shape.stroke.width,
      borderStyle: borderStyleToMiro(shape.stroke.style),
      color: textColor.hex,
      fontSize: shape.text.fontSize,
      textAlign: shape.text.align,
      textAlignVertical: shape.text.verticalAlign,
    },
    position: { x: shape.x + shape.width / 2, y: shape.y + shape.height / 2, origin: 'center' },
    geometry: { width: shape.width, height: shape.height },
    parent: { id: parentMiroId },
  }
}

export function buildTextBody(shape: Shape, parentMiroId: string | null) {
  const textColor = rgbaToHexOpacity(shape.text.color)
  return {
    data: { content: shape.text.content },
    style: { color: textColor.hex, fontSize: shape.text.fontSize, textAlign: shape.text.align },
    position: { x: shape.x + shape.width / 2, y: shape.y + shape.height / 2, origin: 'center' },
    geometry: { width: shape.width },
    parent: { id: parentMiroId },
  }
}

export function buildStickyBody(shape: Shape, parentMiroId: string | null) {
  return {
    data: { content: shape.text.content, shape: shape.width >= shape.height ? 'rectangle' : 'square' },
    style: { textAlign: shape.text.align, textAlignVertical: shape.text.verticalAlign },
    position: { x: shape.x + shape.width / 2, y: shape.y + shape.height / 2, origin: 'center' },
    geometry: { width: shape.width },
    parent: { id: parentMiroId },
  }
}

const ARROW_LIKE_END_CAPS = new Set(['arrow', 'stealth', 'rounded_stealth', 'triangle', 'filled_triangle'])

export function buildConnectorBody(conn: Connection, fromMiroId: string, toMiroId: string) {
  const stroke = rgbaToHexOpacity(conn.style.color)
  // Miro's equivalent of a Deriva label is a connector caption, positioned as a
  // percentage along the line — the same 0..1 `position` scaled to 0..100.
  const label = conn.label?.content.trim()
  return {
    startItem: { id: fromMiroId },
    endItem: { id: toMiroId },
    shape: 'curved',
    ...(label ? {
      captions: [{
        content: label,
        position: `${Math.round(Math.max(0, Math.min(1, conn.label!.position ?? 0.5)) * 100)}%`,
      }],
    } : {}),
    style: {
      strokeColor: stroke.hex,
      strokeWidth: conn.style.width,
      strokeStyle: borderStyleToMiro(conn.style.style),
      startStrokeCap: 'none',
      endStrokeCap: conn.arrowHead ? 'stealth' : 'none',
    },
  }
}

// ── Import: item/connector de Miro -> Shape/Connection de Deriva ──────────────
// Mismo criterio inverso: position.x/y de Miro ya son absolutas, se convierte
// centro -> top-left restando width/height / 2.

export interface MiroItem {
  id: string
  type: string // 'shape' | 'text' | 'sticky_note' | 'frame' | otros no soportados
  data?: { shape?: string; content?: string; title?: string }
  style?: Record<string, unknown>
  position?: { x: number; y: number }
  geometry?: { width?: number; height?: number }
  parent?: { id: string } | null
}

function styleStr(style: Record<string, unknown> | undefined, key: string, fallback: string): string {
  const v = style?.[key]
  return typeof v === 'string' ? v : fallback
}
function styleNum(style: Record<string, unknown> | undefined, key: string, fallback: number): number {
  const v = style?.[key]
  return typeof v === 'number' ? v : fallback
}

const SUPPORTED_MIRO_TYPES = new Set(['shape', 'text', 'sticky_note', 'frame'])
export function isSupportedMiroItem(item: MiroItem): boolean {
  return SUPPORTED_MIRO_TYPES.has(item.type)
}

function stripHtml(s: string): string {
  return s
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>\s*<p>/gi, '\n')
    .replace(/<\/?p>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .trim()
}

export function miroItemToDerivaShape(item: MiroItem, newId: string, containerDerivaId: string | undefined): Shape {
  const w = item.geometry?.width ?? 160
  const h = item.geometry?.height ?? 80
  const cx = item.position?.x ?? 0
  const cy = item.position?.y ?? 0
  const content = stripHtml(item.data?.content ?? item.data?.title ?? '')

  const base = {
    id: newId,
    x: cx - w / 2, y: cy - h / 2, width: w, height: h, rotation: 0,
    ...(containerDerivaId ? { containerId: containerDerivaId } : {}),
  }

  if (item.type === 'frame') {
    return {
      ...base, type: 'container',
      fill: 'rgba(255,255,255,0.03)',
      stroke: { color: 'rgba(99,102,241,1)', width: 1.5, style: 'solid' },
      text: { content: content || '', fontFamily: 'Inter, sans-serif', fontSize: 14, color: 'rgba(0,0,0,0.9)', rotation: 0, align: 'center', verticalAlign: 'middle', bold: false, italic: false },
    }
  }
  if (item.type === 'text') {
    return {
      ...base, type: 'text',
      fill: 'rgba(255,255,255,0)',
      stroke: { color: 'rgba(255,255,255,0)', width: 0, style: 'solid' },
      text: {
        content, fontFamily: 'Inter, sans-serif', fontSize: styleNum(item.style, 'fontSize', 14),
        color: hexOpacityToRgba(styleStr(item.style, 'color', '#000000'), 1),
        rotation: 0, align: (styleStr(item.style, 'textAlign', 'center')) as Shape['text']['align'],
        verticalAlign: 'middle', bold: false, italic: false,
      },
    }
  }
  if (item.type === 'sticky_note') {
    return {
      ...base, type: 'note',
      fill: 'rgba(255,235,59,0.3)',
      stroke: { color: 'rgba(0,0,0,0.2)', width: 1, style: 'solid' },
      text: { content, fontFamily: 'Inter, sans-serif', fontSize: 14, color: 'rgba(0,0,0,0.9)', rotation: 0, align: 'center', verticalAlign: 'middle', bold: false, italic: false },
    }
  }
  // type === 'shape'
  const fill = hexOpacityToRgba(styleStr(item.style, 'fillColor', '#ffffff'), styleNum(item.style, 'fillOpacity', 1))
  const stroke = hexOpacityToRgba(styleStr(item.style, 'borderColor', '#1a1a1a'), styleNum(item.style, 'borderOpacity', 1))
  return {
    ...base, type: miroShapeToDerivaType(item.data?.shape ?? 'rectangle'),
    fill, stroke: { color: stroke, width: styleNum(item.style, 'borderWidth', 2), style: borderStyleFromMiro(styleStr(item.style, 'borderStyle', 'normal')) },
    text: {
      content, fontFamily: 'Inter, sans-serif', fontSize: styleNum(item.style, 'fontSize', 14),
      color: hexOpacityToRgba(styleStr(item.style, 'color', '#000000'), 1),
      rotation: 0, align: (styleStr(item.style, 'textAlign', 'center')) as Shape['text']['align'],
      verticalAlign: (styleStr(item.style, 'textAlignVertical', 'middle')) as Shape['text']['verticalAlign'],
      bold: false, italic: false,
    },
  }
}

export interface MiroConnector {
  id: string
  startItem?: { id: string }
  endItem?: { id: string }
  style?: Record<string, unknown>
  // Miro allows several captions per connector; Deriva has room for one, so
  // only the first survives the import (the rest would have to overlap it).
  captions?: { content?: string; position?: string }[]
}

/** First caption of a Miro connector, as a Deriva label. Miro stores the text as
 *  HTML and the position as a "42%" string. */
function miroCaptionToLabel(conn: MiroConnector): Connection['label'] {
  const caption = conn.captions?.[0]
  const content = stripHtml(caption?.content ?? '')
  if (!content) return undefined
  const pct = parseFloat((caption?.position ?? '').replace('%', ''))
  return {
    content,
    fontFamily: 'Inter',
    fontSize: 13,
    color: 'rgba(15,15,35,0.88)',
    bgFill: 'rgba(240,240,248,0.92)',
    position: isNaN(pct) ? 0.5 : Math.max(0, Math.min(1, pct / 100)),
  }
}

export function miroConnectorToDerivaConnection(
  conn: MiroConnector, newId: string, idMap: Map<string, string>,
): Connection | null {
  const fromId = conn.startItem?.id ? idMap.get(conn.startItem.id) : undefined
  const toId = conn.endItem?.id ? idMap.get(conn.endItem.id) : undefined
  if (!fromId || !toId) return null
  const endCap = styleStr(conn.style, 'endStrokeCap', 'none')
  const startCap = styleStr(conn.style, 'startStrokeCap', 'none')
  const arrowHead = ARROW_LIKE_END_CAPS.has(endCap) || ARROW_LIKE_END_CAPS.has(startCap)
  const [realFrom, realTo] = !ARROW_LIKE_END_CAPS.has(endCap) && ARROW_LIKE_END_CAPS.has(startCap)
    ? [toId, fromId] : [fromId, toId]
  return {
    id: newId, fromShapeId: realFrom, toShapeId: realTo,
    style: {
      color: hexOpacityToRgba(styleStr(conn.style, 'strokeColor', '#000000'), 1),
      width: styleNum(conn.style, 'strokeWidth', 2),
      style: borderStyleFromMiro(styleStr(conn.style, 'strokeStyle', 'normal')),
    },
    arrowHead,
    label: miroCaptionToLabel(conn),
  }
}
