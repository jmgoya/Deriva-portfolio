import { useEffect, useRef } from 'react'
import { useCanvasStore } from '../store'
import { useTheme } from '../theme'
import { SIDEBAR_W } from './Toolbar'
import { cellBox, findRow, patchRow, tableLayout, withSyncedHeight } from '../shapes/table'
import type { TableCellRef } from '../shapes/table'

// Inline editor for ONE cell of a 'table' shape — the title, a row's name, or
// a row's data type. Positioned in screen space exactly over the cell it edits
// (cellBox is the same layout the Konva renderer draws from), so editing looks
// like typing straight into the table.
//
// Kept separate from TextEditor: that one edits a shape's single text box and
// spans the whole shape, which is the wrong surface for a table.

export function TableEditor() {
  const t = useTheme()
  const editingShapeId = useCanvasStore((s) => s.editingShapeId)
  const editingCell    = useCanvasStore((s) => s.editingCell)
  const shapes         = useCanvasStore((s) => s.shapes)
  const viewport       = useCanvasStore((s) => s.viewport)
  const updateShape    = useCanvasStore((s) => s.updateShape)
  const setEditingShapeId = useCanvasStore((s) => s.setEditingShapeId)
  const setEditingCell    = useCanvasStore((s) => s.setEditingCell)

  const ref = useRef<HTMLInputElement>(null)
  // Set while Enter/Tab hand the editor to the next cell: that swaps the input's
  // key, and the resulting blur must not be mistaken for the user clicking away
  // (which closes the editor entirely).
  const steppingRef = useRef(false)
  const shape = shapes.find((s) => s.id === editingShapeId && s.type === 'table')

  // Re-focus on every cell change too, not just on open: Enter/Tab move the
  // editor to another cell without ever unmounting this component.
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.focus()
    el.select()
  }, [editingShapeId, editingCell?.field, editingCell?.rowId])

  if (!shape || !shape.table || !editingCell) return null

  const table = shape.table
  const box = cellBox(table, shape.width, shape.height, shape.text.fontSize, editingCell)
  if (!box) return null

  const { scale, x: vx, y: vy } = viewport
  const screenX = (shape.x + shape.width / 2 + box.x) * scale + vx + SIDEBAR_W
  const screenY = (shape.y + shape.height / 2 + box.y) * scale + vy

  const currentValue =
    editingCell.field === 'title' ? shape.text.content
    : editingCell.field === 'type' ? (findRow(table, editingCell.rowId)?.dataType ?? '')
    : (findRow(table, editingCell.rowId)?.name ?? '')

  function commit(value: string) {
    if (editingCell!.field === 'title') {
      updateShape(shape!.id, { text: { content: value } })
      return
    }
    const patch = editingCell!.field === 'type' ? { dataType: value } : { name: value }
    const next = patchRow(table, editingCell!.rowId, patch)
    updateShape(shape!.id, withSyncedHeight(shape!, next))
  }

  function close() {
    setEditingCell(null)
    setEditingShapeId(null)
  }

  /** Flat, top-to-bottom list of every editable cell — what Tab/Enter walk. */
  function cellSequence(): TableCellRef[] {
    const layout = tableLayout(table, shape!.width, shape!.height, shape!.text.fontSize)
    const cells: TableCellRef[] = [{ field: 'title', rowId: null }]
    for (const s of layout.sections) {
      for (const r of s.rows) {
        cells.push({ field: 'name', rowId: r.row.id })
        if (table.showTypes) cells.push({ field: 'type', rowId: r.row.id })
      }
    }
    return cells
  }

  function step(delta: 1 | -1, value: string) {
    commit(value)
    const cells = cellSequence()
    const i = cells.findIndex((c) => c.field === editingCell!.field && c.rowId === editingCell!.rowId)
    const next = cells[i + delta]
    if (next) { steppingRef.current = true; setEditingCell(next) }
    else close()
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    e.stopPropagation()
    const value = e.currentTarget.value
    if (e.key === 'Escape') { commit(value); close() }
    else if (e.key === 'Enter') { e.preventDefault(); step(1, value) }
    else if (e.key === 'Tab')   { e.preventDefault(); step(e.shiftKey ? -1 : 1, value) }
  }

  const bg = t.mode === 'dark' ? 'rgba(0,0,0,0.55)' : 'rgba(255,255,255,0.9)'
  const fontSize = shape.text.fontSize * scale * (editingCell.field === 'type' ? 0.9 : 1)

  return (
    <input
      ref={ref}
      // Keyed by cell so moving to another one remounts with that cell's value
      // instead of keeping the previous cell's uncontrolled text.
      key={`${editingCell.field}:${editingCell.rowId}`}
      defaultValue={currentValue}
      onBlur={(e) => {
        if (steppingRef.current) { steppingRef.current = false; return }
        commit(e.target.value)
        close()
      }}
      onKeyDown={handleKeyDown}
      style={{
        position: 'fixed',
        left: screenX,
        top: screenY,
        width: box.width * scale,
        height: box.height * scale,
        transform: `rotate(${shape.rotation}deg)`,
        transformOrigin: 'center center',
        background: bg,
        border: `2px solid ${t.accent}`,
        borderRadius: 3,
        color: shape.text.color,
        fontFamily: shape.text.fontFamily + ', sans-serif',
        fontSize,
        fontWeight: editingCell.field === 'title' && shape.text.bold ? 700 : 400,
        textAlign: editingCell.field === 'title' ? 'center'
                 : editingCell.field === 'type'  ? 'right' : 'left',
        padding: '0 3px',
        boxSizing: 'border-box',
        outline: 'none', zIndex: 200, cursor: 'text',
      }}
    />
  )
}
