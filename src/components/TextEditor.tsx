import { useEffect, useRef } from 'react'
import { useCanvasStore } from '../store'
import { useTheme } from '../theme'
import { SIDEBAR_W } from './Toolbar'
import { CONTAINER_HEADER_H, textInsetRect } from '../shapes/schema'

export function TextEditor() {
  const t = useTheme()
  const editingShapeId = useCanvasStore((s) => s.editingShapeId)
  const shapes         = useCanvasStore((s) => s.shapes)
  const viewport       = useCanvasStore((s) => s.viewport)
  const updateShape    = useCanvasStore((s) => s.updateShape)
  const setEditingShapeId = useCanvasStore((s) => s.setEditingShapeId)

  const ref   = useRef<HTMLTextAreaElement>(null)
  // 'text' has its own rich-text editor (RichTextEditor); 'table' edits one
  // cell at a time through TableEditor, not a single box over the whole shape.
  const shape = shapes.find((s) => s.id === editingShapeId && s.type !== 'text' && s.type !== 'table')

  useEffect(() => {
    if (!shape) return
    const el = ref.current
    if (!el) return
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
  }, [editingShapeId]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!shape) return null

  const { x, y, width, rotation, text } = shape
  const { scale, x: vx, y: vy } = viewport

  // Containers only expose their header strip for editing (the title) — the
  // body stays reserved for hosting members, never a text-edit surface.
  const isContainer = shape.type === 'container'
  // Same inset the rendered text uses (ShapeNode) for a polygon shape — so the
  // edit box matches what's actually visible once you click away, instead of
  // spanning the full bounding box and then snapping smaller on blur.
  const inset       = textInsetRect(shape.type, width, shape.height)
  const editWidth   = isContainer ? width : inset.width
  const editHeight  = isContainer ? CONTAINER_HEADER_H(shape.height, text.fontSize) : inset.height
  const editCenterX = isContainer ? 0 : inset.x + inset.width / 2
  const editCenterY = isContainer ? -(shape.height - editHeight) / 2 : inset.y + inset.height / 2

  const screenCX = (x + width / 2 + editCenterX) * scale + vx + SIDEBAR_W
  const screenCY = (y + shape.height / 2 + editCenterY) * scale + vy
  const screenW  = editWidth  * scale
  const screenH  = editHeight * scale
  const screenFontSize = text.fontSize * scale

  const lines       = text.content.split('\n').length
  const textBlockH  = lines * screenFontSize * 1.4
  const MIN_PAD     = 8
  const paddingTop  = isContainer ? Math.max(MIN_PAD, (screenH - screenFontSize * 1.4) / 2)
                    : text.verticalAlign === 'top'    ? MIN_PAD
                    : text.verticalAlign === 'bottom' ? Math.max(MIN_PAD, screenH - textBlockH - MIN_PAD)
                    : Math.max(MIN_PAD, (screenH - textBlockH) / 2)

  function save(value: string) {
    updateShape(shape!.id, { text: { ...shape!.text, content: value } })
    setEditingShapeId(null)
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    e.stopPropagation()
    if (e.key === 'Escape') save(e.currentTarget.value)
  }

  const bg = t.mode === 'dark' ? 'rgba(0,0,0,0.2)' : 'rgba(255,255,255,0.55)'

  return (
    <textarea
      ref={ref}
      defaultValue={text.content}
      onBlur={(e) => save(e.target.value)}
      onKeyDown={handleKeyDown}
      style={{
        position: 'fixed',
        left: screenCX - screenW / 2,
        top:  screenCY - screenH / 2,
        width: screenW, height: screenH,
        borderRadius: 4,
        transform: `rotate(${rotation}deg)`,
        transformOrigin: 'center center',
        background: bg,
        border: `2px dashed ${t.accent}99`,
        color: text.color,
        fontFamily: text.fontFamily + ', sans-serif',
        fontSize: screenFontSize,
        fontWeight: text.bold ? 700 : 400,
        fontStyle: text.italic ? 'italic' : 'normal',
        lineHeight: 1.4,
        textAlign: text.align,
        paddingTop, paddingBottom: 0,
        paddingLeft: screenW * 0.08,
        paddingRight: screenW * 0.08,
        boxSizing: 'border-box',
        resize: 'none', outline: 'none',
        overflow: 'hidden', zIndex: 200, cursor: 'text',
      }}
    />
  )
}
