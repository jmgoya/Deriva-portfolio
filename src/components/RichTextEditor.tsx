import { useEffect, useRef } from 'react'
import { useCanvasStore } from '../store'
import { useTheme } from '../theme'
import { SIDEBAR_W } from './Toolbar'
import { runsToHtml, htmlToRuns, runsToPlainText } from '../utils/richText'

export function RichTextEditor() {
  const t = useTheme()
  const editingShapeId = useCanvasStore((s) => s.editingShapeId)
  const shapes         = useCanvasStore((s) => s.shapes)
  const viewport       = useCanvasStore((s) => s.viewport)
  const updateShape    = useCanvasStore((s) => s.updateShape)
  const setEditingShapeId = useCanvasStore((s) => s.setEditingShapeId)

  const ref   = useRef<HTMLDivElement>(null)
  const shape = shapes.find((s) => s.id === editingShapeId && s.type === 'text')

  useEffect(() => {
    if (!shape) return
    const el = ref.current
    if (!el) return
    el.innerHTML = runsToHtml(shape.text.runs ?? [{ text: shape.text.content }])
    el.focus()
    const range = document.createRange()
    range.selectNodeContents(el)
    range.collapse(false)
    const sel = window.getSelection()
    sel?.removeAllRanges()
    sel?.addRange(range)
  }, [editingShapeId]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!shape) return null

  const { x, y, width, height, rotation, text } = shape
  const { scale, x: vx, y: vy } = viewport

  const screenCX = (x + width  / 2) * scale + vx + SIDEBAR_W
  const screenCY = (y + height / 2) * scale + vy
  const screenW  = width  * scale
  const screenH  = height * scale
  const screenFontSize = text.fontSize * scale

  function save() {
    const el = ref.current
    if (!el) return
    const runs = htmlToRuns(el.innerHTML)
    updateShape(shape!.id, { text: { ...shape!.text, runs, content: runsToPlainText(runs) } })
    setEditingShapeId(null)
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    e.stopPropagation()
    if (e.key === 'Escape') { save(); return }
    const mod = e.ctrlKey || e.metaKey
    if (mod && e.key.toLowerCase() === 'b') { e.preventDefault(); document.execCommand('bold') }
    if (mod && e.key.toLowerCase() === 'i') { e.preventDefault(); document.execCommand('italic') }
  }

  const bg = t.mode === 'dark' ? 'rgba(0,0,0,0.2)' : 'rgba(255,255,255,0.55)'

  return (
    <div
      ref={ref}
      contentEditable
      suppressContentEditableWarning
      onBlur={save}
      onKeyDown={handleKeyDown}
      title="Ctrl+B negrita · Ctrl+I itálica"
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
        lineHeight: 1.4,
        textAlign: text.align,
        padding: 8,
        boxSizing: 'border-box',
        outline: 'none',
        overflow: 'hidden', zIndex: 200, cursor: 'text',
        whiteSpace: 'pre-wrap',
      }}
    />
  )
}
