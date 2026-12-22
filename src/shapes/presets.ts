import type { Shape, TableVariant, TextProps } from '../types'
import type { ShapeCategory } from './schema'
import { TABLE_DEFAULT_WIDTH, TABLE_TITLE_DEFAULT, buildTableData, tableHeight } from './table'

// UML "Clase"/"Interfaz" and the relational-model "Tabla" are presets over ONE
// shape type ('table'), not their own ShapeType: they differ only in their
// initial TableData (which sections exist, whether the data-type and PK/FK
// columns are shown), and the user can turn one into the other from the
// properties panel.
//
// They used to be built as a container plus one 'text' shape per row — an
// aggregate of N shapes, which is why dragging one could leave parts behind.
// A table is a single shape: it moves, resizes and styles as a unit while each
// cell stays individually editable.

const STROKE = { color: 'rgba(99,102,241,1)', width: 1.5, style: 'solid' as const }
const FILL   = 'rgba(30,32,58,0.92)'

function titleText(content: string): TextProps {
  return {
    content, fontFamily: 'Inter', fontSize: 13, color: 'rgba(255,255,255,0.92)',
    rotation: 0, align: 'center', verticalAlign: 'middle', bold: true, italic: false,
  }
}

/** A ready-to-add table shape centered on (centerX, centerY). */
export function buildTableShape(variant: TableVariant, centerX: number, centerY: number): Shape {
  const table = buildTableData(variant)
  const text  = titleText(TABLE_TITLE_DEFAULT[variant])
  const width  = TABLE_DEFAULT_WIDTH[variant]
  const height = tableHeight(table, text.fontSize)
  return {
    id: crypto.randomUUID(),
    type: 'table',
    x: centerX - width / 2,
    y: centerY - height / 2,
    width, height, rotation: 0,
    fill: FILL,
    stroke: STROKE,
    text,
    table,
  }
}

export interface ShapePreset {
  id: string
  label: string
  category: ShapeCategory
  build: (centerX: number, centerY: number) => Shape[]
}

export const SHAPE_PRESETS: ShapePreset[] = [
  {
    id: 'uml-class', label: 'Clase', category: 'uml',
    build: (cx, cy) => [buildTableShape('uml-class', cx, cy)],
  },
  {
    id: 'uml-interface', label: 'Interfaz', category: 'uml',
    build: (cx, cy) => [buildTableShape('uml-interface', cx, cy)],
  },
  {
    id: 'mr-table', label: 'Tabla MR', category: 'mr',
    build: (cx, cy) => [buildTableShape('mr-table', cx, cy)],
  },
]
