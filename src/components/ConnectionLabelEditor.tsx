import { useEffect, useRef } from 'react'
import { useCanvasStore } from '../store'
import { useTheme } from '../theme'
import { SIDEBAR_W } from './Toolbar'
import { connectionGeometry } from '../utils/geometry'
import { connectionLabelBox, resolveConnectionLabel, LABEL_PAD_X, LABEL_PAD_Y, LABEL_LINE_HEIGHT } from '../utils/connectionLabels'

// Inline editor for a connection's label — the HTML twin of the Konva chip
// ConnectionArrow draws, positioned over the exact same box so the text doesn't
// shift when you enter or leave edit mode.

/** Stand-in used only to size the box while the label is still empty, so a
 *  brand-new label opens as a chip you can see rather than a zero-width sliver. */
const EMPTY_PLACEHOLDER = 'texto'

export function ConnectionLabelEditor() {
  const t = useTheme()
  const editingConnectionId    = useCanvasStore((s) => s.editingConnectionId)
  const connections            = useCanvasStore((s) => s.connections)
  const shapes                 = useCanvasStore((s) => s.shapes)
  const viewport               = useCanvasStore((s) => s.viewport)
  const updateConnection       = useCanvasStore((s) => s.updateConnection)
  const setEditingConnectionId = useCanvasStore((s) => s.setEditingConnectionId)
  const themeMode              = useCanvasStore((s) => s.theme)

  const ref = useRef<HTMLTextAreaElement>(null)
  const connection = connections.find((c) => c.id === editingConnectionId)

  useEffect(() => {
    if (!connection) return
    const el = ref.current
    if (!el) return
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
  }, [editingConnectionId]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!connection?.label) return null
  const from = shapes.find((s) => s.id === connection.fromShapeId)
  const to   = shapes.find((s) => s.id === connection.toShapeId)
  if (!from || !to) return null

  // resolveConnectionLabel returns null for empty content, but the editor is
  // exactly where an empty label is legitimate (it was just created) — so it
  // gets resolved against the placeholder and the real content put back.
  const resolved = resolveConnectionLabel(
    { ...connection.label, content: connection.label.content || EMPTY_PLACEHOLDER },
    themeMode,
  )
  if (!resolved) return null
  const label = { ...resolved, content: connection.label.content }

  const geometry = connectionGeometry(from, to, connection.fromAnchor, connection.toAnchor, connection.curve)
  const box = connectionLabelBox(geometry, resolved)
  if (!box) return null

  const { scale, x: vx, y: vy } = viewport
  const screenCX = box.cx * scale + vx + SIDEBAR_W
  const screenCY = box.cy * scale + vy
  const screenW  = box.width  * scale
  const screenH  = box.height * scale

  // A blank label is not a label: clearing the text drops the field entirely
  // rather than leaving an invisible empty chip on the connection forever.
  function save(value: string) {
    const content = value.trim()
    updateConnection(connection!.id, content === '' ? { label: undefined } : { label: { ...label, content: value } })
    setEditingConnectionId(null)
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    e.stopPropagation()
    if (e.key === 'Escape') save(e.currentTarget.value)
    // Edge labels are short by nature ("sí", "no", a signal name), so Enter
    // commits instead of inserting a newline. Shift+Enter still breaks a line
    // for the occasional two-line label.
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      save(e.currentTarget.value)
    }
  }

  return (
    <textarea
      ref={ref}
      defaultValue={label.content}
      placeholder={EMPTY_PLACEHOLDER}
      onBlur={(e) => save(e.target.value)}
      onKeyDown={handleKeyDown}
      style={{
        position: 'fixed',
        left: screenCX - screenW / 2,
        top:  screenCY - screenH / 2,
        width: screenW, height: screenH,
        borderRadius: 4,
        background: label.bgFill,
        border: `2px dashed ${t.accent}99`,
        color: label.color,
        fontFamily: label.fontFamily + ', sans-serif',
        fontSize: label.fontSize * scale,
        lineHeight: LABEL_LINE_HEIGHT,
        textAlign: 'center',
        padding: `${LABEL_PAD_Y * scale}px ${LABEL_PAD_X * scale}px`,
        boxSizing: 'border-box',
        resize: 'none', outline: 'none',
        overflow: 'hidden', zIndex: 200, cursor: 'text',
      }}
    />
  )
}
