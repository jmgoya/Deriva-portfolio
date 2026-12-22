import type { KeyMark, Shape, TableData, TableRow, TableSection, TableVariant } from '../types'

// Geometry + content helpers for the unitary 'table' shape (UML class /
// interface, relational-model table). Single source of truth for where every
// part of a table is drawn, shared by:
//   - ShapeNode  (Konva rendering)
//   - TableEditor (positioning the inline <input> exactly over a cell)
//   - PropertiesPanel (row add/remove/key editing)
// All coordinates are in the shape's LOCAL space (center = 0,0), the same
// convention as shapes/schema.ts.

export const TABLE_PADDING_X = 9

/** Title band height (includes the stereotype line when there is one). */
export function titleHeight(table: TableData, fontSize: number): number {
  return Math.round(fontSize * 2.1) + (table.stereotype ? Math.round(fontSize * 1.35) : 0)
}

/** Height of one data row. */
export function rowHeight(fontSize: number): number {
  return Math.round(fontSize * 1.75)
}

/** An empty section still gets one row's worth of height so it stays a visible,
 *  clickable band instead of collapsing into the separator line above it. */
export function sectionHeight(section: TableSection, fontSize: number): number {
  return Math.max(1, section.rows.length) * rowHeight(fontSize)
}

/** Total height the content needs — what a table's `height` is kept synced to
 *  (see withSyncedHeight) so it grows and shrinks as the user edits rows. */
export function tableHeight(table: TableData, fontSize: number): number {
  return table.sections.reduce(
    (sum, s) => sum + sectionHeight(s, fontSize),
    titleHeight(table, fontSize),
  )
}

export interface TableRowBox {
  row: TableRow
  sectionId: string
  /** Top edge, local space. */
  y: number
  h: number
}

export interface TableSectionBox {
  section: TableSection
  y: number
  h: number
  rows: TableRowBox[]
}

export interface TableColumns {
  /** x/width of the PK/FK marker column; width 0 when showKeys is false. */
  keyX: number;  keyW: number
  nameX: number; nameW: number
  /** width 0 when showTypes is false. */
  typeX: number; typeW: number
}

export interface TableLayout {
  top: number
  width: number
  titleY: number
  titleH: number
  /** Baseline band of the stereotype line, or null when there is none. */
  stereotypeH: number
  sections: TableSectionBox[]
  columns: TableColumns
}

/** Column split, left → right: [key marker] [name] [data type]. */
export function tableColumns(table: TableData, width: number): TableColumns {
  const inner = width - TABLE_PADDING_X * 2
  const left  = -width / 2 + TABLE_PADDING_X
  const keyW  = table.showKeys  ? Math.min(46, inner * 0.22) : 0
  const typeW = table.showTypes ? Math.min(inner * 0.42, Math.max(70, inner * 0.34)) : 0
  const nameW = Math.max(20, inner - keyW - typeW)
  return {
    keyX:  left,
    keyW,
    nameX: left + keyW,
    nameW,
    typeX: left + keyW + nameW,
    typeW,
  }
}

/** Where every band of a table sits, in local space. `height` is the shape's
 *  own height (>= the content height); any surplus is left below the last row. */
export function tableLayout(table: TableData, width: number, height: number, fontSize: number): TableLayout {
  const top = -height / 2
  const titleH = titleHeight(table, fontSize)
  const rh = rowHeight(fontSize)

  const sections: TableSectionBox[] = []
  let y = top + titleH
  for (const section of table.sections) {
    const h = sectionHeight(section, fontSize)
    const rows: TableRowBox[] = section.rows.map((row, i) => ({
      row, sectionId: section.id, y: y + i * rh, h: rh,
    }))
    sections.push({ section, y, h, rows })
    y += h
  }

  return {
    top,
    width,
    titleY: top,
    titleH,
    stereotypeH: table.stereotype ? Math.round(fontSize * 1.35) : 0,
    sections,
    columns: tableColumns(table, width),
  }
}

// ── Hit testing ───────────────────────────────────────────────────────────────

/** Which editable cell a local-space point falls on, or null for none.
 *  'title' has no row; data cells carry the row they belong to. */
export type TableCellRef =
  | { field: 'title'; rowId: null }
  | { field: 'name' | 'type'; rowId: string }

export function cellAtPoint(
  table: TableData, width: number, height: number, fontSize: number,
  lx: number, ly: number,
): TableCellRef | null {
  const layout = tableLayout(table, width, height, fontSize)
  if (ly < layout.titleY + layout.titleH) return { field: 'title', rowId: null }
  for (const s of layout.sections) {
    for (const r of s.rows) {
      if (ly < r.y || ly >= r.y + r.h) continue
      const { typeX, typeW } = layout.columns
      if (typeW > 0 && lx >= typeX) return { field: 'type', rowId: r.row.id }
      return { field: 'name', rowId: r.row.id }
    }
  }
  return null
}

/** Screen-space-agnostic box (local space) of a cell — used to place the
 *  inline editor exactly over what it edits. */
export function cellBox(
  table: TableData, width: number, height: number, fontSize: number, cell: TableCellRef,
): { x: number; y: number; width: number; height: number } | null {
  const layout = tableLayout(table, width, height, fontSize)
  if (cell.field === 'title') {
    return {
      x: -width / 2 + TABLE_PADDING_X,
      y: layout.titleY + layout.stereotypeH,
      width: width - TABLE_PADDING_X * 2,
      height: layout.titleH - layout.stereotypeH,
    }
  }
  for (const s of layout.sections) {
    for (const r of s.rows) {
      if (r.row.id !== cell.rowId) continue
      const c = layout.columns
      return cell.field === 'type'
        ? { x: c.typeX, y: r.y, width: c.typeW, height: r.h }
        : { x: c.nameX, y: r.y, width: c.nameW, height: r.h }
    }
  }
  return null
}

// ── Content helpers ───────────────────────────────────────────────────────────

export const KEY_MARKS: KeyMark[] = ['none', 'PK', 'FK', 'PK,FK']

/** Cycles a row's marker: none → PK → FK → PK,FK → none. */
export function nextKeyMark(current: KeyMark | undefined): KeyMark {
  const i = KEY_MARKS.indexOf(current ?? 'none')
  return KEY_MARKS[(i + 1) % KEY_MARKS.length]
}

export function findRow(table: TableData, rowId: string): TableRow | undefined {
  for (const s of table.sections) {
    const r = s.rows.find((row) => row.id === rowId)
    if (r) return r
  }
  return undefined
}

/** Immutable per-row edit — returns a new TableData with `rowId` patched. */
export function patchRow(table: TableData, rowId: string, patch: Partial<TableRow>): TableData {
  return {
    ...table,
    sections: table.sections.map((s) => ({
      ...s,
      rows: s.rows.map((r) => (r.id === rowId ? { ...r, ...patch } : r)),
    })),
  }
}

export function addRow(table: TableData, sectionId: string, row?: Partial<TableRow>): TableData {
  return {
    ...table,
    sections: table.sections.map((s) => (s.id !== sectionId ? s : {
      ...s,
      rows: [...s.rows, { id: crypto.randomUUID(), name: '', ...row }],
    })),
  }
}

export function removeRow(table: TableData, rowId: string): TableData {
  return {
    ...table,
    sections: table.sections.map((s) => ({ ...s, rows: s.rows.filter((r) => r.id !== rowId) })),
  }
}

/** Moves a row one slot up/down inside its own section. */
export function moveRow(table: TableData, rowId: string, delta: -1 | 1): TableData {
  return {
    ...table,
    sections: table.sections.map((s) => {
      const i = s.rows.findIndex((r) => r.id === rowId)
      const j = i + delta
      if (i < 0 || j < 0 || j >= s.rows.length) return s
      const rows = [...s.rows]
      ;[rows[i], rows[j]] = [rows[j], rows[i]]
      return { ...s, rows }
    }),
  }
}

/** The patch to apply after ANY table content change: the new table plus the
 *  height it now needs, so the shape grows/shrinks with its content instead of
 *  clipping rows or leaving a gap. Width is left to the user. */
export function withSyncedHeight(shape: Shape, table: TableData): { table: TableData; height: number } {
  return { table, height: tableHeight(table, shape.text.fontSize) }
}

// ── Builders ──────────────────────────────────────────────────────────────────

function section(rows: Partial<TableRow>[]): TableSection {
  return {
    id: crypto.randomUUID(),
    rows: rows.map((r) => ({ id: crypto.randomUUID(), name: '', ...r })),
  }
}

export const TABLE_DEFAULT_WIDTH: Record<TableVariant, number> = {
  'uml-class': 210,
  'uml-interface': 210,
  'mr-table': 250,
}

export function buildTableData(variant: TableVariant): TableData {
  switch (variant) {
    case 'uml-class':
      return {
        variant, showTypes: false, showKeys: false,
        sections: [
          section([{ name: '- atributo: tipo' }]),
          section([{ name: '+ método(): tipo' }]),
        ],
      }
    case 'uml-interface':
      return {
        variant, showTypes: false, showKeys: false, stereotype: '«interface»',
        sections: [section([{ name: '+ método(): tipo' }])],
      }
    case 'mr-table':
      return {
        variant, showTypes: true, showKeys: true,
        sections: [section([
          { name: 'id',          dataType: 'int',         key: 'PK' },
          { name: 'nombre',      dataType: 'varchar(80)', key: 'none' },
          { name: 'otra_tabla_id', dataType: 'int',       key: 'FK' },
        ])],
      }
  }
}

export const TABLE_TITLE_DEFAULT: Record<TableVariant, string> = {
  'uml-class': 'NombreClase',
  'uml-interface': 'NombreInterfaz',
  'mr-table': 'nombre_tabla',
}
