export type RgbaColor = string // 'rgba(r,g,b,a)'

export type StrokeStyle = 'solid' | 'dashed' | 'dotted'

export interface StrokeProps {
  color: RgbaColor
  width: number
  style: StrokeStyle
}

export type TextAlign = 'left' | 'center' | 'right' | 'justify'
export type TextVerticalAlign = 'top' | 'middle' | 'bottom'

// One run of uniformly-styled text within a rich text box (type === 'text').
export interface TextRun {
  text: string
  bold?: boolean
  italic?: boolean
}

export interface TextProps {
  content: string
  fontFamily: string
  fontSize: number
  color: RgbaColor
  rotation: number // independiente de la rotación de la forma
  align: TextAlign
  verticalAlign: TextVerticalAlign
  bold: boolean
  italic: boolean
  // Per-range bold/italic formatting — only used by shapes of type 'text'.
  // Lines are separated by an explicit run with text === '\n'.
  runs?: TextRun[]
}

export type ShapeType =
  | 'rectangle'
  | 'rounded-rect'   // flowchart process
  | 'circle'         // ellipse (independent width/height)
  | 'triangle'
  | 'hexagon'
  | 'diamond'        // flowchart decision
  | 'parallelogram'  // flowchart data I/O
  | 'note'           // sticky note with fold + shadow
  | 'image'          // raster image from Supabase Storage
  | 'text'           // rich text box (per-range bold/italic)
  | 'uml-actor'      // stick figure (use-case actor)
  | 'uml-note'       // rectangle with folded top-right corner + dashed leader line
  | 'container'      // generic frame that hosts other shapes as members (see Shape.containerId)
  | 'table'          // ONE shape holding a title + rows (UML class/interface, MR table) — see Shape.table

// ── Tables (type === 'table') ────────────────────────────────────────────────
// A table is a single, indivisible shape: it drags, resizes, rotates and gets
// styled as one object, yet each of its parts (title, row name, data type,
// key marker) is still individually editable. The earlier UML class/interface
// were instead a container plus one text shape per row — an aggregate, so
// moving it meant moving N shapes that could (and did) desync.

export type TableVariant = 'uml-class' | 'uml-interface' | 'mr-table'

/** Relational-model key marker on a row: primary, foreign, both, or none. */
export type KeyMark = 'none' | 'PK' | 'FK' | 'PK,FK'

export interface TableRow {
  id: string
  /** Column/attribute/method name — the only field every variant uses. */
  name: string
  /** Data type ('int', 'varchar(50)'…). Rendered only when TableData.showTypes. */
  dataType?: string
  /** Rendered only when TableData.showKeys. Absent behaves as 'none'. */
  key?: KeyMark
}

/** A horizontal band of rows, drawn separated from its neighbours by a rule
 *  (UML class: attributes then methods; MR table: a single section). */
export interface TableSection {
  id: string
  rows: TableRow[]
}

export interface TableData {
  variant: TableVariant
  /** Second text column with each row's data type (MR tables). */
  showTypes: boolean
  /** Leading PK/FK marker column (MR tables). */
  showKeys: boolean
  /** Small italic line above the title, e.g. «interface». */
  stereotype?: string
  sections: TableSection[]
}

export interface Shape {
  id: string
  type: ShapeType
  x: number
  y: number
  width: number
  height: number
  rotation: number // grados
  fill: RgbaColor
  stroke: StrokeProps
  text: TextProps       // for type === 'container', this is the header TITLE, not body text
  image_path?: string  // bucket-relative path; only set when type === 'image'
  // Membership in a container (type === 'container'), independent from the
  // arrow-based parent/child hierarchy (utils/graph.ts getAllDescendantIds).
  // A shape can have both a connection-parent and a containerId at once.
  containerId?: string
  // Structured content; only set when type === 'table'. The shape's own
  // `text` still holds the TITLE plus the font/color/size used to draw every
  // row, so the existing text controls keep working on a table unchanged.
  table?: TableData
}

// Patch shape for updateShape/updateShapes: like Partial<Shape>, but stroke/text
// accept a partial sub-object (merged field-by-field against each shape's own
// current stroke/text in the store) instead of requiring a full replacement —
// lets a single changed sub-field (e.g. just stroke.color) leave the rest of
// that shape's own stroke/text untouched, which matters once one patch can be
// applied to several shapes at once (multi-select) with differing sub-values.
export type ShapePatch = Omit<Partial<Shape>, 'stroke' | 'text'> & {
  stroke?: Partial<StrokeProps>
  text?: Partial<TextProps>
}

// Normalized anchor on a shape: px/py each in {-1, 0, 1}.
// (-1,-1) = top-left corner, (0,-1) = top edge center, (1,0) = right edge center, etc.
// undefined on a connection end = auto (nearest border point).
export interface ShapeAnchor {
  px: number
  py: number
}

// What a connection draws at its destination end.
//  - 'none'  : bare line
//  - 'arrow' : filled triangle (the classic arrowhead)
//  - 'crow'  : crow's foot / "patitas", the many-side of a relational cardinality
export type EndMarker = 'none' | 'arrow' | 'crow'

// Text riding on a connection — the "sí"/"no" of a decision branch, the name of
// a signal, the cardinality of a relationship. Without it a diamond's two
// outgoing arrows are indistinguishable, which is the single biggest thing a
// Deriva board loses against the same diagram drawn in Miro or Mermaid.
//
// Kept horizontal (never rotated to follow the line) and drawn on an opaque
// chip, so it stays readable wherever the line happens to run — same convention
// Mermaid and Miro use for edge labels.
export interface ConnectionLabel {
  content: string
  fontFamily: string
  fontSize: number
  color: RgbaColor
  /** Chip behind the text; use a fully transparent rgba for no chip at all. */
  bgFill: RgbaColor
  /** Where along the line it sits: 0 = start, 1 = end. Defaults to 0.5 (middle). */
  position: number
}

export interface Connection {
  id: string
  fromShapeId: string
  toShapeId: string
  fromAnchor?: ShapeAnchor  // undefined = automatic border detection
  toAnchor?: ShapeAnchor
  style: StrokeProps
  // Absent on every connection that has no text — an empty `content` is treated
  // the same way (nothing drawn), so the renderer never has to special-case a
  // label that exists but is blank while the user is mid-edit.
  label?: ConnectionLabel
  // Legacy two-state flag, superseded by `endMarker` but still written on every
  // update (and still the only thing older boards/exports carry) — always read
  // both through connectionEndMarker() in utils/connectionMarkers.ts.
  arrowHead: boolean
  endMarker?: EndMarker
  curve?: { dx: number; dy: number }
}
