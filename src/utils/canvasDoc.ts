import type { Shape, Connection, ConnectionLabel, StrokeProps, TextProps, ShapeType, ShapeAnchor, TableData } from '../types/index.js'
import type { ThemeMode } from '../theme.js'
import type { Viewport } from '../store/index.js'
import { shapeSchemaForExport, type ExportableShapeGeometry } from '../shapes/schema.js'

// Lógica pura de CanvasDoc (tipo, validación, mappers DB↔doc) — sin DOM, para
// que también la puedan importar las funciones serverless de api/ (que
// compilan con tsconfig.api.json, sin lib "dom"). exportToJson (que sí usa
// `document`/Blob) se queda en persistence.ts, que reexporta todo esto.

export const DERIVA_VERSION = 1

export interface CanvasDoc {
  version: typeof DERIVA_VERSION
  exportedAt: string
  theme: ThemeMode
  viewport: Viewport
  // Construction rule (geometry.kind, vertex formula, etc.) for every shape type
  // present in `shapes` — lets a reader (human, AI, or a future Miro importer)
  // reconstruct each outline without needing Deriva's source. Optional so files
  // exported before this field existed still pass parseImport() below.
  shapeSchema?: Record<string, ExportableShapeGeometry>
  shapes: Shape[]
  connections: Connection[]
}

/** Builds a CanvasDoc's shapeSchema header from the shapes it contains. */
export function buildShapeSchema(shapes: Shape[]): Record<string, ExportableShapeGeometry> {
  return shapeSchemaForExport(shapes.map((s) => s.type))
}

export function parseImport(raw: unknown): CanvasDoc | null {
  if (!raw || typeof raw !== 'object') return null
  const d = raw as Record<string, unknown>
  if (d.version !== DERIVA_VERSION) return null
  if (!Array.isArray(d.shapes) || !Array.isArray(d.connections)) return null
  if (!d.viewport || typeof d.viewport !== 'object') return null
  return raw as CanvasDoc
}

// ── DB ↔ doc mappers (shared por useSupabasePersistence, BoardList y api/agent) ─

type DbRow = Record<string, unknown>

export function shapeToDb(shape: Shape, boardId: string, sortOrder: number) {
  return {
    id:           shape.id,
    board_id:     boardId,
    type:         shape.type,
    x:            shape.x,
    y:            shape.y,
    width:        shape.width,
    height:       shape.height,
    rotation:     shape.rotation,
    fill:         shape.fill,
    stroke:       shape.stroke,
    text:         shape.text,
    image_path:   shape.image_path ?? null,
    container_id: shape.containerId ?? null,
    table_data:   shape.table ?? null,
    sort_order:   sortOrder,
  }
}

export function shapeFromDb(row: DbRow): Shape {
  const text = row.text as TextProps
  return {
    id:         row.id as string,
    type:       row.type as ShapeType,
    x:          Number(row.x),
    y:          Number(row.y),
    width:      Number(row.width),
    height:     Number(row.height),
    rotation:   Number(row.rotation),
    fill:       row.fill as string,
    stroke:     row.stroke as StrokeProps,
    text: {
      ...text,
      align: text.align ?? 'center',
      verticalAlign: text.verticalAlign ?? 'middle',
      bold: text.bold ?? false,
      italic: text.italic ?? false,
    },
    image_path: (row.image_path as string | null) ?? undefined,
    containerId: (row.container_id as string | null) ?? undefined,
    table: (row.table_data as TableData | null) ?? undefined,
  }
}

export function connToDb(conn: Connection, boardId: string) {
  return {
    id:             conn.id,
    board_id:       boardId,
    from_shape_id:  conn.fromShapeId,
    to_shape_id:    conn.toShapeId,
    style:          conn.style,
    arrow_head:     conn.arrowHead,
    end_marker:     conn.endMarker ?? null,
    curve:          conn.curve ?? null,
    from_anchor:    conn.fromAnchor ?? null,
    to_anchor:      conn.toAnchor ?? null,
    label:          conn.label ?? null,
  }
}

export function connFromDb(row: DbRow): Connection {
  return {
    id:           row.id as string,
    fromShapeId:  row.from_shape_id as string,
    toShapeId:    row.to_shape_id as string,
    style:        row.style as StrokeProps,
    arrowHead:    row.arrow_head as boolean,
    // Absent for connections saved before the crow's-foot option existed —
    // connectionEndMarker() falls back to arrow_head for those.
    endMarker:    (row.end_marker as Connection['endMarker'] | null) ?? undefined,
    curve:        (row.curve as Connection['curve']) ?? undefined,
    fromAnchor:   (row.from_anchor as ShapeAnchor) ?? undefined,
    toAnchor:     (row.to_anchor as ShapeAnchor) ?? undefined,
    label:        (row.label as ConnectionLabel | null) ?? undefined,
  }
}
