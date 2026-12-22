import type { Shape, Connection, EndMarker, ShapeType, TableData, TableRow, TableVariant } from '../types'
import { SHAPE_GEOMETRY } from '../shapes/schema'
import manualIA from '../../docs/manual-ia.md?raw'

// Deriva can't build `image` shapes from scratch (no pixel data to reference,
// see §8 of manual-ia.md), so it's the one catalog type no provider should emit.
export const GENERATABLE_TYPES = (Object.keys(SHAPE_GEOMETRY) as ShapeType[]).filter((t) => t !== 'image')

const BASE_INSTRUCTIONS = `Sos un generador/editor de diagramas para la app Deriva. Seguí exactamente el formato de figuras y conexiones del siguiente manual técnico. No generes ni modifiques shapes de type "image" — si el pedido lo requiere, decilo en la próxima respuesta de texto en vez de inventar una.

${manualIA}`

const DIFF_CONTRACT = `
## Formato de respuesta: un DIFF contra el lienzo actual, no el lienzo completo

Tu respuesta tiene 4 listas:
- "upsertShapes": figuras nuevas (con un "id" que no exista en el lienzo actual) o figuras existentes modificadas (mismo "id" que una ya existente — se reemplaza por completo esa figura, incluí todos sus campos). NO incluyas figuras que no cambian.
- "deleteShapeIds": "id" de figuras existentes que hay que eliminar del lienzo.
- "upsertConnections": mismo criterio que upsertShapes, para conexiones.
- "deleteConnectionIds": "id" de conexiones existentes a eliminar.

Reglas:
- Si el pedido es agregar algo nuevo sin tocar lo que ya existe: "upsertShapes"/"upsertConnections" llevan solo lo nuevo, y las dos listas de delete quedan vacías.
- Si el pedido es modificar o eliminar algo puntual: no reescribas ni repitas el resto del lienzo — dejalo afuera de la respuesta, se mantiene tal cual está.
- Ubicá las figuras nuevas en coordenadas que no se superpongan con las existentes, usando el lienzo actual (ver más abajo) como referencia de layout.`

/** System prompt for a single generation call — the manual + diff contract are
 * static, but the board content changes every call so the model can actually
 * see what it's editing (previously it never got sent the existing board at
 * all, which is why "modify X" requests silently did nothing). */
export function buildSystemPrompt(existingShapes: Shape[], existingConnections: Connection[]): string {
  const boardContext = existingShapes.length === 0
    ? 'El lienzo está vacío por ahora — es un lienzo nuevo, no hay nada que preservar ni eliminar.'
    : `El lienzo tiene actualmente este contenido (mismo formato de Shape/Connection del manual):\n\`\`\`json\n${JSON.stringify({ shapes: existingShapes, connections: existingConnections })}\n\`\`\``
  return `${BASE_INSTRUCTIONS}\n${DIFF_CONTRACT}\n\n${boardContext}`
}

// Carries whatever the model actually sent back (raw text, or the parsed-but-
// invalid JSON) so the UI can show it instead of just "something went wrong" —
// local models in particular often ignore the schema, and seeing exactly what
// came back is what lets you tune the prompt/model instead of guessing.
export class AiGenerationError extends Error {
  rawResponse?: string
  constructor(message: string, rawResponse?: string) {
    super(message)
    this.rawResponse = rawResponse
  }
}

export interface CanvasDiff {
  upsertShapes?: unknown[]
  deleteShapeIds?: unknown[]
  upsertConnections?: unknown[]
  deleteConnectionIds?: unknown[]
}

function clampAnchor(raw: unknown): Connection['fromAnchor'] {
  if (!raw || typeof raw !== 'object') return undefined
  const o = raw as Record<string, unknown>
  if (typeof o.px !== 'number' || typeof o.py !== 'number') return undefined
  const clamp = (n: number) => Math.max(-1, Math.min(1, Math.round(n))) as -1 | 0 | 1
  return { px: clamp(o.px), py: clamp(o.py) }
}

// A label needs text and nothing else — every style field falls back to the
// same defaults the UI uses, so a model that just writes `{ "content": "sí" }`
// (which is what they reliably do) still produces a correctly styled chip
// instead of being dropped for missing fields.
function sanitizeLabel(raw: unknown): Connection['label'] {
  if (!raw || typeof raw !== 'object') return undefined
  const o = raw as Record<string, unknown>
  if (typeof o.content !== 'string' || o.content.trim() === '') return undefined
  const pos = typeof o.position === 'number' ? o.position : 0.5
  return {
    content: o.content,
    fontFamily: typeof o.fontFamily === 'string' ? o.fontFamily : 'Inter',
    fontSize: typeof o.fontSize === 'number' ? o.fontSize : 13,
    color: typeof o.color === 'string' ? o.color : 'rgba(255,255,255,0.88)',
    bgFill: typeof o.bgFill === 'string' ? o.bgFill : 'rgba(19,19,31,0.92)',
    position: Math.max(0, Math.min(1, pos)),
  }
}

const TABLE_VARIANTS: TableVariant[] = ['uml-class', 'uml-interface', 'mr-table']
const KEY_MARKS = new Set(['none', 'PK', 'FK', 'PK,FK'])

// A 'table' shape carries all its content in `table`; a provider that emits the
// type without a well-formed payload would render as an empty rectangle, so
// those get dropped in sanitizeShapes rather than silently degraded.
function sanitizeTable(raw: unknown): TableData | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const o = raw as Record<string, unknown>
  if (!TABLE_VARIANTS.includes(o.variant as TableVariant)) return undefined
  if (!Array.isArray(o.sections)) return undefined
  const sections = o.sections.flatMap((s) => {
    if (!s || typeof s !== 'object') return []
    const sec = s as Record<string, unknown>
    const rows: TableRow[] = (Array.isArray(sec.rows) ? sec.rows : []).flatMap((r) => {
      if (!r || typeof r !== 'object') return []
      const row = r as Record<string, unknown>
      if (typeof row.name !== 'string') return []
      return [{
        id: typeof row.id === 'string' ? row.id : crypto.randomUUID(),
        name: row.name,
        dataType: typeof row.dataType === 'string' ? row.dataType : undefined,
        key: KEY_MARKS.has(row.key as string) ? (row.key as TableRow['key']) : undefined,
      }]
    })
    return [{ id: typeof sec.id === 'string' ? sec.id : crypto.randomUUID(), rows }]
  })
  if (sections.length === 0) return undefined
  return {
    variant: o.variant as TableVariant,
    showTypes: !!o.showTypes,
    showKeys: !!o.showKeys,
    stereotype: typeof o.stereotype === 'string' ? o.stereotype : undefined,
    sections,
  }
}

function sanitizeShapes(raw: unknown[] | undefined): Shape[] {
  if (!Array.isArray(raw)) return []
  const out: Shape[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const o = item as Record<string, unknown>
    if (typeof o.id !== 'string') continue
    if (!(GENERATABLE_TYPES as ShapeType[]).includes(o.type as ShapeType)) continue
    if (typeof o.x !== 'number' || typeof o.y !== 'number' || typeof o.width !== 'number' || typeof o.height !== 'number') continue
    if (typeof o.fill !== 'string' || !o.stroke || !o.text) continue
    const table = o.type === 'table' ? sanitizeTable(o.table) : undefined
    if (o.type === 'table' && !table) continue
    out.push({
      id: o.id,
      type: o.type as ShapeType,
      x: o.x, y: o.y, width: o.width, height: o.height,
      rotation: typeof o.rotation === 'number' ? o.rotation : 0,
      fill: o.fill,
      stroke: o.stroke as Shape['stroke'],
      text: o.text as Shape['text'],
      containerId: typeof o.containerId === 'string' ? o.containerId : undefined,
      table,
    })
  }
  return out
}

function sanitizeConnections(raw: unknown[] | undefined, validShapeIds: Set<string>): Connection[] {
  if (!Array.isArray(raw)) return []
  const out: Connection[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const o = item as Record<string, unknown>
    if (typeof o.id !== 'string') continue
    if (typeof o.fromShapeId !== 'string' || !validShapeIds.has(o.fromShapeId)) continue
    if (typeof o.toShapeId !== 'string' || !validShapeIds.has(o.toShapeId)) continue
    if (!o.style) continue
    out.push({
      id: o.id,
      fromShapeId: o.fromShapeId,
      toShapeId: o.toShapeId,
      style: o.style as Connection['style'],
      arrowHead: !!o.arrowHead,
      endMarker: (['none', 'arrow', 'crow'] as EndMarker[]).includes(o.endMarker as EndMarker)
        ? (o.endMarker as EndMarker) : undefined,
      fromAnchor: clampAnchor(o.fromAnchor),
      toAnchor: clampAnchor(o.toAnchor),
      curve: o.curve as Connection['curve'],
      label: sanitizeLabel(o.label),
    })
  }
  return out
}

function stringIdSet(raw: unknown[] | undefined): Set<string> {
  if (!Array.isArray(raw)) return new Set()
  return new Set(raw.filter((x): x is string => typeof x === 'string'))
}

/** Best-effort repair of JSON that got cut off mid-stream (hit the model's output
 * token limit) — trims back to the end of the last fully-formed value (the last
 * comma or closing bracket outside a string) and closes whatever brackets/string
 * were still open. Whatever shape/connection was mid-write when the cutoff hit is
 * discarded, but every complete one before it survives sanitizeShapes/Connections
 * instead of the whole response being thrown away. Returns null if nothing in the
 * text was salvageable at all. */
export function repairTruncatedJson(text: string): unknown | null {
  const trimmed = text.trimEnd()
  if (!trimmed) return null

  const stack: ('{' | '[')[] = []
  let inString = false
  let escaped = false
  let lastSafeCut = 0
  let stackAtLastSafeCut: ('{' | '[')[] = []

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i]
    if (inString) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') { inString = true; continue }
    if (ch === '{' || ch === '[') { stack.push(ch); continue }
    if (ch === '}' || ch === ']') {
      stack.pop()
      lastSafeCut = i + 1
      stackAtLastSafeCut = [...stack]
      continue
    }
    if (ch === ',') {
      lastSafeCut = i
      stackAtLastSafeCut = [...stack]
    }
  }

  const closers = (open: ('{' | '[')[]) =>
    open.slice().reverse().map((c) => (c === '{' ? '}' : ']')).join('')

  const candidates: string[] = []
  // Ended exactly on a clean boundary (no dangling string/token) — try as-is first.
  if (!inString) candidates.push(trimmed + closers(stack))
  // Otherwise (or if that still doesn't parse) fall back to the last known-good cut.
  candidates.push(trimmed.slice(0, lastSafeCut) + closers(stackAtLastSafeCut))

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate)
    } catch {
      // try the next candidate
    }
  }
  return null
}

/** Common tail end of every provider call: reconcile the diff it returned against
 * the board's actual current state — add/replace by id, drop deletions, and cascade
 * (detach containerId / drop connections) so nothing dangling survives the edit. */
export function applyCanvasDiff(
  existingShapes: Shape[],
  existingConnections: Connection[],
  diff: CanvasDiff,
): { shapes: Shape[]; connections: Connection[] } {
  const upsertShapes = sanitizeShapes(diff.upsertShapes)
  if (upsertShapes.length === 0 && Array.isArray(diff.upsertShapes) && diff.upsertShapes.length > 0) {
    throw new AiGenerationError(
      'La IA devolvió figuras con datos inválidos — no coinciden con el formato esperado. Mirá la respuesta abajo para ajustar el pedido.',
      JSON.stringify(diff, null, 2),
    )
  }

  const deleteShapeIds = stringIdSet(diff.deleteShapeIds)

  if (upsertShapes.length === 0 && deleteShapeIds.size === 0 && existingShapes.length === 0) {
    throw new AiGenerationError('La IA no devolvió ninguna figura. Probá un pedido más específico.')
  }

  const shapeMap = new Map(existingShapes.map((s) => [s.id, s]))
  for (const id of deleteShapeIds) shapeMap.delete(id)
  for (const s of upsertShapes) shapeMap.set(s.id, s)

  // Detach members whose container got deleted (or whose containerId now points
  // at something that isn't a container) rather than deleting them too — same
  // "never destroy data the user didn't ask about" rule as removeShape/removeShapes.
  for (const [id, s] of shapeMap) {
    if (!s.containerId) continue
    const parent = shapeMap.get(s.containerId)
    if (!parent || parent.type !== 'container') shapeMap.set(id, { ...s, containerId: undefined })
  }

  const validShapeIds = new Set(shapeMap.keys())
  const upsertConnections = sanitizeConnections(diff.upsertConnections, validShapeIds)
  const deleteConnectionIds = stringIdSet(diff.deleteConnectionIds)

  const connectionMap = new Map(existingConnections.map((c) => [c.id, c]))
  for (const id of deleteConnectionIds) connectionMap.delete(id)
  for (const c of upsertConnections) connectionMap.set(c.id, c)

  // Cascade: a connection whose endpoint got deleted above is now dangling
  // even if the model didn't explicitly list it for deletion.
  for (const [id, c] of connectionMap) {
    if (!validShapeIds.has(c.fromShapeId) || !validShapeIds.has(c.toShapeId)) connectionMap.delete(id)
  }

  return { shapes: [...shapeMap.values()], connections: [...connectionMap.values()] }
}
