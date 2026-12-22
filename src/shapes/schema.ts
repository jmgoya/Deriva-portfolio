import type { ShapeType } from '../types/index.js'

// Single source of truth for what a shape *is*, geometrically. Consumed by:
// rendering (ShapeNode.tsx), border/anchor math (utils/geometry.ts), and the
// shape-type picker (PropertiesPanel.tsx) — previously each of these carried
// its own hand-copied vertex formulas, which is exactly how the anchor-vs-outline
// bug (anclas fuera del contorno real) happened: nothing kept the copies in sync.
export type ShapeCategory = 'basic' | 'uml' | 'mr' | 'container'

export interface ShapeGeometry {
  // 'icon': compound shape (lines/circles, not a single outline) — border/anchor
  // math falls back to the bounding-box rect approximation (shapeVertices → null).
  // 'ellipse': circle/oval — border/anchor math uses ellipseBorderPoint (utils/geometry.ts)
  // instead of the rect fallback.
  kind: 'rect' | 'polygon' | 'icon' | 'ellipse'
  label: string
  category: ShapeCategory
  // Only for kind: 'polygon'. Flat [x0,y0, x1,y1, ...] in local space (center = 0,0),
  // ordered so consecutive points form the edges of a closed loop — matches Konva's
  // rendering exactly.
  vertices?: (w: number, h: number) => number[]
  // Only for kind: 'polygon'. Human/AI-readable transcription of the vertices()
  // formula above (hw = width/2, hh = height/2, origin = shape center) — exported
  // in the JSON header (see utils/persistence.ts) so a reader without access to
  // this source file can still reconstruct the outline exactly.
  formula?: string
  // Only for kind: 'rect'. Corner radius as a fraction of min(width,height)/2.
  cornerRadiusFraction?: number
}

// UML note fold size — shared between its vertices() (border/anchor math) and
// ShapeNode's decorative fold-triangle overlay, so they always agree exactly.
export const UML_NOTE_FOLD = (w: number, h: number) => Math.min(20, Math.min(w, h) * 0.18)

// Header strip height for type === 'container' — the title lives here, not the
// body. Shared by ShapeNode (rendering the strip + title) and TextEditor
// (positioning the inline edit box over just the strip when editing the title).
// Grows with the title's font size (so bigger text isn't clipped) but never
// eats more than 30% of the shape's own height.
export const CONTAINER_HEADER_H = (height: number, fontSize: number) =>
  Math.min(Math.max(28, fontSize * 1.6), height * 0.3)

export const SHAPE_GEOMETRY: Record<ShapeType, ShapeGeometry> = {
  rectangle:      { kind: 'rect', label: 'Rectángulo', category: 'basic' },
  'rounded-rect': { kind: 'rect', label: 'Proceso', category: 'basic', cornerRadiusFraction: 0.2 },
  circle:         { kind: 'ellipse', label: 'Círculo', category: 'basic' },
  note:           { kind: 'rect', label: 'Nota',       category: 'basic' },
  image:          { kind: 'rect', label: 'Imagen',     category: 'basic' },
  text:           { kind: 'rect', label: 'Texto',      category: 'basic' },

  triangle: {
    kind: 'polygon', label: 'Triángulo', category: 'basic',
    vertices: (w, h) => {
      const hw = w / 2, hh = h / 2
      return [-hw, hh, hw, hh, 0, -hh]
    },
    formula: '3 vértices: (-hw,hh) inferior-izq, (hw,hh) inferior-der, (0,-hh) ápice superior',
  },
  hexagon: {
    kind: 'polygon', label: 'Hexágono', category: 'basic',
    vertices: (w, h) => {
      const hw = w / 2, hh = h / 2
      return [-hw * 0.5, -hh, hw * 0.5, -hh, hw, 0, hw * 0.5, hh, -hw * 0.5, hh, -hw, 0]
    },
    formula: '6 vértices, en sentido horario desde arriba-izq: (-0.5hw,-hh) (0.5hw,-hh) (hw,0) (0.5hw,hh) (-0.5hw,hh) (-hw,0)',
  },
  diamond: {
    kind: 'polygon', label: 'Decisión', category: 'basic',
    vertices: (w, h) => {
      const hw = w / 2, hh = h / 2
      return [0, -hh, hw, 0, 0, hh, -hw, 0]
    },
    formula: '4 vértices (rombo): (0,-hh) arriba, (hw,0) derecha, (0,hh) abajo, (-hw,0) izquierda',
  },
  parallelogram: {
    kind: 'polygon', label: 'Datos', category: 'basic',
    vertices: (w, h) => {
      const hw = w / 2, hh = h / 2, sk = hw * 0.25
      return [-hw + sk, -hh, hw, -hh, hw - sk, hh, -hw, hh]
    },
    formula: '4 vértices, sesgo sk = hw*0.25: (-hw+sk,-hh) (hw,-hh) (hw-sk,hh) (-hw,hh)',
  },

  'uml-actor': {
    kind: 'icon', label: 'Actor', category: 'uml',
  },
  container: {
    kind: 'rect', label: 'Contenedor', category: 'container',
  },
  // Outline is a plain rectangle (so border/anchor math is the rect case); the
  // internal bands and columns live in shapes/table.ts, driven by Shape.table.
  table: {
    kind: 'rect', label: 'Tabla', category: 'uml',
  },

  'uml-note': {
    kind: 'polygon', label: 'Nota UML', category: 'uml',
    vertices: (w, h) => {
      const hw = w / 2, hh = h / 2
      const fold = UML_NOTE_FOLD(w, h)
      return [-hw, -hh, hw - fold, -hh, hw, -hh + fold, hw, hh, -hw, hh]
    },
    formula: '5 vértices, rectángulo con esquina superior-derecha cortada. fold = min(20, min(w,h)*0.18): (-hw,-hh) (hw-fold,-hh) (hw,-hh+fold) (hw,hh) (-hw,hh)',
  },
}

export interface TextInsetRect { x: number; y: number; width: number; height: number }

// Safe text area per shape, local space (center = 0,0) — same convention as
// shapeVertices(). For rect-kind shapes this is just the full box (unchanged
// behavior); for polygon-kind shapes it's a rectangle proven to sit entirely
// inside the outline, so wrapping/centering text against IT (instead of the
// full bounding box) never runs the text into a slanted or pointed edge —
// text adapts to the narrower usable area instead of being clipped away.
// Each fraction below was derived from that shape's own vertices() formula
// (see the comment at each case) and kept a little conservative on top.
export function textInsetRect(type: ShapeType, w: number, h: number): TextInsetRect {
  const hw = w / 2, hh = h / 2
  switch (type) {
    case 'triangle': {
      // Width tapers linearly from 0 at the apex (y=-hh) to w at the base
      // (y=hh): width(y) = w·(y+hh)/h. At the shape's own vertical center
      // (y=0) that's w/2 — using that as a constant width from y=0 down to
      // near the base is safe for the whole span (real width only grows
      // below y=0).
      const width = w / 2
      const height = hh * 0.9
      return { x: -width / 2, y: 0, width, height }
    }
    case 'hexagon': {
      // Widest at the center (full w), tapering to w/2 at top/bottom edges:
      // width(y) = hw·(2hh−|y|)/hh. At |y|=0.4hh that's 0.8w — used as the
      // (worst-case) width for a rect spanning y ∈ [−0.4hh, 0.4hh].
      const width = w * 0.8
      const height = h * 0.4
      return { x: -width / 2, y: -height / 2, width, height }
    }
    case 'diamond': {
      // width(y) = w·(1−|y|/hh), zero at the top/bottom points. At |y|=0.3hh
      // that's 0.7w, used for a rect spanning y ∈ [−0.3hh, 0.3hh].
      const width = w * 0.7
      const height = h * 0.3
      return { x: -width / 2, y: -height / 2, width, height }
    }
    case 'parallelogram': {
      // Every row has the same width (w − sk, sk = hw·0.25) but the row is
      // horizontally offset (top shifted one way, bottom the other) — a
      // centered rect spanning the full height needs the INTERSECTION of
      // every row's range, which works out to exactly w − 2·sk = 0.75w;
      // 0.72w/0.85h leaves a small margin on top of that.
      const width = w * 0.72
      const height = h * 0.85
      return { x: -width / 2, y: -height / 2, width, height }
    }
    case 'circle': {
      // Largest axis-aligned rect inscribed in an ellipse of half-axes hw,hh
      // is w/√2 × h/√2 — centered, so text never runs into the curved edge.
      const width = w / Math.SQRT2
      const height = h / Math.SQRT2
      return { x: -width / 2, y: -height / 2, width, height }
    }
    case 'uml-note': {
      // Only the top-right corner is cut (the fold) — shrinking the right
      // edge by `fold` for the shape's full height is more conservative than
      // necessary below the fold, but simple and always safe.
      const fold = UML_NOTE_FOLD(w, h)
      return { x: -hw, y: -hh, width: w - fold, height: h }
    }
    default:
      return { x: -hw, y: -hh, width: w, height: h }
  }
}

/** Flat polygon points [x0,y0, x1,y1, ...] in local space (center=0,0), or null for
 *  rect-based shapes — also null (rect fallback) for a `type` with no schema entry,
 *  which happens for shape rows saved under a type that was since removed (e.g. the
 *  old simple 'uml-class'/'uml-interface', migrated to container presets). */
export function shapeVertices(type: ShapeType, w: number, h: number): number[] | null {
  const g = SHAPE_GEOMETRY[type]
  return g?.kind === 'polygon' ? g.vertices!(w, h) : null
}

// Serializable subset of ShapeGeometry for JSON export headers — omits `vertices`
// (a closure, not JSON-safe); `formula` is its human/AI-readable substitute.
export interface ExportableShapeGeometry {
  kind: ShapeGeometry['kind']
  label: string
  category: ShapeCategory
  formula?: string
  cornerRadiusFraction?: number
}

/** Construction rules for only the shape types actually used, keyed by ShapeType — for the export header. */
export function shapeSchemaForExport(types: ShapeType[]): Record<string, ExportableShapeGeometry> {
  const out: Record<string, ExportableShapeGeometry> = {}
  for (const type of new Set(types)) {
    const g = SHAPE_GEOMETRY[type]
    if (!g) continue // legacy/unknown type with no current schema entry
    const { kind, label, category, formula, cornerRadiusFraction } = g
    out[type] = { kind, label, category, formula, cornerRadiusFraction }
  }
  return out
}
