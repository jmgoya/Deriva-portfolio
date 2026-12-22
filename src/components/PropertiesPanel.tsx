import { useState, useRef, useEffect, useLayoutEffect } from 'react'
import { createPortal } from 'react-dom'
import { useCanvasStore } from '../store'
import { useTheme } from '../theme'
import { parseRgba, toHex, fromHex, toRgba } from '../utils/color'
import { removeStorageImages, imagePaths } from '../utils/storage'
import { shapesBoundingBox } from '../utils/geometry'
import { getSharedValue, MIXED, type Shared } from '../utils/shared'
import { SHAPE_GEOMETRY } from '../shapes/schema'
import { ShapeIcon } from '../shapes/ShapeIcon'
import { connectionEndMarker, endMarkerPatch } from '../utils/connectionMarkers'
import { defaultConnectionLabel, resolveConnectionLabel, DEFAULT_LABEL_FONT_SIZE } from '../utils/connectionLabels'
import {
  addRow, buildTableData, moveRow, nextKeyMark, patchRow, removeRow, withSyncedHeight,
  TABLE_TITLE_DEFAULT,
} from '../shapes/table'
import type { Shape, Connection, ConnectionLabel, StrokeStyle, ShapeType, StrokeProps, TextProps, TextAlign, TextVerticalAlign, ShapePatch, EndMarker, TableData, TableVariant } from '../types'

// Catálogo de tipografías. Todas son de uso libre (OFL / Apache 2.0) y se
// cargan desde fontsource en main.tsx — agregar una acá exige el import allá.
// `group` sólo ordena y titula el desplegable.
export const FONTS = [
  { name: 'Inter',              family: 'Inter, sans-serif',              group: 'Sans serif' },
  { name: 'Lato',               family: 'Lato, sans-serif',               group: 'Sans serif' },
  { name: 'Open Sans',          family: '"Open Sans", sans-serif',        group: 'Sans serif' },
  { name: 'Roboto',             family: 'Roboto, sans-serif',             group: 'Sans serif' },
  { name: 'Oswald',             family: 'Oswald, sans-serif',             group: 'Sans serif' },
  { name: 'Playfair Display',   family: '"Playfair Display", serif',      group: 'Formales' },
  { name: 'Merriweather',       family: 'Merriweather, serif',            group: 'Formales' },
  { name: 'Libre Baskerville',  family: '"Libre Baskerville", serif',     group: 'Formales' },
  { name: 'Lora',               family: 'Lora, serif',                    group: 'Formales' },
  { name: 'Cormorant Garamond', family: '"Cormorant Garamond", serif',    group: 'Formales' },
  { name: 'Great Vibes',        family: '"Great Vibes", cursive',         group: 'Cursivas' },
  { name: 'Pacifico',           family: 'Pacifico, cursive',              group: 'Cursivas' },
  { name: 'Dancing Script',     family: '"Dancing Script", cursive',      group: 'Cursivas' },
  { name: 'Caveat',             family: 'Caveat, cursive',                group: 'Manuscritas' },
  { name: 'Indie Flower',       family: '"Indie Flower", cursive',        group: 'Manuscritas' },
  { name: 'Architects Daughter', family: '"Architects Daughter", cursive', group: 'Manuscritas' },
  { name: 'Patrick Hand',       family: '"Patrick Hand", cursive',        group: 'Manuscritas' },
  { name: 'Comic Neue',         family: '"Comic Neue", cursive',          group: 'Manuscritas' },
  { name: 'Space Mono',         family: '"Space Mono", monospace',        group: 'Monoespaciadas' },
  { name: 'Roboto Mono',        family: '"Roboto Mono", monospace',       group: 'Monoespaciadas' },
]

const FONT_GROUPS: { group: string; fonts: typeof FONTS }[] =
  FONTS.reduce((acc, f) => {
    const last = acc[acc.length - 1]
    if (last && last.group === f.group) last.fonts.push(f)
    else acc.push({ group: f.group, fonts: [f] })
    return acc
  }, [] as { group: string; fonts: typeof FONTS }[])

const SIDEBAR_W = 56
const PANEL_H = 58

// El panel y sus desplegables se centran sobre la forma seleccionada, así que
// con la forma cerca de un borde la caja se sale de la ventana y queda con
// controles inalcanzables. Este hook mide la caja ya renderizada y la corre
// hacia adentro con la propiedad CSS `translate` (independiente del `transform`
// que ya usan para centrarse), en un useLayoutEffect: se aplica antes del
// pintado, sin parpadeo, y sin tocar la posición normal en el caso común.
function useClampToViewport<T extends HTMLElement>(active: boolean, margin = 12) {
  const ref = useRef<T>(null)

  useLayoutEffect(() => {
    const el = ref.current
    if (!active || !el) return

    const clamp = () => {
      // Medir SIEMPRE desde la posición sin corregir. Sin esto el efecto no es
      // idempotente: al correr de nuevo (cualquier re-render del panel) mediría
      // la caja ya corrida, concluiría que no hace falta corrección y borraría
      // la anterior, devolviendo el popover afuera de la pantalla.
      el.style.translate = ''
      const r = el.getBoundingClientRect()
      let dx = 0
      if (r.left < margin) dx = margin - r.left
      else if (r.right > window.innerWidth - margin) dx = Math.min(0, window.innerWidth - margin - r.right)
      let dy = 0
      if (r.top < margin) dy = margin - r.top
      else if (r.bottom > window.innerHeight - margin) dy = Math.min(0, window.innerHeight - margin - r.bottom)
      if (dx || dy) el.style.translate = `${dx}px ${dy}px`
    }

    clamp()
    // Al cambiar el tamaño de la ventana la corrección anterior deja de servir.
    window.addEventListener('resize', clamp)
    return () => window.removeEventListener('resize', clamp)
  })

  return ref
}

export function PropertiesPanel() {
  const t = useTheme()
  const selectedShapeIds     = useCanvasStore((s) => s.selectedShapeIds)
  const selectedConnectionId = useCanvasStore((s) => s.selectedConnectionId)
  const shapes               = useCanvasStore((s) => s.shapes)
  const connections          = useCanvasStore((s) => s.connections)
  const viewport             = useCanvasStore((s) => s.viewport)
  const updateShape          = useCanvasStore((s) => s.updateShape)
  const updateShapes         = useCanvasStore((s) => s.updateShapes)
  const updateConnection     = useCanvasStore((s) => s.updateConnection)
  const removeShapes         = useCanvasStore((s) => s.removeShapes)
  const removeConnection     = useCanvasStore((s) => s.removeConnection)
  const setSelectedConnectionId = useCanvasStore((s) => s.setSelectedConnectionId)
  const bringToFront         = useCanvasStore((s) => s.bringToFront)
  const sendToBack           = useCanvasStore((s) => s.sendToBack)
  const bringForward         = useCanvasStore((s) => s.bringForward)
  const sendBackward         = useCanvasStore((s) => s.sendBackward)

  const panelOpen = useCanvasStore((s) => s.panelOpen)
  const readOnly  = useCanvasStore((s) => s.boardRole) === 'viewer'

  const selectedShapes = shapes.filter((s) => selectedShapeIds.includes(s.id))
  const connection     = connections.find((c) => c.id === selectedConnectionId)

  const shouldRender = panelOpen && (selectedShapes.length > 0 || !!connection) && !readOnly
  const panelRef = useClampToViewport<HTMLDivElement>(shouldRender)

  if (!shouldRender) return null

  const { scale, x: vx, y: vy } = viewport
  let screenCX: number, screenTop: number, screenBottom: number

  if (selectedShapes.length > 0) {
    // Bounding box of the whole selection — collapses to the single shape's
    // own box when there's just one, so this covers both cases identically.
    const box = shapesBoundingBox(selectedShapes)!
    screenCX     = ((box.minX + box.maxX) / 2) * scale + vx + SIDEBAR_W
    screenTop    = box.minY * scale + vy
    screenBottom = box.maxY * scale + vy
  } else {
    const from = shapes.find((s) => s.id === connection!.fromShapeId)
    const to   = shapes.find((s) => s.id === connection!.toShapeId)
    if (!from || !to) return null
    const midCX = ((from.x + from.width / 2) + (to.x + to.width / 2)) / 2
    screenCX    = midCX * scale + vx + SIDEBAR_W
    screenTop   = Math.min(from.y, to.y) * scale + vy
    screenBottom = screenTop + 12
  }

  const MARGIN = 16
  // Default: panel sits BELOW the shape — clear of the corner rotation handles.
  // Fall back to above only when there's not enough room below.
  const showAbove = screenBottom + MARGIN + PANEL_H > window.innerHeight - 8
  const panelTop  = Math.max(8, showAbove
    ? screenTop  - PANEL_H - MARGIN
    : screenBottom + MARGIN)

  async function handleDelete() {
    if (selectedShapes.length > 0) {
      await removeStorageImages(imagePaths(selectedShapes))
      removeShapes(selectedShapes.map((s) => s.id))
    }
    if (connection) {
      removeConnection(connection.id)
      setSelectedConnectionId(null)
    }
  }

  // Single shape → updateShape (unchanged path); 2+ → updateShapes applies the
  // same patch to all of them in one store update (one debounced save, see store).
  function applyPatch(patch: ShapePatch) {
    if (selectedShapes.length === 1) updateShape(selectedShapes[0].id, patch)
    else if (selectedShapes.length > 1) updateShapes(selectedShapes.map((s) => s.id), patch)
  }

  return (
    <div ref={panelRef} style={{
      position: 'fixed',
      top: panelTop,
      left: screenCX,
      transform: 'translateX(-50%)',
      zIndex: 200,
      background: t.surfaceBg,
      backdropFilter: 'blur(20px)',
      border: `1px solid ${t.surfaceBorder}`,
      borderRadius: 11,
      boxShadow: t.panelShadow,
      display: 'flex', alignItems: 'center',
      padding: '0 6px',
      height: PANEL_H,
      gap: 2,
      fontFamily: 'Inter, sans-serif',
      userSelect: 'none',
      whiteSpace: 'nowrap',
    }}>
      {selectedShapes.length > 0 && (
        <>
          <ShapeControls shapes={selectedShapes} update={applyPatch} />
          {selectedShapes.length === 1 && (
            <>
              <Sep />
              <OrderControls
                onSendToBack={() => sendToBack(selectedShapes[0].id)}
                onSendBackward={() => sendBackward(selectedShapes[0].id)}
                onBringForward={() => bringForward(selectedShapes[0].id)}
                onBringToFront={() => bringToFront(selectedShapes[0].id)}
              />
            </>
          )}
        </>
      )}
      {connection && (
        <ConnectionControls connection={connection} update={(p) => updateConnection(connection.id, p)} />
      )}
      <Sep />
      <PanelBtn title="Eliminar (Supr)" onClick={handleDelete} red>
        <TrashIcon />
      </PanelBtn>
    </div>
  )
}

// ─── Shape type picker ─────────────────────────────────────────────────────────

// Order is UI-only (picker display order); labels come from shapes/schema.ts,
// the single source of truth also used for rendering and border/anchor math.
const SHAPE_OPTION_TYPES: ShapeType[] = [
  'rectangle', 'rounded-rect', 'diamond', 'parallelogram', 'triangle', 'hexagon', 'note', 'text',
  'uml-actor', 'uml-note',
]
const SHAPE_OPTIONS: { type: ShapeType; label: string }[] =
  SHAPE_OPTION_TYPES.map((type) => ({ type, label: SHAPE_GEOMETRY[type].label }))

function ShapeTypePicker({ value, onChange }: {
  value: Shared<ShapeType>; onChange: (t: ShapeType) => void
}) {
  const t = useTheme()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const mixed = value === MIXED
  const current = mixed ? null : (SHAPE_OPTIONS.find((o) => o.type === value) ?? SHAPE_OPTIONS[0])

  useEffect(() => {
    if (!open) return
    const h = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [open])

  return (
    <div ref={ref} style={{ position: 'relative', flexShrink: 0 }}>
      <button
        title={current ? current.label : 'Forma — múltiples valores'}
        onClick={() => setOpen((o) => !o)}
        style={{
          display: 'flex', alignItems: 'center', gap: 8,
          padding: '6px 10px 6px 12px', height: 40,
          background: open ? t.accentBg : t.inputBg,
          border: `1px ${mixed ? 'dashed' : 'solid'} ${open ? t.accent : t.inputBorder}`,
          borderRadius: 8, color: open ? t.accentText : t.textPrimary,
          cursor: 'pointer', whiteSpace: 'nowrap',
        }}
      >
        {current ? <ShapeIcon type={current.type} size={27} /> : <MixedGlyph size={27} />}
        <span style={{ fontSize: 14, maxWidth: 88, overflow: 'hidden', textOverflow: 'ellipsis', fontFamily: 'Inter, sans-serif' }}>
          {current ? current.label : 'Mixto'}
        </span>
        <span style={{ opacity: 0.45, fontSize: 11, flexShrink: 0 }}>▾</span>
      </button>
      {open && (
        <div style={{
          position: 'absolute', top: 'calc(100% + 4px)', left: 0,
          background: t.popoverBg,
          border: `1px solid ${t.popoverBorder}`,
          borderRadius: 11, overflow: 'hidden', zIndex: 300,
          boxShadow: t.panelShadow, minWidth: 200,
        }}>
          {SHAPE_OPTIONS.map((opt) => (
            <button
              key={opt.type}
              onClick={() => { onChange(opt.type); setOpen(false) }}
              style={{
                display: 'flex', alignItems: 'center', gap: 11,
                width: '100%', padding: '12px 20px', border: 'none',
                background: opt.type === value ? t.accentBg : 'transparent',
                color: opt.type === value ? t.accentText : t.popoverText,
                fontFamily: 'Inter, sans-serif', fontSize: 15.5,
                cursor: 'pointer', textAlign: 'left', whiteSpace: 'nowrap',
              }}
            >
              <ShapeIcon type={opt.type} size={24} />
              {opt.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// ─── Shape controls — shapes is 1+ (single selection or multi-select) ──────────

function ShapeControls({ shapes, update }: {
  shapes: Shape[]; update: (p: ShapePatch) => void
}) {
  // Type-picker and fill don't apply to images (they show a picture, not a
  // solid fill, and can't be turned into another shape type) — same rule as
  // the existing single-image selection, extended to "any image in the set".
  const hasImage = shapes.some((s) => s.type === 'image')
  // Same reasoning for tables: turning one into a rectangle would throw away
  // its rows, and turning a rectangle into a table has no rows to show. The
  // variant switch (Clase / Interfaz / Tabla MR) lives in TableControls instead.
  const hasTable = shapes.some((s) => s.type === 'table')
  const singleTable = shapes.length === 1 && shapes[0].type === 'table' && shapes[0].table ? shapes[0] : null
  return (
    <>
      {singleTable && (
        <>
          <TableControls shape={singleTable} update={update} />
          <Sep />
        </>
      )}
      {!hasImage && !hasTable && (
        <>
          <ShapeTypePicker value={getSharedValue(shapes, 'type')} onChange={(t) => update({
            type: t,
            // Actor's label reads best under the "feet" rather than centered over the icon
            ...(t === 'uml-actor' ? { text: { verticalAlign: 'bottom' } } : {}),
          })} />
          <Sep />
        </>
      )}
      {/* Tables keep the fill swatch (it colors their body) — only the
          type picker above is off-limits for them. */}
      {!hasImage && (
        <>
          <ColorSwatch title="Relleno"
            value={getSharedValue(shapes, 'fill')}
            onChange={(v) => update({ fill: v })} />
          <Sep />
        </>
      )}
      <StrokeControls title="Borde" icon={<BorderIcon />}
        strokes={shapes.map((s) => s.stroke)} minWidth={0}
        onChange={(p) => update({ stroke: p })} />
      <Sep />
      <TextControls texts={shapes.map((s) => s.text)}
        onChange={(p) => update({ text: p })} />
    </>
  )
}

// ─── Table controls (single 'table' selection) ────────────────────────────────

const TABLE_VARIANTS: { value: TableVariant; label: string }[] = [
  { value: 'uml-class',     label: 'Clase UML' },
  { value: 'uml-interface', label: 'Interfaz UML' },
  { value: 'mr-table',      label: 'Tabla MR' },
]

const SECTION_LABEL_BY_VARIANT: Record<TableVariant, string[]> = {
  'uml-class':     ['Atributos', 'Métodos'],
  'uml-interface': ['Métodos'],
  'mr-table':      ['Columnas'],
}

/** Row add/remove/reorder + PK/FK marking. Cell TEXT is edited on the canvas
 *  (double-click a cell, see TableEditor) — this panel is for structure. */
function TableControls({ shape, update }: {
  shape: Shape; update: (p: ShapePatch) => void
}) {
  const t = useTheme()
  const table = shape.table!

  /** Every table edit resizes the shape to fit its new content — see withSyncedHeight. */
  function setTable(next: TableData) {
    update(withSyncedHeight(shape, next))
  }

  function switchVariant(variant: TableVariant) {
    if (variant === table.variant) return
    // Keep whatever the user already typed: only the column layout, the
    // stereotype and the section split come from the new variant, and existing
    // rows are poured into its first section.
    const fresh = buildTableData(variant)
    const existing = table.sections.flatMap((s) => s.rows)
    const sections = fresh.sections.map((s, i) => (i === 0 ? { ...s, rows: existing } : { ...s, rows: [] }))
    update({
      ...withSyncedHeight(shape, { ...fresh, sections }),
      ...(shape.text.content ? {} : { text: { content: TABLE_TITLE_DEFAULT[variant] } }),
    })
  }

  const rowBtn: React.CSSProperties = {
    width: 24, height: 24, borderRadius: 6, flexShrink: 0,
    background: 'transparent', border: `1px solid ${t.inputBorder}`,
    color: t.textSecondary, cursor: 'pointer', fontSize: 12, lineHeight: 1,
    display: 'flex', alignItems: 'center', justifyContent: 'center',
  }

  return (
    <DropdownBtn title="Filas de la tabla" icon={<TableRowsIcon />}>
      <div style={{
        display: 'flex', flexDirection: 'column', gap: 10,
        minWidth: 300, maxHeight: '52vh', overflowY: 'auto',
      }}>
        <div style={{ display: 'flex', gap: 6 }}>
          {TABLE_VARIANTS.map((v) => (
            <button key={v.value} onClick={() => switchVariant(v.value)} style={{
              flex: 1, padding: '6px 8px', borderRadius: 7, cursor: 'pointer',
              fontFamily: 'Inter, sans-serif', fontSize: 11.5, fontWeight: 600,
              background: v.value === table.variant ? t.accentBg : 'transparent',
              border: `1px solid ${v.value === table.variant ? t.accent : t.inputBorder}`,
              color: v.value === table.variant ? t.accentText : t.textSecondary,
            }}>{v.label}</button>
          ))}
        </div>

        {table.sections.map((section, si) => (
          <div key={section.id} style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            <span style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: 0.4, color: t.textMuted }}>
              {(SECTION_LABEL_BY_VARIANT[table.variant][si] ?? `Sección ${si + 1}`).toUpperCase()}
            </span>
            {section.rows.map((row) => (
              <div key={row.id} style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                {table.showKeys && (
                  <button
                    title="Marcar como PK / FK (clic para alternar)"
                    onClick={() => setTable(patchRow(table, row.id, { key: nextKeyMark(row.key) }))}
                    style={{
                      ...rowBtn, width: 50, fontSize: 10, fontWeight: 700,
                      color: row.key && row.key !== 'none' ? 'rgba(250,204,21,1)' : t.textMuted,
                    }}>
                    {row.key && row.key !== 'none' ? row.key : '—'}
                  </button>
                )}
                <input
                  value={row.name}
                  placeholder="nombre"
                  onChange={(e) => setTable(patchRow(table, row.id, { name: e.target.value }))}
                  onKeyDown={(e) => e.stopPropagation()}
                  style={{
                    flex: 1, minWidth: 60, height: 24, padding: '0 6px', borderRadius: 6,
                    background: t.inputBg, border: `1px solid ${t.inputBorder}`,
                    color: t.textPrimary, fontFamily: 'Inter, sans-serif', fontSize: 12, outline: 'none',
                  }} />
                {table.showTypes && (
                  <input
                    value={row.dataType ?? ''}
                    placeholder="tipo"
                    onChange={(e) => setTable(patchRow(table, row.id, { dataType: e.target.value }))}
                    onKeyDown={(e) => e.stopPropagation()}
                    style={{
                      width: 84, height: 24, padding: '0 6px', borderRadius: 6,
                      background: t.inputBg, border: `1px solid ${t.inputBorder}`,
                      color: t.textPrimary, fontFamily: 'Inter, sans-serif', fontSize: 12, outline: 'none',
                    }} />
                )}
                <button style={rowBtn} title="Subir"  onClick={() => setTable(moveRow(table, row.id, -1))}>↑</button>
                <button style={rowBtn} title="Bajar"  onClick={() => setTable(moveRow(table, row.id, 1))}>↓</button>
                <button style={{ ...rowBtn, color: 'rgba(248,113,113,0.85)' }}
                  title="Eliminar fila" onClick={() => setTable(removeRow(table, row.id))}>✕</button>
              </div>
            ))}
            <button
              onClick={() => setTable(addRow(table, section.id))}
              style={{
                alignSelf: 'flex-start', padding: '4px 10px', borderRadius: 6,
                background: 'transparent', border: `1px dashed ${t.inputBorder}`,
                color: t.textSecondary, cursor: 'pointer',
                fontFamily: 'Inter, sans-serif', fontSize: 11.5,
              }}>+ Fila</button>
          </div>
        ))}

        <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 11.5, color: t.textSecondary }}>
          <input type="checkbox" checked={table.showTypes}
            onChange={(e) => setTable({ ...table, showTypes: e.target.checked })} />
          Columna de tipo de dato
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 11.5, color: t.textSecondary }}>
          <input type="checkbox" checked={table.showKeys}
            onChange={(e) => setTable({ ...table, showKeys: e.target.checked })} />
          Columna PK / FK
        </label>
      </div>
    </DropdownBtn>
  )
}

// ─── Connection controls ───────────────────────────────────────────────────────

function ConnectionControls({ connection, update }: {
  connection: Connection; update: (p: Partial<Connection>) => void
}) {
  return (
    <>
      <StrokeControls title="Línea" icon={<LineIcon />}
        strokes={[connection.style]} minWidth={1}
        onChange={(p) => update({ style: { ...connection.style, ...p } })} />
      <Sep />
      <EndMarkerControls
        value={connectionEndMarker(connection)}
        onChange={(m) => update(endMarkerPatch(m))} />
      <Sep />
      <LabelControls connection={connection} update={update} />
    </>
  )
}

// ─── Connection label ("sí" / "no" / nombre de la señal) ──────────────────────

function LabelControls({ connection, update }: {
  connection: Connection; update: (p: Partial<Connection>) => void
}) {
  const t = useTheme()
  const themeMode = useCanvasStore((s) => s.theme)
  const setEditingConnectionId = useCanvasStore((s) => s.setEditingConnectionId)
  const label = connection.label

  // Every control below edits an existing label, so the dropdown materializes
  // one on first open rather than making the user find a separate "add" step.
  // Resolving first also heals a partial label (one imported with just a
  // `content`) into a complete one the moment you touch any of its controls.
  const ensure = (): ConnectionLabel =>
    resolveConnectionLabel(label, themeMode) ?? { ...defaultConnectionLabel(themeMode), content: label?.content ?? '' }
  const patch = (p: Partial<ConnectionLabel>) => update({ label: { ...ensure(), ...p } })

  return (
    <DropdownBtn title={label ? `Etiqueta — ${label.content || 'vacía'}` : 'Etiqueta'} icon={<LabelIcon />}>
      <input
        type="text"
        autoFocus
        value={label?.content ?? ''}
        placeholder="sí / no / nombre"
        onChange={(e) => patch({ content: e.target.value })}
        onKeyDown={(e) => e.stopPropagation()}
        style={{
          width: 150, height: 34, padding: '0 9px',
          background: t.inputBg, border: `1px solid ${t.inputBorder}`,
          borderRadius: 7, color: t.textPrimary, fontSize: 13, outline: 'none',
        }}
      />
      <ColorSwatch title="Color del texto"
        value={label?.color ?? defaultConnectionLabel(themeMode).color}
        onChange={(v) => patch({ color: v })} />
      <ColorSwatch title="Fondo de la etiqueta"
        value={label?.bgFill ?? defaultConnectionLabel(themeMode).bgFill}
        onChange={(v) => patch({ bgFill: v })} />
      <CompactNum title="Tamaño"
        value={label?.fontSize ?? DEFAULT_LABEL_FONT_SIZE} min={6} max={96}
        onChange={(v) => patch({ fontSize: v })} />
      <PanelBtn title="Editar sobre el lienzo"
        onClick={() => { if (!label) update({ label: defaultConnectionLabel(themeMode) }); setEditingConnectionId(connection.id) }}>
        <PencilIcon />
      </PanelBtn>
      {label && (
        <PanelBtn title="Quitar etiqueta" red onClick={() => update({ label: undefined })}>
          <TrashIcon />
        </PanelBtn>
      )}
    </DropdownBtn>
  )
}

// ─── End-marker picker: none / arrow / crow's foot ────────────────────────────

// The crow's foot ("patitas") marks the many-side of a relational-model
// cardinality, so MR diagrams need all three, not the old on/off arrowhead.
const END_MARKER_OPTIONS: { value: EndMarker; label: string; icon: React.ReactNode }[] = [
  { value: 'none',  label: 'Sin terminación', icon: <NoMarkerIcon /> },
  { value: 'arrow', label: 'Flecha',          icon: <ArrowHeadIcon /> },
  { value: 'crow',  label: 'Patitas (cardinalidad)', icon: <CrowFootIcon /> },
]

function EndMarkerControls({ value, onChange }: {
  value: EndMarker; onChange: (m: EndMarker) => void
}) {
  const current = END_MARKER_OPTIONS.find((o) => o.value === value) ?? END_MARKER_OPTIONS[0]
  return (
    <DropdownBtn title={`Terminación — ${current.label}`} icon={current.icon}>
      {END_MARKER_OPTIONS.map((opt) => (
        <PanelBtn key={opt.value} title={opt.label}
          onClick={() => onChange(opt.value)} active={opt.value === value}>
          {opt.icon}
        </PanelBtn>
      ))}
    </DropdownBtn>
  )
}

// ─── Order controls (dropdown) ─────────────────────────────────────────────────

function OrderControls({ onSendToBack, onSendBackward, onBringForward, onBringToFront }: {
  onSendToBack: () => void; onSendBackward: () => void
  onBringForward: () => void; onBringToFront: () => void
}) {
  return (
    <DropdownBtn title="Orden" icon={<OrderIcon />}>
      <PanelBtn title="Al fondo" onClick={onSendToBack}><ZOrderIcon d="M2 10h10M2 6h6M9 2l3 3-3 3" /></PanelBtn>
      <PanelBtn title="Un nivel atrás" onClick={onSendBackward}><ZOrderIcon d="M2 9h8M2 5h4M10 2l3 4-3 4" /></PanelBtn>
      <PanelBtn title="Un nivel adelante" onClick={onBringForward}><ZOrderIcon d="M2 9h8M2 5h4M4 2l-3 4 3 4" /></PanelBtn>
      <PanelBtn title="Al frente" onClick={onBringToFront}><ZOrderIcon d="M2 10h10M8 6h4M5 2l3 3-3 3" /></PanelBtn>
    </DropdownBtn>
  )
}

// ─── Stroke controls (dropdown: color + width + style) — 1+ strokes ───────────

function StrokeControls({ title, icon, strokes, minWidth, onChange }: {
  title: string; icon: React.ReactNode; strokes: StrokeProps[]; minWidth: number
  onChange: (p: Partial<StrokeProps>) => void
}) {
  return (
    <DropdownBtn title={title} icon={icon}>
      <ColorSwatch title={title === 'Línea' ? 'Color de línea' : 'Color de borde'}
        value={getSharedValue(strokes, 'color')}
        onChange={(v) => onChange({ color: v })} />
      <CompactNum title="Grosor"
        value={getSharedValue(strokes, 'width')} min={minWidth} max={20}
        onChange={(v) => onChange({ width: v })} />
      <StyleBtns
        value={getSharedValue(strokes, 'style')}
        onChange={(v) => onChange({ style: v })} />
    </DropdownBtn>
  )
}

// ─── Text controls (dropdown: color + font + size + align + rotation) — 1+ texts

function TextControls({ texts, onChange }: {
  texts: TextProps[]; onChange: (p: Partial<TextProps>) => void
}) {
  return (
    <DropdownBtn title="Texto" icon={<TextIcon />}>
      <ColorSwatch title="Color de texto"
        value={getSharedValue(texts, 'color')}
        onChange={(v) => onChange({ color: v })} />
      <FontBtn
        value={getSharedValue(texts, 'fontFamily')}
        onChange={(v) => onChange({ fontFamily: v })} />
      <CompactNum title="Tamaño de texto"
        value={getSharedValue(texts, 'fontSize')} min={6} max={240}
        onChange={(v) => onChange({ fontSize: v })} />
      <BoldItalicBtns
        bold={getSharedValue(texts, 'bold')} italic={getSharedValue(texts, 'italic')}
        onChange={(p) => onChange(p)} />
      <AlignBtns
        value={getSharedValue(texts, 'align')}
        onChange={(v) => onChange({ align: v })} />
      <VAlignBtns
        value={getSharedValue(texts, 'verticalAlign')}
        onChange={(v) => onChange({ verticalAlign: v })} />
      <RotSlider
        value={getSharedValue(texts, 'rotation')}
        onChange={(v) => onChange({ rotation: v })} />
    </DropdownBtn>
  )
}

// ─── Primitives ────────────────────────────────────────────────────────────────

function ColorSwatch({ value, onChange, title }: {
  value: Shared<string>; onChange: (v: string) => void; title?: string
}) {
  const t = useTheme()
  const [open, setOpen] = useState(false)
  const mixed = value === MIXED
  // Editing a mixed color starts from opaque white — any change from here still
  // applies to the whole selection uniformly, this is just the starting point.
  const { r, g, b, a } = parseRgba(mixed ? 'rgba(255,255,255,1)' : value)
  const ref = useRef<HTMLDivElement>(null)
  const popRef = useClampToViewport<HTMLDivElement>(open)

  useEffect(() => {
    if (!open) return
    const h = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [open])

  return (
    <div ref={ref} style={{ position: 'relative', flexShrink: 0 }}>
      <button title={mixed ? `${title ?? 'Color'} — múltiples valores` : title} onClick={() => setOpen((o) => !o)} style={{
        width: 36, height: 36, borderRadius: 8,
        background: mixed
          ? `repeating-linear-gradient(45deg, ${t.inputBg}, ${t.inputBg} 5px, ${t.divider} 5px, ${t.divider} 10px)`
          : value,
        border: open ? `2px solid ${t.accent}` : `2px ${mixed ? 'dashed' : 'solid'} ${t.divider}`,
        cursor: 'pointer', padding: 0, flexShrink: 0,
      }} />
      {open && (
        <div ref={popRef} style={{
          position: 'absolute', top: 'calc(100% + 6px)', left: '50%',
          transform: 'translateX(-50%)',
          background: t.popoverBg,
          border: `1px solid ${t.popoverBorder}`,
          borderRadius: 12, padding: '15px 17px', zIndex: 300,
          display: 'flex', flexDirection: 'column', gap: 11,
          boxShadow: t.panelShadow, width: 216,
        }}>
          <input type="color" value={toHex(r, g, b)}
            onChange={(e) => {
              const { r: nr, g: ng, b: nb } = fromHex(e.target.value)
              onChange(toRgba(nr, ng, nb, a))
            }}
            style={{ width: '100%', height: 42, border: 'none', borderRadius: 8, cursor: 'pointer', padding: 0, background: 'transparent' }}
          />
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <span style={{ fontSize: 12.5, color: t.textMuted, width: 14 }}>α</span>
            <input type="range" min={0} max={1} step={0.01} value={a}
              onChange={(e) => onChange(toRgba(r, g, b, +e.target.value))}
              style={{ flex: 1, height: 20, accentColor: t.accent }}
            />
            <span style={{ fontSize: 12.5, color: t.textMuted, width: 36, textAlign: 'right' }}>
              {Math.round(a * 100)}%
            </span>
          </div>
        </div>
      )}
    </div>
  )
}

function CompactNum({ value, min, max, onChange, title }: {
  value: Shared<number>; min: number; max: number; onChange: (v: number) => void; title?: string
}) {
  const t = useTheme()
  const mixed = value === MIXED
  // While the field has focus we track the raw text locally instead of reading
  // straight from `value`. Otherwise every keystroke round-trips through the
  // store (which re-renders the canvas), and if that round-trip is slow the
  // input's controlled `value` can lag behind what was just typed, eating
  // keystrokes typed while the user pauses mid-number.
  const [draft, setDraft] = useState<string | null>(null)
  const shown = draft !== null ? draft : (mixed ? '' : String(value))

  const commit = () => {
    if (draft !== null && draft !== '') {
      const v = +draft
      if (!isNaN(v)) onChange(Math.max(min, Math.min(max, v)))
    }
    setDraft(null)
  }

  return (
    <input type="number" value={shown} min={min} max={max} title={title}
      placeholder={mixed ? 'Mixto' : undefined}
      onChange={(e) => {
        setDraft(e.target.value)
        if (e.target.value === '') return // field cleared by the user, not yet a value to apply
        const v = +e.target.value
        // Only push live updates while the typed value is already valid — this keeps
        // the canvas preview responsive without clamping/overwriting a value that's
        // still mid-edit (e.g. "2" before the user finishes typing "20").
        if (!isNaN(v) && v >= min && v <= max) onChange(v)
      }}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
      style={{
        width: 56, height: 36, background: t.inputBg,
        border: `1px ${mixed ? 'dashed' : 'solid'} ${t.inputBorder}`, borderRadius: 7,
        color: t.textPrimary, fontSize: 15,
        padding: '5px 7px', outline: 'none', textAlign: 'center',
        fontFamily: 'Inter, sans-serif',
      }}
    />
  )
}

const STROKE_OPTS: { v: StrokeStyle; label: string; title: string }[] = [
  { v: 'solid',  label: '—', title: 'Sólido' },
  { v: 'dashed', label: '╌', title: 'Guiones' },
  { v: 'dotted', label: '·', title: 'Puntos' },
]

function StyleBtns({ value, onChange }: { value: Shared<StrokeStyle>; onChange: (v: StrokeStyle) => void }) {
  const t = useTheme()
  return (
    <div style={{ display: 'flex', gap: 2 }}>
      {STROKE_OPTS.map((o) => (
        <button key={o.v} title={o.title} onClick={() => onChange(o.v)} style={{
          width: 34, height: 34, display: 'flex', alignItems: 'center', justifyContent: 'center',
          borderRadius: 7, border: 'none', cursor: 'pointer', fontSize: 16,
          background: value === o.v ? t.accentBg : t.elemBg,
          color: value === o.v ? t.accentText : t.textSecondary,
        }}>{o.label}</button>
      ))}
    </div>
  )
}

const ALIGN_OPTS: { v: TextAlign; title: string }[] = [
  { v: 'left',    title: 'Alinear a la izquierda' },
  { v: 'center',  title: 'Centrar' },
  { v: 'right',   title: 'Alinear a la derecha' },
  { v: 'justify', title: 'Justificar' },
]

function AlignBtns({ value, onChange }: { value: Shared<TextAlign>; onChange: (v: TextAlign) => void }) {
  const t = useTheme()
  return (
    <div style={{ display: 'flex', gap: 2 }}>
      {ALIGN_OPTS.map((o) => (
        <button key={o.v} title={o.title} onClick={() => onChange(o.v)} style={{
          width: 34, height: 34, display: 'flex', alignItems: 'center', justifyContent: 'center',
          borderRadius: 7, border: 'none', cursor: 'pointer',
          background: value === o.v ? t.accentBg : t.elemBg,
          color: value === o.v ? t.accentText : t.textSecondary,
        }}><AlignIcon align={o.v} /></button>
      ))}
    </div>
  )
}

function BoldItalicBtns({ bold, italic, onChange }: {
  bold: Shared<boolean>; italic: Shared<boolean>; onChange: (p: { bold?: boolean; italic?: boolean }) => void
}) {
  const t = useTheme()
  const boldOn   = bold === true
  const italicOn = italic === true
  return (
    <div style={{ display: 'flex', gap: 2 }}>
      {/* A mixed state turns everything ON with the first click (matches most
          design tools) rather than toggling off a value that was never uniformly on. */}
      <button title="Negrita" onClick={() => onChange({ bold: bold === MIXED ? true : !bold })} style={{
        width: 34, height: 34, display: 'flex', alignItems: 'center', justifyContent: 'center',
        borderRadius: 7, border: 'none', cursor: 'pointer', fontWeight: 800, fontSize: 15,
        fontFamily: 'Inter, sans-serif', opacity: bold === MIXED ? 0.6 : 1,
        background: boldOn ? t.accentBg : t.elemBg,
        color: boldOn ? t.accentText : t.textSecondary,
      }}>B</button>
      <button title="Itálica" onClick={() => onChange({ italic: italic === MIXED ? true : !italic })} style={{
        width: 34, height: 34, display: 'flex', alignItems: 'center', justifyContent: 'center',
        borderRadius: 7, border: 'none', cursor: 'pointer', fontStyle: 'italic', fontSize: 15,
        fontFamily: 'Inter, sans-serif', opacity: italic === MIXED ? 0.6 : 1,
        background: italicOn ? t.accentBg : t.elemBg,
        color: italicOn ? t.accentText : t.textSecondary,
      }}>I</button>
    </div>
  )
}

const VALIGN_OPTS: { v: TextVerticalAlign; title: string }[] = [
  { v: 'top',    title: 'Alinear arriba' },
  { v: 'middle', title: 'Alinear al medio' },
  { v: 'bottom', title: 'Alinear abajo' },
]

function VAlignBtns({ value, onChange }: { value: Shared<TextVerticalAlign>; onChange: (v: TextVerticalAlign) => void }) {
  const t = useTheme()
  return (
    <div style={{ display: 'flex', gap: 2 }}>
      {VALIGN_OPTS.map((o) => (
        <button key={o.v} title={o.title} onClick={() => onChange(o.v)} style={{
          width: 34, height: 34, display: 'flex', alignItems: 'center', justifyContent: 'center',
          borderRadius: 7, border: 'none', cursor: 'pointer',
          background: value === o.v ? t.accentBg : t.elemBg,
          color: value === o.v ? t.accentText : t.textSecondary,
        }}><VAlignIcon valign={o.v} /></button>
      ))}
    </div>
  )
}

// Anchos de columna aceptables, de preferido a más apretado. En ventanas
// angostas achicar la columna es lo que permite sumar una más y que la lista
// entre entera; los nombres largos se recortan con puntos suspensivos, que es
// mejor que dejar la lista con barras de desplazamiento.
const FONT_COL_WIDTHS = [186, 168, 150]
const FONT_ITEM_H   = 30    // alto de cada opción
const FONT_HEADER_H = 26    // alto del título de grupo
const FONT_LIST_PAD = 14    // padding vertical del contenedor

const fontGroupH = (g: (typeof FONT_GROUPS)[number]) => FONT_HEADER_H + g.fonts.length * FONT_ITEM_H

// Reparte los grupos en `cols` columnas sin partir ninguno al medio, siempre
// agregando el próximo grupo a la columna más corta hasta el momento (greedy
// list-scheduling — no es óptimo pero da un reparto parejo en la práctica).
// Se arma en JS en vez de con `column-count` de CSS porque ese layout, cuando
// el contenido no entra en el alto declarado, agrega columnas de más por su
// cuenta en vez de respetarlas — eso dejaba fuentes invisibles fuera de la caja.
function bucketFontGroups(cols: number) {
  const buckets: { groups: typeof FONT_GROUPS; h: number }[] =
    Array.from({ length: cols }, () => ({ groups: [], h: FONT_LIST_PAD }))
  for (const g of FONT_GROUPS) {
    const shortest = buckets.reduce((a, b) => (b.h < a.h ? b : a))
    shortest.groups.push(g)
    shortest.h += fontGroupH(g)
  }
  return buckets
}

const fontListNeededH = (cols: number) => Math.max(...bucketFontGroups(cols).map((b) => b.h))

// Busca el reparto que entre entero en `availH`: prioriza columnas anchas y
// pocas columnas, y sólo achica la columna si con el ancho preferido no hay
// forma. Devuelve null si no entra ni con la configuración más apretada.
function fitFontList(availH: number, availW: number) {
  for (const colW of FONT_COL_WIDTHS) {
    const maxCols = Math.max(1, Math.floor(availW / colW))
    for (let cols = 1; cols <= maxCols; cols++) {
      if (fontListNeededH(cols) <= availH) return { colW, cols }
    }
  }
  return null
}

type FontListPos = { left: number; top?: number; bottom?: number; cols: number; colW: number; maxHeight: number }

function FontBtn({ value, onChange }: { value: Shared<string>; onChange: (v: string) => void }) {
  const t = useTheme()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  // La lista se dibuja en un portal con position: fixed en vez de dentro del
  // popover de texto: así ninguna caja de arriba la recorta ni le mete barras
  // de desplazamiento, y puede usar todo el alto libre de la ventana.
  const [pos, setPos] = useState<FontListPos | null>(null)
  const mixed = value === MIXED
  const current = mixed ? null : (FONTS.find((f) => f.name === value) ?? FONTS[0])

  useEffect(() => {
    if (!open) { setPos(null); return }
    const box = ref.current?.getBoundingClientRect()
    if (!box) return
    const GAP = 6, MARGIN = 12
    const availW  = window.innerWidth - 2 * MARGIN
    const fullH   = window.innerHeight - 2 * MARGIN
    const below   = window.innerHeight - box.bottom - GAP - MARGIN
    const above   = box.top - GAP - MARGIN
    const up      = above > below
    const gapH    = Math.max(above, below)

    const place = (cols: number, colW: number) => {
      const width = cols * colW + 16
      return Math.max(MARGIN, Math.min(
        box.left + box.width / 2 - width / 2,
        window.innerWidth - width - MARGIN,
      ))
    }

    // 1) Lo ideal: que entre entera en el hueco de arriba o abajo del botón.
    const inGap = fitFontList(gapH, availW)
    if (inGap) {
      setPos({
        left: place(inGap.cols, inGap.colW),
        // Al abrir hacia arriba anclamos por abajo: así no hace falta saber el
        // alto real (que depende de cómo caigan los cortes entre columnas).
        ...(up ? { bottom: window.innerHeight - box.top + GAP } : { top: box.bottom + GAP }),
        ...inGap, maxHeight: gapH,
      })
      return
    }

    // 2) Si no entra en el hueco, usa el alto completo de la ventana y se
    // dibuja por encima de la barra de texto, centrada. Taparla un momento es
    // preferible a mostrar la lista con barras o con fuentes cortadas.
    const full = fitFontList(fullH, availW)
    if (full) {
      const h = fontListNeededH(full.cols)
      setPos({
        left: place(full.cols, full.colW),
        top: Math.max(MARGIN, (window.innerHeight - h) / 2),
        ...full, maxHeight: fullH,
      })
      return
    }

    // 3) Ventana tan chica que no entra ni apretada: scroll vertical real y
    // alcanzable, con la configuración más compacta.
    const colW = FONT_COL_WIDTHS[FONT_COL_WIDTHS.length - 1]
    const cols = Math.max(1, Math.floor(availW / colW))
    setPos({ left: place(cols, colW), top: MARGIN, cols, colW, maxHeight: fullH })
  }, [open])

  useEffect(() => {
    if (!open) return
    const h = (e: MouseEvent) => {
      const target = e.target as Node
      if (ref.current?.contains(target) || listRef.current?.contains(target)) return
      setOpen(false)
    }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [open])

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button title={mixed ? 'Fuente — múltiples valores' : 'Tipografía'} onClick={() => setOpen((o) => !o)} style={{
        display: 'flex', alignItems: 'center', gap: 6,
        height: 40,
        padding: '6px 12px 6px 14px',
        background: t.inputBg,
        border: `1px ${mixed ? 'dashed' : 'solid'} ${t.inputBorder}`, borderRadius: 7,
        color: t.textPrimary, fontSize: 15,
        fontFamily: current ? current.family : 'Inter, sans-serif', cursor: 'pointer', whiteSpace: 'nowrap',
      }}>
        <span style={{ maxWidth: 112, overflow: 'hidden', textOverflow: 'ellipsis' }}>{current ? current.name : 'Mixto'}</span>
        <span style={{ opacity: 0.4, fontSize: 11, flexShrink: 0 }}>▾</span>
      </button>
      {open && pos && createPortal(
        <div ref={listRef} data-panel-popover="" style={{
          position: 'fixed', left: pos.left, top: pos.top, bottom: pos.bottom,
          width: pos.cols * pos.colW + 16,
          maxHeight: pos.maxHeight, overflowY: 'auto', overflowX: 'hidden',
          display: 'flex', alignItems: 'flex-start',
          background: t.popoverBg,
          border: `1px solid ${t.popoverBorder}`, borderRadius: 11,
          zIndex: 400, padding: `${FONT_LIST_PAD / 2}px 8px`,
          boxShadow: t.panelShadow,
        }}>
          {bucketFontGroups(pos.cols).map((bucket, i) => (
            <div key={i} style={{ width: pos.colW, flexShrink: 0 }}>
              {bucket.groups.map((g) => (
                <div key={g.group}>
                  <div style={{
                    height: FONT_HEADER_H, display: 'flex', alignItems: 'flex-end',
                    padding: '0 12px 4px', fontFamily: 'Inter, sans-serif',
                    fontSize: 10.5, fontWeight: 600, letterSpacing: '0.6px',
                    textTransform: 'uppercase', color: t.textMuted,
                  }}>{g.group}</div>
                  {g.fonts.map((f) => (
                    <button key={f.name} onClick={() => { onChange(f.name); setOpen(false) }} style={{
                      display: 'block', width: '100%', height: FONT_ITEM_H,
                      padding: '0 12px', border: 'none', borderRadius: 6,
                      background: f.name === value ? t.accentBg : 'transparent',
                      color: f.name === value ? t.accentText : t.popoverText,
                      fontFamily: f.family, fontSize: 16, cursor: 'pointer', textAlign: 'left',
                      whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                    }}>{f.name}</button>
                  ))}
                </div>
              ))}
            </div>
          ))}
        </div>,
        document.body,
      )}
    </div>
  )
}

const ROT_SNAP_EVERY = 45
const ROT_SNAP_ZONE  = 4

function snapTextRot(v: number): { value: number; snapped: boolean } {
  const norm = ((v % 360) + 360) % 360
  for (let t = 0; t < 360; t += ROT_SNAP_EVERY) {
    const diff = ((t - norm + 180 + 360) % 360) - 180
    if (Math.abs(diff) <= ROT_SNAP_ZONE) {
      return { value: Math.round(v + diff), snapped: true }
    }
  }
  return { value: v, snapped: false }
}

function RotSlider({ value, onChange }: { value: Shared<number>; onChange: (v: number) => void }) {
  const t = useTheme()
  const mixed   = value === MIXED
  // Las formas viejas se guardaron sin text.rotation: sin este 0 el panel
  // muestra "undefined°" y el slider queda descontrolado.
  const numeric = mixed || typeof value !== 'number' ? 0 : value
  const { snapped } = mixed ? { snapped: false } : snapTextRot(numeric)
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 4 }} title="Rotación del texto">
      <input type="range" min={-180} max={180} value={numeric}
        onChange={(e) => {
          const { value: v } = snapTextRot(+e.target.value)
          onChange(v)
        }}
        style={{ width: 72, height: 20, accentColor: t.accent, cursor: 'pointer', opacity: mixed ? 0.5 : 1 }}
      />
      <span style={{ fontSize: 12.5, color: snapped ? t.accent : t.textMuted, width: 38, textAlign: 'right', fontWeight: snapped ? 700 : 400 }}>
        {mixed ? '—°' : `${numeric}°`}
      </span>
    </div>
  )
}

function Sep() {
  const t = useTheme()
  return <div style={{ width: 1, height: 30, background: t.divider, margin: '0 4px', flexShrink: 0 }} />
}

function PanelBtn({ children, title, onClick, red, active }: {
  children: React.ReactNode; title?: string; onClick: () => void; red?: boolean; active?: boolean
}) {
  const t = useTheme()
  return (
    <button title={title} onClick={onClick} style={{
      width: 36, height: 36, borderRadius: 8,
      background: active ? t.accentBg : 'transparent',
      border: 'none', cursor: 'pointer',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      color: red ? 'rgba(248,113,113,0.8)' : active ? t.accentText : t.textSecondary,
    }}>{children}</button>
  )
}

function DropdownBtn({ title, icon, children }: {
  title: string; icon: React.ReactNode; children: React.ReactNode
}) {
  const t = useTheme()
  const [open, setOpen] = useState(false)
  // Dropdowns normally hang below their button, but the properties panel floats
  // with the selection and can sit near the bottom of the window — a tall
  // dropdown (the table row editor especially) would then run off-screen with
  // no way to reach its lower half. Flip it above the button in that case.
  const [flipUp, setFlipUp] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const popRef = useClampToViewport<HTMLDivElement>(open)

  useEffect(() => {
    if (!open) return
    const box = ref.current?.getBoundingClientRect()
    if (box) setFlipUp(window.innerHeight - box.bottom < 240)
  }, [open])

  useEffect(() => {
    if (!open) return
    const h = (e: MouseEvent) => {
      const target = e.target as HTMLElement
      if (ref.current?.contains(target)) return
      // Los popovers hijos que viven en un portal (la lista de tipografías)
      // están fuera del árbol de este dropdown: elegir una fuente ahí no debe
      // cerrar el panel de texto.
      if (target?.closest?.('[data-panel-popover]')) return
      setOpen(false)
    }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [open])

  return (
    <div ref={ref} style={{ position: 'relative', flexShrink: 0 }}>
      <button title={title} onClick={() => setOpen((o) => !o)} style={{
        display: 'flex', alignItems: 'center', gap: 4,
        width: 52, height: 36, padding: '0 6px 0 11px',
        background: open ? t.accentBg : 'transparent',
        border: 'none', borderRadius: 8,
        color: open ? t.accentText : t.textSecondary,
        cursor: 'pointer', justifyContent: 'center',
      }}>
        {icon}
        <span style={{ opacity: 0.45, fontSize: 10, flexShrink: 0 }}>▾</span>
      </button>
      {open && (
        <div ref={popRef} style={{
          position: 'absolute',
          ...(flipUp ? { bottom: 'calc(100% + 6px)' } : { top: 'calc(100% + 6px)' }),
          left: '50%',
          transform: 'translateX(-50%)',
          // Sin overflow acá: los popovers anidados (fuente, color) se dibujan
          // fuera de esta caja, y recortarlos generaba barras de desplazamiento
          // que tapaban la lista. El contenido que necesita scroll (el editor de
          // filas de tabla) lo maneja adentro.
          background: t.popoverBg,
          border: `1px solid ${t.popoverBorder}`,
          borderRadius: 12, padding: '12px 16px', zIndex: 300,
          display: 'flex', alignItems: 'center', gap: 11,
          // `width: max-content` es obligatorio: al estar posicionado en
          // absolute, sin esto el ancho se resuelve contra el contenedor (el
          // botón de 52px) y con flexWrap la fila colapsa a la mínima y apila
          // los controles uno abajo del otro — el desplegable dejaba de ser una
          // barra y pasaba a ser una ventana angosta y alta.
          // El maxWidth sólo entra en juego en ventanas más angostas que la
          // fila; recién ahí conviene que envuelva, en vez de irse de pantalla.
          width: 'max-content', maxWidth: 'calc(100vw - 24px)',
          flexWrap: 'wrap', justifyContent: 'center',
          boxShadow: t.panelShadow, whiteSpace: 'nowrap',
        }}>
          {children}
        </div>
      )}
    </div>
  )
}

function ZOrderIcon({ d }: { d: string }) {
  return <svg width="18" height="18" viewBox="0 0 14 14" fill="none"
    stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
}

function TrashIcon() {
  return <svg width="18" height="18" viewBox="0 0 14 14" fill="none"
    stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
    <path d="M1.5 3.5h11M5 3.5V2h4v1.5M4.5 3.5l.5 8h4l.5-8" />
  </svg>
}

function TableRowsIcon() {
  return <svg width="18" height="18" viewBox="0 0 14 14" fill="none"
    stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round">
    <rect x="1" y="2" width="12" height="10" rx="1" />
    <path d="M1 5.5h12M1 9h12" strokeWidth="1" />
  </svg>
}

function NoMarkerIcon() {
  return <svg width="18" height="18" viewBox="0 0 14 14" fill="none"
    stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
    <path d="M1 7h12" />
  </svg>
}

function CrowFootIcon() {
  return <svg width="18" height="18" viewBox="0 0 14 14" fill="none"
    stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M1 7h7M8 7l5-4M8 7h5M8 7l5 4" />
  </svg>
}

function ArrowHeadIcon() {
  return <svg width="18" height="18" viewBox="0 0 14 14" fill="none"
    stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M1.5 7h10M8 4l3.5 3L8 10" />
  </svg>
}

// Shown instead of ShapeIcon on the type-picker trigger when the selection
// mixes shape types — a dashed box reads as "no single value", not a shape.
function MixedGlyph({ size }: { size: number }) {
  return <svg width={size} height={size * 14 / 18} viewBox="0 0 18 14" fill="none"
    stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" strokeDasharray="2.5 2">
    <rect x="1.5" y="2" width="15" height="10" rx="1.5" />
  </svg>
}

function BorderIcon() {
  return <svg width="18" height="18" viewBox="0 0 14 14" fill="none"
    stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
    <rect x="2" y="2" width="10" height="10" rx="1.5" />
  </svg>
}

/** A line with a tag riding on it — the connection-label control. */
function LabelIcon() {
  return <svg width="18" height="18" viewBox="0 0 14 14" fill="none"
    stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M1 7h2M11 7h2" />
    <rect x="3.5" y="4.5" width="7" height="5" rx="1" />
  </svg>
}

function PencilIcon() {
  return <svg width="18" height="18" viewBox="0 0 14 14" fill="none"
    stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M9.5 2.5l2 2M10 2l2 2-7 7-2.5.5.5-2.5z" />
  </svg>
}

function LineIcon() {
  return <svg width="18" height="18" viewBox="0 0 14 14" fill="none"
    stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
    <line x1="2" y1="12" x2="12" y2="2" />
  </svg>
}

function TextIcon() {
  return <svg width="18" height="18" viewBox="0 0 14 14" fill="none"
    stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
    <path d="M2.5 4h9M7 4v7" />
  </svg>
}

function OrderIcon() {
  return <svg width="18" height="18" viewBox="0 0 14 14" fill="none"
    stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
    <polygon points="7,1 13,4.5 7,8 1,4.5" />
    <polyline points="1,7.5 7,11 13,7.5" />
  </svg>
}

function VAlignIcon({ valign }: { valign: TextVerticalAlign }) {
  const barY = valign === 'top' ? 3.5 : valign === 'bottom' ? 10.5 : 7
  return <svg width="18" height="18" viewBox="0 0 14 14" fill="none" stroke="currentColor">
    <rect x="1.5" y="1.5" width="11" height="11" rx="1.5" strokeWidth="1.1" strokeOpacity="0.4" />
    <line x1="3.5" y1={barY} x2="10.5" y2={barY} strokeWidth="1.8" strokeLinecap="round" />
  </svg>
}

function AlignIcon({ align }: { align: TextAlign }) {
  const lines = align === 'left'
    ? [[1, 13], [1, 9], [1, 11]]
    : align === 'right'
    ? [[1, 13], [5, 13], [3, 13]]
    : align === 'justify'
    ? [[1, 13], [1, 13], [1, 13]]
    : [[1, 13], [3, 11], [2, 12]]
  return <svg width="18" height="18" viewBox="0 0 14 14" fill="none"
    stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
    {lines.map(([x1, x2], i) => (
      <line key={i} x1={x1} y1={2.5 + i * 4.5} x2={x2} y2={2.5 + i * 4.5} />
    ))}
  </svg>
}
