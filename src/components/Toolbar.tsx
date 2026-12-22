import { useRef, useState, useEffect, type RefObject } from 'react'
import { useNavigate } from 'react-router-dom'
import { flushSync } from 'react-dom'
import type Konva from 'konva'
import { useCanvasStore } from '../store'
import { useTheme } from '../theme'
import { useAuth } from '../hooks/useAuth'
import { drag } from '../dragState'
import { supabase } from '../lib/supabase'
import { exportToJson, parseImport, buildShapeSchema, DERIVA_VERSION } from '../utils/persistence'
import { computeFitViewport } from '../utils/geometry'
import { compressImageFile } from '../utils/image'
import { SHAPE_GEOMETRY, type ShapeCategory } from '../shapes/schema'
import { ShapeIcon } from '../shapes/ShapeIcon'
import { SHAPE_PRESETS } from '../shapes/presets'
import type { Shape, ShapeType } from '../types'
import manualIA from '../../docs/manual-ia.md?raw'
import {
  loadAiConfig, setApiKey, clearApiKey,
  setCustomConfig, clearCustomConfig,
  setActiveProvider, type AiProvider, type AiConfigScope, type CustomProviderConfig,
} from '../lib/aiConfig'
import { generateCanvasContent } from '../lib/aiGenerate'
import { AiSettingsModal, AiGenerateModal } from './AiPanel'

const PROVIDER_LABEL: Record<AiProvider, string> = {
  anthropic: 'Claude (Anthropic)', gemini: 'Gemini (Google)', custom: 'IA local/personalizada',
}

const SHAPE_MENU_TYPES: ShapeType[] = [
  'rectangle', 'rounded-rect', 'circle', 'diamond', 'parallelogram', 'triangle', 'hexagon', 'note', 'text',
  'uml-actor', 'uml-note',
  'container',
]
const CATEGORY_LABEL: Record<ShapeCategory, string> = {
  basic: 'Básicas', uml: 'UML', mr: 'Modelo relacional', container: 'Contenedores',
}
const CATEGORY_ORDER: ShapeCategory[] = ['basic', 'uml', 'mr', 'container']

export const SIDEBAR_W = 56

interface ToolbarProps {
  stageRef: RefObject<Konva.Stage | null>
}

/** Temporarily fits all shapes into the stage's current pixel size, snapshots it, then restores. */
function captureStageDataUrl(stageRef: RefObject<Konva.Stage | null>, shapes: Shape[]): string | null {
  const stage = stageRef.current
  if (!stage || shapes.length === 0) return null

  const prevX = stage.x(), prevY = stage.y()
  const prevScaleX = stage.scaleX(), prevScaleY = stage.scaleY()

  const fit = computeFitViewport(shapes, stage.width(), stage.height(), 40)
  if (fit) {
    stage.position({ x: fit.x, y: fit.y })
    stage.scale({ x: fit.scale, y: fit.scale })
    stage.batchDraw()
  }

  const uri = stage.toDataURL({ pixelRatio: 2 })

  stage.position({ x: prevX, y: prevY })
  stage.scale({ x: prevScaleX, y: prevScaleY })
  stage.batchDraw()

  return uri
}

export function Toolbar({ stageRef }: ToolbarProps) {
  const navigate     = useNavigate()
  const fitToScreen  = useCanvasStore((s) => s.fitToScreen)
  const toggleTheme  = useCanvasStore((s) => s.toggleTheme)
  const shapes       = useCanvasStore((s) => s.shapes)
  const loadCanvas   = useCanvasStore((s) => s.loadCanvas)
  const clearCanvas  = useCanvasStore((s) => s.clearCanvas)
  const addShape     = useCanvasStore((s) => s.addShape)
  const replaceContent = useCanvasStore((s) => s.replaceContent)
  const boardId      = useCanvasStore((s) => s.boardId)
  const boardRole    = useCanvasStore((s) => s.boardRole)
  const readOnly     = boardRole === 'viewer'
  const setSelectedShapeIds     = useCanvasStore((s) => s.setSelectedShapeIds)
  const setSelectedConnectionId = useCanvasStore((s) => s.setSelectedConnectionId)
  const t = useTheme()

  const fileInputRef  = useRef<HTMLInputElement>(null)
  const imageInputRef = useRef<HTMLInputElement>(null)

  // Scopes AI key/URL storage to whoever is actually signed in — a real
  // user's config lives in their Deriva account (Supabase, see aiConfig.ts)
  // so it follows them across devices; a guest's only lives for the tab
  // (sessionStorage) — so it never leaks between two people using Deriva on
  // the same shared browser.
  const { user, loading: authLoading } = useAuth()
  const aiScope: AiConfigScope = { userId: user?.id ?? null }

  const [anthropicKey, setAnthropicKeyState] = useState<string | null>(null)
  const [geminiKey, setGeminiKeyState] = useState<string | null>(null)
  const [customConfig, setCustomConfigState] = useState<CustomProviderConfig>({ url: '', apiKey: null, model: null })
  const [activeProvider, setActiveProviderState] = useState<AiProvider | null>(null)
  const [aiConfigError, setAiConfigError] = useState<string | null>(null)
  const [showAiSettings, setShowAiSettings] = useState(false)
  const [showAiGenerate, setShowAiGenerate] = useState(false)

  // Re-read once the signed-in user (or lack thereof) is actually known —
  // useAuth() starts as loading/anonymous on every mount, so reading storage
  // before it resolves would read the wrong (guest) scope for a real user.
  useEffect(() => {
    if (authLoading) return
    let cancelled = false
    loadAiConfig(aiScope).then((cfg) => {
      if (cancelled) return
      setAnthropicKeyState(cfg.anthropicKey)
      setGeminiKeyState(cfg.geminiKey)
      setCustomConfigState(cfg.customConfig)
      setActiveProviderState(cfg.activeProvider)
    }).catch((err) => {
      if (!cancelled) setAiConfigError(err instanceof Error ? err.message : 'No se pudo cargar la configuración de IA.')
    })
    return () => { cancelled = true }
  }, [authLoading, aiScope.userId]) // eslint-disable-line react-hooks/exhaustive-deps

  async function handleSaveAiKey(provider: 'anthropic' | 'gemini', key: string) {
    try {
      await setApiKey(aiScope, provider, key)
      if (provider === 'anthropic') setAnthropicKeyState(key)
      else setGeminiKeyState(key)
      setActiveProviderState(provider)
      setAiConfigError(null)
    } catch (err) {
      setAiConfigError(err instanceof Error ? err.message : 'No se pudo guardar la key.')
    }
  }

  async function handleClearAiKey(provider: 'anthropic' | 'gemini') {
    try {
      await clearApiKey(aiScope, provider)
      const cfg = await loadAiConfig(aiScope)
      if (provider === 'anthropic') setAnthropicKeyState(null)
      else setGeminiKeyState(null)
      setActiveProviderState(cfg.activeProvider)
      setAiConfigError(null)
    } catch (err) {
      setAiConfigError(err instanceof Error ? err.message : 'No se pudo quitar la key.')
    }
  }

  async function handleSaveCustomConfig(cfg: { url: string; apiKey?: string; model?: string }) {
    try {
      await setCustomConfig(aiScope, cfg)
      setCustomConfigState(await loadAiConfig(aiScope).then((c) => c.customConfig))
      setActiveProviderState('custom')
      setAiConfigError(null)
    } catch (err) {
      setAiConfigError(err instanceof Error ? err.message : 'No se pudo guardar la configuración.')
    }
  }

  async function handleClearCustomConfig() {
    try {
      await clearCustomConfig(aiScope)
      const cfg = await loadAiConfig(aiScope)
      setCustomConfigState(cfg.customConfig)
      setActiveProviderState(cfg.activeProvider)
      setAiConfigError(null)
    } catch (err) {
      setAiConfigError(err instanceof Error ? err.message : 'No se pudo quitar la configuración.')
    }
  }

  async function handleSetActiveProvider(provider: AiProvider) {
    try {
      await setActiveProvider(aiScope, provider)
      setActiveProviderState(provider)
      setAiConfigError(null)
    } catch (err) {
      setAiConfigError(err instanceof Error ? err.message : 'No se pudo cambiar el proveedor activo.')
    }
  }

  async function handleGenerateAi(prompt: string, signal: AbortSignal) {
    if (!activeProvider) return
    const { shapes: existing, connections: existingConnections } = useCanvasStore.getState()
    const { shapes: ns, connections: nc } = await generateCanvasContent(aiScope, activeProvider, prompt, existing, existingConnections, signal)
    replaceContent(ns, nc)
    setSelectedShapeIds([])
    fitToScreen(window.innerWidth - SIDEBAR_W, window.innerHeight)
  }

  function startDrag(e: React.DragEvent<HTMLButtonElement>, type: Shape['type'], presetId?: string) {
    drag.type = type
    drag.presetId = presetId ?? null
    e.dataTransfer.effectAllowed = 'copy'
    e.dataTransfer.setData('text/plain', type)
    const el = document.createElement('div')
    el.style.cssText = `
      position:fixed;top:-200px;left:0;
      width:80px;height:60px;
      background:#6366f133;
      border:2px dashed #6366f1;
      border-radius:8px;
      pointer-events:none;
    `
    document.body.appendChild(el)
    e.dataTransfer.setDragImage(el, 40, 30)
    requestAnimationFrame(() => el.remove())
  }

  function endDrag() { drag.type = null; drag.presetId = null }

  function handleExport() {
    const { shapes, connections, viewport, theme } = useCanvasStore.getState()
    exportToJson({
      version: DERIVA_VERSION,
      exportedAt: new Date().toISOString(),
      theme,
      viewport,
      shapeSchema: buildShapeSchema(shapes),
      shapes,
      connections,
    })
  }

  function handleImportClick() {
    fileInputRef.current?.click()
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = (ev) => {
      try {
        const raw = JSON.parse(ev.target?.result as string)
        const doc = parseImport(raw)
        if (!doc) { alert('Archivo no válido o versión incompatible.'); return }
        loadCanvas(doc)
      } catch {
        alert('No se pudo leer el archivo.')
      }
    }
    reader.readAsText(file)
    // reset so the same file can be re-imported
    e.target.value = ''
  }

  function handleClear() {
    if (shapes.length > 0 && !confirm('¿Limpiar el lienzo? Esta acción no se puede deshacer.')) return
    clearCanvas()
  }

  function handleExportImage() {
    // Clear selection first so handles/anchors don't end up in the snapshot.
    flushSync(() => {
      setSelectedShapeIds([])
      setSelectedConnectionId(null)
    })
    const uri = captureStageDataUrl(stageRef, shapes)
    if (!uri) return
    const a = document.createElement('a')
    a.href = uri
    a.download = `deriva-${new Date().toISOString().slice(0, 10)}.png`
    a.click()
  }

  async function handleExportPdf() {
    flushSync(() => {
      setSelectedShapeIds([])
      setSelectedConnectionId(null)
    })
    const uri = captureStageDataUrl(stageRef, shapes)
    if (!uri) return

    const { jsPDF } = await import('jspdf')
    const img = new Image()
    img.onload = () => {
      const orientation = img.width >= img.height ? 'l' : 'p'
      const pdf = new jsPDF({ orientation, unit: 'px', format: [img.width, img.height] })
      pdf.addImage(uri, 'PNG', 0, 0, img.width, img.height)
      pdf.save(`deriva-${new Date().toISOString().slice(0, 10)}.pdf`)
    }
    img.src = uri
  }

  async function handleImageFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !boardId) return

    // Read natural dimensions before upload
    const dims = await new Promise<{ w: number; h: number }>((resolve) => {
      const url = URL.createObjectURL(file)
      const img = new Image()
      img.onload = () => { resolve({ w: img.naturalWidth, h: img.naturalHeight }); URL.revokeObjectURL(url) }
      img.src = url
    })

    const MAX = 480
    const ratio = Math.min(MAX / dims.w, MAX / dims.h, 1)
    const w = Math.round(dims.w * ratio)
    const h = Math.round(dims.h * ratio)

    const { blob, contentType, extension } = await compressImageFile(file)
    const safeBase = file.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9._-]/g, '_')
    const path = `${boardId}/${crypto.randomUUID()}-${safeBase}.${extension}`

    const { data, error } = await supabase.storage.from('board-images').upload(path, blob, { contentType })
    if (error || !data) { console.error('[Storage] upload failed:', error); return }

    const id = crypto.randomUUID()
    const { x: vx, y: vy, scale } = useCanvasStore.getState().viewport
    const cx = (window.innerWidth  / 2 - vx) / scale
    const cy = (window.innerHeight / 2 - vy) / scale

    addShape({
      id,
      type: 'image',
      x: cx - w / 2,
      y: cy - h / 2,
      width: w,
      height: h,
      rotation: 0,
      fill: 'transparent',
      stroke: { color: 'rgba(148,163,184,0.4)', width: 1, style: 'solid' },
      // 'Inter' pelado, no 'Inter, sans-serif': el selector de tipografía busca
      // por nombre exacto contra FONTS (PropertiesPanel), y con la familia CSS
      // completa no encontraba coincidencia y caía al primer ítem de la lista.
      text: { content: '', fontFamily: 'Inter', fontSize: 14, color: 'rgba(255,255,255,0.9)', rotation: 0, align: 'center', verticalAlign: 'middle', bold: false, italic: false },
      image_path: data.path,
    })
  }

  return (
    <div style={{
      position: 'fixed', left: 0, top: 0, bottom: 0, width: SIDEBAR_W,
      background: t.surfaceBg,
      backdropFilter: 'blur(16px)',
      borderRight: `1px solid ${t.surfaceBorder}`,
      display: 'flex', flexDirection: 'column', alignItems: 'center',
      padding: '14px 0', gap: 6, zIndex: 100, userSelect: 'none',
    }}>
      {/* Logo */}
      <div style={{
        width: 34, height: 34, borderRadius: 9,
        background: 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: 15, fontWeight: 800, color: '#fff',
        fontFamily: 'Inter, sans-serif', letterSpacing: '-0.5px',
        marginBottom: 2, flexShrink: 0,
      }}>D</div>

      <Div t={t} />

      {/* Back to board list */}
      <Btn t={t} title="Mis lienzos" onClick={() => navigate('/')}>
        <HomeIcon />
      </Btn>

      <Div t={t} />

      {!readOnly && (
        <>
          {/* Shapes */}
          <ShapeMenu t={t} onDragStart={startDrag} onDragEnd={endDrag} />

          {/* Image upload */}
          <Btn t={t} title="Insertar imagen" onClick={() => imageInputRef.current?.click()}
            disabled={!boardId}>
            <ImageIcon />
          </Btn>

          {/* AI generation — only shown once the user has configured their own key,
              so nobody who doesn't want the feature has to look at it. */}
          {activeProvider && (
            <Btn t={t} title={`Generar con IA (${PROVIDER_LABEL[activeProvider]})`} onClick={() => setShowAiGenerate(true)}
              disabled={!boardId}>
              <AiIcon />
            </Btn>
          )}
        </>
      )}

      <div style={{ flex: 1 }} />

      <Div t={t} />

      {/* Persistence */}
      <ExportMenu t={t} shapesEmpty={shapes.length === 0} readOnly={readOnly}
        onImport={handleImportClick}
        onExportJson={handleExport}
        onExportImage={handleExportImage}
        onExportPdf={handleExportPdf}
        onConfigureAi={() => setShowAiSettings(true)}
      />
      {!readOnly && (
        <Btn t={t} title="Vaciar lienzo" onClick={handleClear}>
          <ClearIcon />
        </Btn>
      )}

      <Div t={t} />

      {/* View */}
      <Btn t={t} title={t.mode === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
        onClick={toggleTheme}>
        {t.mode === 'dark' ? <SunIcon /> : <MoonIcon />}
      </Btn>
      <Btn t={t} title="Ajustar a pantalla (Ctrl+F)"
        onClick={() => fitToScreen(window.innerWidth - SIDEBAR_W, window.innerHeight)}
        disabled={shapes.length === 0}>
        <FitIcon />
      </Btn>

      {/* Hidden file input for import */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        style={{ display: 'none' }}
        onChange={handleFileChange}
      />
      {/* Hidden file input for image upload */}
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={handleImageFile}
      />

      {showAiSettings && (
        <AiSettingsModal
          anthropicKey={anthropicKey}
          geminiKey={geminiKey}
          customConfig={customConfig}
          activeProvider={activeProvider}
          error={aiConfigError}
          isAccountSynced={!!user}
          onSave={handleSaveAiKey}
          onClear={handleClearAiKey}
          onSaveCustom={handleSaveCustomConfig}
          onClearCustom={handleClearCustomConfig}
          onSetActive={handleSetActiveProvider}
          onClose={() => { setShowAiSettings(false); setAiConfigError(null) }}
        />
      )}
      {showAiGenerate && activeProvider && (
        <AiGenerateModal
          providerLabel={PROVIDER_LABEL[activeProvider]}
          onGenerate={handleGenerateAi}
          onClose={() => setShowAiGenerate(false)}
        />
      )}
    </div>
  )
}

// ─── Shape menu: accordion by category (Básicas / UML), drag any shape out ──────

function ShapeMenu({ t, onDragStart, onDragEnd }: {
  t: Theme
  onDragStart: (e: React.DragEvent<HTMLButtonElement>, type: ShapeType, presetId?: string) => void
  onDragEnd: () => void
}) {
  const [open, setOpen] = useState(false)
  const [expanded, setExpanded] = useState<ShapeCategory | null>('basic')
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const h = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [open])

  const byCategory: Record<ShapeCategory, ShapeType[]> = { basic: [], uml: [], mr: [], container: [] }
  for (const type of SHAPE_MENU_TYPES) byCategory[SHAPE_GEOMETRY[type].category].push(type)

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button title="Formas" onClick={() => setOpen((o) => !o)} style={{
        width: 40, height: 40, borderRadius: 10,
        background: open ? t.accentBg : t.elemBg,
        border: `1px solid ${open ? t.accent : t.elemBorder}`,
        color: open ? t.accentText : t.elemColor,
        cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}>
        <RectIcon />
      </button>
      {open && (
        <div style={{
          position: 'absolute', left: 'calc(100% + 8px)', top: 0,
          background: t.popoverBg,
          border: `1px solid ${t.popoverBorder}`,
          borderRadius: 9, overflow: 'hidden', zIndex: 300,
          boxShadow: t.panelShadow, minWidth: 216,
        }}>
          {CATEGORY_ORDER.map((cat) => (
            <div key={cat}>
              <button
                onClick={() => setExpanded((e) => (e === cat ? null : cat))}
                style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                  width: '100%', padding: '9px 14px', border: 'none',
                  background: 'transparent', color: t.popoverText,
                  fontFamily: 'Inter, sans-serif', fontSize: 12.5, fontWeight: 600,
                  cursor: 'pointer', textAlign: 'left',
                }}
              >
                {CATEGORY_LABEL[cat]}
                <span style={{ opacity: 0.5, fontSize: 10, transform: expanded === cat ? 'rotate(90deg)' : 'none' }}>▸</span>
              </button>
              {expanded === cat && (
                <div style={{
                  display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6,
                  padding: '2px 10px 10px',
                }}>
                  {byCategory[cat].map((type) => (
                    <button
                      key={type}
                      title={SHAPE_GEOMETRY[type].label}
                      draggable
                      onDragStart={(e) => onDragStart(e, type)}
                      onDragEnd={onDragEnd}
                      style={{
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        height: 36, borderRadius: 7,
                        background: t.elemBg, border: `1px solid ${t.elemBorder}`,
                        color: t.elemColor, cursor: 'grab',
                      }}
                    >
                      <ShapeIcon type={type} />
                    </button>
                  ))}
                  {/* Presets — not a real ShapeType, drop as 'container' + pre-built text members */}
                  {SHAPE_PRESETS.filter((p) => p.category === cat).map((preset) => (
                    <button
                      key={preset.id}
                      title={preset.label}
                      draggable
                      onDragStart={(e) => onDragStart(e, 'table', preset.id)}
                      onDragEnd={onDragEnd}
                      style={{
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        height: 36, borderRadius: 7,
                        background: t.elemBg, border: `1px solid ${t.elemBorder}`,
                        color: t.elemColor, cursor: 'grab',
                      }}
                    >
                      <ShapeIcon type={preset.id as 'uml-class' | 'uml-interface' | 'mr-table'} />
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ─── Persistence dropdown menu ──────────────────────────────────────────────────

function ExportMenu({ t, shapesEmpty, readOnly, onImport, onExportJson, onExportImage, onExportPdf, onConfigureAi }: {
  t: Theme; shapesEmpty: boolean; readOnly: boolean
  onImport: () => void
  onExportJson: () => void
  onExportImage: () => void
  onExportPdf: () => void
  onConfigureAi: () => void
}) {
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const h = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [open])

  function pick(action: () => void) {
    setOpen(false)
    action()
  }

  async function handleCopyAiPrompt() {
    try {
      await navigator.clipboard.writeText(manualIA)
    } catch {
      alert('No se pudo copiar. Podés abrir docs/manual-ia.md manualmente.')
      setOpen(false)
      return
    }
    setCopied(true)
    setTimeout(() => { setCopied(false); setOpen(false) }, 1300)
  }

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button title="Importar / exportar" onClick={() => setOpen((o) => !o)} style={{
        width: 40, height: 40, borderRadius: 10,
        background: open ? t.accentBg : t.elemBg,
        border: `1px solid ${open ? t.accent : t.elemBorder}`,
        color: open ? t.accentText : t.elemColor,
        cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}>
        <FileMenuIcon />
      </button>
      {open && (
        <div style={{
          position: 'absolute', left: 'calc(100% + 8px)', bottom: 0,
          background: t.popoverBg,
          border: `1px solid ${t.popoverBorder}`,
          borderRadius: 9, overflow: 'hidden', zIndex: 300,
          boxShadow: t.panelShadow, minWidth: 190,
        }}>
          {!readOnly && (
            <MenuItem t={t} icon={copied ? <CheckIcon /> : <AiIcon />}
              label={copied ? '¡Copiado!' : 'Copiar prompt para IA'}
              onClick={handleCopyAiPrompt} />
          )}
          {!readOnly && (
            <MenuItem t={t} icon={<ImportIcon />} label="Importar (.json)" onClick={() => pick(onImport)} />
          )}
          <MenuItem t={t} icon={<ExportIcon />} label="Exportar (.json)" onClick={() => pick(onExportJson)} disabled={shapesEmpty} />
          <MenuItem t={t} icon={<ImageIcon />}  label="Exportar como imagen" onClick={() => pick(onExportImage)} disabled={shapesEmpty} />
          <MenuItem t={t} icon={<PdfIcon />}    label="Exportar como PDF" onClick={() => pick(onExportPdf)} disabled={shapesEmpty} />
          {!readOnly && (
            <>
              <div style={{ height: 1, background: t.popoverBorder }} />
              <MenuItem t={t} icon={<SettingsIcon />} label="Configurar IA" onClick={() => pick(onConfigureAi)} />
            </>
          )}
        </div>
      )}
    </div>
  )
}

function MenuItem({ t, icon, label, onClick, disabled }: {
  t: Theme; icon: React.ReactNode; label: string; onClick: () => void; disabled?: boolean
}) {
  return (
    <button onClick={onClick} disabled={disabled} style={{
      display: 'flex', alignItems: 'center', gap: 9,
      width: '100%', padding: '9px 14px', border: 'none',
      background: 'transparent',
      color: disabled ? t.elemDisabled : t.popoverText,
      fontFamily: 'Inter, sans-serif', fontSize: 13,
      cursor: disabled ? 'not-allowed' : 'pointer', textAlign: 'left', whiteSpace: 'nowrap',
    }}>
      {icon}
      {label}
    </button>
  )
}

// ─── Primitives ────────────────────────────────────────────────────────────────

import type { Theme } from '../theme'

function Btn({ t, title, onClick, onDragStart, onDragEnd, children, disabled, draggable }: {
  t: Theme; title: string
  onClick?: () => void
  onDragStart?: (e: React.DragEvent<HTMLButtonElement>) => void
  onDragEnd?: () => void
  children: React.ReactNode
  disabled?: boolean; draggable?: boolean
}) {
  return (
    <button title={title} onClick={onClick} disabled={disabled}
      draggable={draggable} onDragStart={onDragStart} onDragEnd={onDragEnd}
      style={{
        width: 40, height: 40, borderRadius: 10,
        background: t.elemBg,
        border: `1px solid ${t.elemBorder}`,
        color: disabled ? t.elemDisabled : t.elemColor,
        cursor: disabled ? 'not-allowed' : draggable ? 'grab' : 'pointer',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
    >{children}</button>
  )
}

function Div({ t }: { t: Theme }) {
  return <div style={{ width: 28, height: 1, background: t.divider, margin: '4px 0' }} />
}

// ─── Icons ─────────────────────────────────────────────────────────────────────

function RectIcon() {
  return <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
    <rect x="2" y="4" width="14" height="10" rx="2" stroke="currentColor" strokeWidth="1.6" />
  </svg>
}
function FitIcon() {
  return <svg width="16" height="16" viewBox="0 0 16 16" fill="none"
    stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
    <path d="M1.5 5.5V1.5h4M10.5 1.5h4v4M14.5 10.5v4h-4M5.5 14.5h-4v-4" />
  </svg>
}
function SunIcon() {
  return <svg width="16" height="16" viewBox="0 0 16 16" fill="none"
    stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
    <circle cx="8" cy="8" r="3" />
    <path d="M8 1v2M8 13v2M1 8h2M13 8h2M3.05 3.05l1.41 1.41M11.54 11.54l1.41 1.41M3.05 12.95l1.41-1.41M11.54 4.46l1.41-1.41" />
  </svg>
}
function MoonIcon() {
  return <svg width="16" height="16" viewBox="0 0 16 16" fill="none"
    stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
    <path d="M13.5 10A6 6 0 016 2.5a6 6 0 100 11 6 6 0 007.5-3.5z" />
  </svg>
}
function ExportIcon() {
  // Curly braces — reads as "JSON/data" at a glance, unlike a generic download
  // arrow, and matches how its siblings hint at their own format (ImageIcon,
  // PdfIcon) instead of all three sharing the same plain arrow glyph.
  return <svg width="15" height="15" viewBox="0 0 16 16" fill="none"
    stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
    <path d="M6.5 2.5c-1.1 0-1.5.5-1.5 1.5v1.8c0 .8-.3 1.2-1.2 1.4v.1c.9.2 1.2.6 1.2 1.4v1.8c0 1 .4 1.5 1.5 1.5" />
    <path d="M9.5 2.5c1.1 0 1.5.5 1.5 1.5v1.8c0 .8.3 1.2 1.2 1.4v.1c-.9.2-1.2.6-1.2 1.4v1.8c0 1-.4 1.5-1.5 1.5" />
  </svg>
}
function ImportIcon() {
  return <svg width="15" height="15" viewBox="0 0 16 16" fill="none"
    stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M8 10V1M5 4l3-3 3 3" />
    <path d="M2.5 11v2.5h11V11" />
  </svg>
}
function AiIcon() {
  // Four-point sparkle — reads as "AI/magic" without borrowing a specific vendor's logo shape
  return <svg width="15" height="15" viewBox="0 0 16 16" fill="none"
    stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
    <path d="M8 1.5c.3 2.3 1 3.4 3.3 3.7-2.3.3-3 1.4-3.3 3.7-.3-2.3-1-3.4-3.3-3.7C7 4.9 7.7 3.8 8 1.5z" fill="currentColor" stroke="none" />
    <path d="M12.7 9c.2 1.4.6 2 1.8 2.2-1.2.2-1.6.8-1.8 2.2-.2-1.4-.6-2-1.8-2.2 1.2-.2 1.6-.8 1.8-2.2z" fill="currentColor" stroke="none" />
  </svg>
}
function CheckIcon() {
  return <svg width="15" height="15" viewBox="0 0 16 16" fill="none"
    stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 8.5l3.5 3.5 6.5-7.5" />
  </svg>
}
function SettingsIcon() {
  return <svg width="15" height="15" viewBox="0 0 16 16" fill="none"
    stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="8" cy="8" r="2.3" />
    <path d="M8 1.8v1.7M8 12.5v1.7M14.2 8h-1.7M3.5 8H1.8M12.3 3.7l-1.2 1.2M4.9 11.1l-1.2 1.2M12.3 12.3l-1.2-1.2M4.9 4.9L3.7 3.7" />
  </svg>
}
function ClearIcon() {
  // Trash can — reads as "delete everything" more directly than the previous
  // eraser glyph, and matches the same delete icon language used elsewhere
  // (PropertiesPanel's TrashIcon, for removing the selected shape).
  return <svg width="16" height="16" viewBox="0 0 16 16" fill="none"
    stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
    <path d="M2 4.5h12M6 4.5V2.3a.8.8 0 01.8-.8h2.4a.8.8 0 01.8.8v2.2" />
    <path d="M3.5 4.5l.7 9a1 1 0 001 .9h5.6a1 1 0 001-.9l.7-9" />
    <path d="M6.6 7.3v5M9.4 7.3v5" strokeWidth="1.2" />
  </svg>
}
function FileMenuIcon() {
  return <svg width="16" height="16" viewBox="0 0 16 16" fill="none"
    stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 1.5h6l4 4v9H3z" />
    <path d="M9 1.5v4h4" />
  </svg>
}
function PdfIcon() {
  return <svg width="15" height="15" viewBox="0 0 16 16" fill="none"
    stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 1.5h6l4 4v9H3z" />
    <path d="M9 1.5v4h4" />
    <path d="M5 12.5v-3h1.3a1 1 0 010 2H5M8.3 12.5v-3h1a1 1 0 011 1v1a1 1 0 01-1 1h-1zM11.7 9.5v3M11.7 11h1" strokeWidth="1" />
  </svg>
}
function ImageIcon() {
  return <svg width="15" height="15" viewBox="0 0 16 16" fill="none"
    stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <rect x="1.5" y="2.5" width="13" height="11" rx="2" />
    <circle cx="5.5" cy="6" r="1.2" />
    <path d="M1.5 11l3.5-3.5 2.5 2.5 2-2 4 4" />
  </svg>
}
function HomeIcon() {
  return <svg width="16" height="16" viewBox="0 0 16 16" fill="none"
    stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M1.5 7L8 1.5 14.5 7" />
    <path d="M3 6v7.5h3.5V10h3v3.5H13V6" />
  </svg>
}
