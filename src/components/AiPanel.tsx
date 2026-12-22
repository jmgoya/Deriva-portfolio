import { useState, useRef, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { useTheme, type Theme } from '../theme'
import type { AiProvider, CustomProviderConfig } from '../lib/aiConfig'
import { AiGenerationError } from '../lib/canvasGenShared'

// Portaled to <body> because Toolbar's sidebar sets backdropFilter, which per
// spec makes it the containing block for `position: fixed` descendants —
// without the portal this overlay centers inside that 56px-wide sidebar
// instead of the viewport.
function Overlay({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  return createPortal(
    <div onClick={onClose} style={{
      position: 'fixed', inset: 0, zIndex: 500,
      background: 'rgba(0,0,0,0.45)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      pointerEvents: 'auto',
    }}>
      {children}
    </div>,
    document.body,
  )
}

const PROVIDER_INFO: Record<'anthropic' | 'gemini', {
  label: string; hint: string; placeholder: string
  consoleUrl: string; consoleLabel: string; steps: string[]
}> = {
  anthropic: {
    label: 'Anthropic (Claude)',
    hint: 'Pago prepago por uso, sin plan gratuito permanente. Si tenés Claude Pro/Max, puede que ya tengas acceso directo (ver paso 2).',
    placeholder: 'sk-ant-…',
    consoleUrl: 'https://console.anthropic.com',
    consoleLabel: 'console.anthropic.com',
    steps: [
      'Entrá a console.anthropic.com e iniciá sesión (podés usar el mismo login que en claude.ai).',
      'Si tenés un plan Pro o Max, buscá un ícono de llave en la configuración de tu cuenta de Claude — algunos planes dan acceso directo a una key desde ahí, sin pasar por la consola.',
      'Si no lo tenés o no lo ves: en el panel de la consola, entrá a "Settings" → "API Keys" → "Create Key".',
      'Copiá la key (empieza con "sk-ant-") y pegala en el campo de arriba.',
    ],
  },
  gemini: {
    label: 'Google (Gemini)',
    hint: 'Tiene un nivel gratuito con límite de usos por día, sin necesidad de tarjeta.',
    placeholder: 'AIza…',
    consoleUrl: 'https://aistudio.google.com/apikey',
    consoleLabel: 'aistudio.google.com',
    steps: [
      'Entrá a aistudio.google.com con tu cuenta de Google.',
      'Click en "Get API key" y después en "Create API key" (si te pide un proyecto de Google Cloud, dejá que cree uno nuevo automáticamente).',
      'Copiá la key (empieza con "AIza") — se muestra completa solo esa vez.',
      'Pegala en el campo de arriba.',
    ],
  },
}

export function AiSettingsModal({
  anthropicKey, geminiKey, customConfig, activeProvider, error, isAccountSynced,
  onSave, onClear, onSaveCustom, onClearCustom, onSetActive, onClose,
}: {
  anthropicKey: string | null
  geminiKey: string | null
  customConfig: CustomProviderConfig
  activeProvider: AiProvider | null
  error: string | null
  isAccountSynced: boolean
  onSave: (provider: 'anthropic' | 'gemini', key: string) => void
  onClear: (provider: 'anthropic' | 'gemini') => void
  onSaveCustom: (cfg: { url: string; apiKey?: string; model?: string }) => void
  onClearCustom: () => void
  onSetActive: (provider: AiProvider) => void
  onClose: () => void
}) {
  const t = useTheme()

  return (
    <Overlay onClose={onClose}>
      <div onClick={(e) => e.stopPropagation()} style={{
        width: 440, maxWidth: '90vw', maxHeight: '85vh', overflowY: 'auto',
        background: t.cardBg, border: `1px solid ${t.surfaceBorder}`,
        borderRadius: 14, padding: 22, boxShadow: t.panelShadow,
        fontFamily: 'Inter, sans-serif', color: t.textPrimary,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
          <h2 style={{ fontSize: 16, fontWeight: 700, letterSpacing: '-0.3px' }}>Configurar IA</h2>
          <button onClick={onClose} style={{
            width: 26, height: 26, borderRadius: 6, border: 'none',
            background: 'transparent', color: t.textSecondary, cursor: 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            <CloseIcon />
          </button>
        </div>
        <p style={{ fontSize: 12.5, color: t.textMuted, marginBottom: 16, lineHeight: 1.5 }}>
          Pegá tu propia API key (o la URL de tu propio servidor) para poder generar diagramas con un prompt desde el lienzo.
          {isAccountSynced
            ? ' Se guarda en tu cuenta de Deriva, así que la vas a tener disponible aunque cambies de PC o de navegador.'
            : ' Como no iniciaste sesión, se guarda solo en este navegador y se pierde al cerrar la pestaña — iniciá sesión para que quede guardada en tu cuenta.'}
        </p>
        {error && (
          <div style={{
            fontSize: 12, color: 'rgba(248,113,113,0.9)', background: 'rgba(248,113,113,0.1)',
            border: '1px solid rgba(248,113,113,0.3)', borderRadius: 8, padding: '8px 10px', marginBottom: 14,
          }}>
            {error}
          </div>
        )}

        <ProviderSection t={t} provider="anthropic" hasKey={!!anthropicKey} isActive={activeProvider === 'anthropic'}
          onSave={(key) => onSave('anthropic', key)}
          onClear={() => onClear('anthropic')}
          onSetActive={() => onSetActive('anthropic')}
        />
        <div style={{ height: 1, background: t.divider, margin: '16px 0' }} />
        <ProviderSection t={t} provider="gemini" hasKey={!!geminiKey} isActive={activeProvider === 'gemini'}
          onSave={(key) => onSave('gemini', key)}
          onClear={() => onClear('gemini')}
          onSetActive={() => onSetActive('gemini')}
        />
        <div style={{ height: 1, background: t.divider, margin: '16px 0' }} />
        <CustomProviderSection t={t} config={customConfig} isActive={activeProvider === 'custom'}
          onSave={onSaveCustom}
          onClear={onClearCustom}
          onSetActive={() => onSetActive('custom')}
        />
      </div>
    </Overlay>
  )
}

function ProviderSection({ t, provider, hasKey, isActive, onSave, onClear, onSetActive }: {
  t: Theme; provider: 'anthropic' | 'gemini'; hasKey: boolean; isActive: boolean
  onSave: (key: string) => void
  onClear: () => void
  onSetActive: () => void
}) {
  const info = PROVIDER_INFO[provider]
  const [value, setValue] = useState('')
  const [showHelp, setShowHelp] = useState(false)

  function handleSave() {
    const trimmed = value.trim()
    if (!trimmed) return
    onSave(trimmed)
    setValue('')
  }

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
        <span style={{ fontSize: 13, fontWeight: 600 }}>{info.label}</span>
        {isActive && (
          <span style={{
            fontSize: 10.5, fontWeight: 700, letterSpacing: '0.02em', textTransform: 'uppercase',
            color: '#6366f1', background: 'rgba(99,102,241,0.15)',
            borderRadius: 5, padding: '2px 6px',
          }}>
            En uso
          </span>
        )}
      </div>
      <p style={{ fontSize: 12, color: t.textMuted, marginBottom: 6, lineHeight: 1.5 }}>{info.hint}</p>
      <button onClick={() => setShowHelp((v) => !v)} style={{
        padding: 0, border: 'none', background: 'transparent', color: '#818cf8',
        fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'Inter, sans-serif',
        marginBottom: showHelp ? 8 : 10,
      }}>
        {showHelp ? 'Ocultar pasos ▲' : '¿Cómo la consigo? ▾'}
      </button>
      {showHelp && (
        <div style={{
          background: t.inputBg, border: `1px solid ${t.inputBorder}`,
          borderRadius: 8, padding: '10px 12px 10px 28px', marginBottom: 10,
        }}>
          <ol style={{ margin: 0, padding: 0, fontSize: 12, color: t.textSecondary, lineHeight: 1.6 }}>
            {info.steps.map((step, i) => <li key={i} style={{ marginBottom: i < info.steps.length - 1 ? 4 : 0 }}>{step}</li>)}
          </ol>
          <a href={info.consoleUrl} target="_blank" rel="noopener noreferrer" style={{
            display: 'inline-block', marginTop: 8, fontSize: 12, fontWeight: 600, color: '#818cf8',
          }}>
            Abrir {info.consoleLabel} ↗
          </a>
        </div>
      )}
      <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
        <input
          type="password"
          placeholder={hasKey ? 'Ya configurada — pegá una nueva para reemplazarla' : info.placeholder}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          style={{
            flex: 1, minWidth: 0, fontSize: 13, color: t.textPrimary,
            background: t.inputBg, border: `1px solid ${t.inputBorder}`,
            borderRadius: 7, padding: '8px 10px', outline: 'none',
            fontFamily: 'Inter, sans-serif', boxSizing: 'border-box',
          }}
        />
        <button onClick={handleSave} disabled={!value.trim()} style={{
          padding: '7px 14px', borderRadius: 7, border: 'none',
          background: '#6366f1', color: '#fff', fontSize: 12.5, fontWeight: 600,
          cursor: value.trim() ? 'pointer' : 'not-allowed', opacity: value.trim() ? 1 : 0.6,
          fontFamily: 'Inter, sans-serif', whiteSpace: 'nowrap',
        }}>
          Guardar
        </button>
      </div>
      {hasKey && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 14 }}>
          {!isActive && (
            <button onClick={onSetActive} style={{
              padding: 0, border: 'none', background: 'transparent', color: '#818cf8',
              fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'Inter, sans-serif',
            }}>
              Usar este proveedor
            </button>
          )}
          <button onClick={onClear} style={{
            padding: 0, border: 'none', background: 'transparent', color: 'rgba(248,113,113,0.85)',
            fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'Inter, sans-serif',
          }}>
            Quitar key
          </button>
        </div>
      )}
    </div>
  )
}

function fieldStyle(t: Theme): React.CSSProperties {
  return {
    width: '100%', fontSize: 13, color: t.textPrimary,
    background: t.inputBg, border: `1px solid ${t.inputBorder}`,
    borderRadius: 7, padding: '8px 10px', outline: 'none',
    fontFamily: 'Inter, sans-serif', boxSizing: 'border-box', marginBottom: 8,
  }
}

const CUSTOM_HELP_STEPS = [
  'Asegurate de que tu servidor esté corriendo y expuesto en una URL (ej. http://localhost:3000), respondiendo al endpoint /v1/chat/completions con el formato de OpenAI.',
  'Si tu servidor exige autenticación, anotá esa key/token — si no, dejá el campo vacío.',
  'Pegá la URL base abajo (sin el /v1/chat/completions al final) y, si aplica, el nombre del modelo y la key.',
  'Si al generar te aparece un error de conexión, revisá que tu servidor permita pedidos desde este origen (headers CORS) y que esté corriendo.',
]

/** Any self-hosted / local server speaking the OpenAI-compatible chat completions
 * shape (Ollama, LM Studio, vLLM, a custom one, etc.) — unlike anthropic/gemini
 * this needs a URL, not just a key, and the key itself is optional. */
function CustomProviderSection({ t, config, isActive, onSave, onClear, onSetActive }: {
  t: Theme; config: CustomProviderConfig; isActive: boolean
  onSave: (cfg: { url: string; apiKey?: string; model?: string }) => void
  onClear: () => void
  onSetActive: () => void
}) {
  const hasConfig = !!config.url
  const [url, setUrl] = useState(config.url)
  const [model, setModel] = useState(config.model ?? '')
  const [apiKey, setApiKeyValue] = useState('')
  const [showHelp, setShowHelp] = useState(false)

  function handleSave() {
    const trimmedUrl = url.trim()
    if (!trimmedUrl) return
    onSave({ url: trimmedUrl, apiKey: apiKey.trim() || undefined, model: model.trim() || undefined })
    setApiKeyValue('')
  }

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
        <span style={{ fontSize: 13, fontWeight: 600 }}>IA local / personalizada</span>
        {isActive && (
          <span style={{
            fontSize: 10.5, fontWeight: 700, letterSpacing: '0.02em', textTransform: 'uppercase',
            color: '#6366f1', background: 'rgba(99,102,241,0.15)',
            borderRadius: 5, padding: '2px 6px',
          }}>
            En uso
          </span>
        )}
      </div>
      <p style={{ fontSize: 12, color: t.textMuted, marginBottom: 6, lineHeight: 1.5 }}>
        Para tu propio servidor (Ollama, LM Studio, vLLM, o algo que armaste vos) compatible con la API de OpenAI.
        Solo funciona desde el navegador que puede alcanzar esa URL — no es algo que otros usuarios comparten con la tuya.
      </p>
      <button onClick={() => setShowHelp((v) => !v)} style={{
        padding: 0, border: 'none', background: 'transparent', color: '#818cf8',
        fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'Inter, sans-serif',
        marginBottom: showHelp ? 8 : 10,
      }}>
        {showHelp ? 'Ocultar pasos ▲' : '¿Cómo lo conecto? ▾'}
      </button>
      {showHelp && (
        <div style={{
          background: t.inputBg, border: `1px solid ${t.inputBorder}`,
          borderRadius: 8, padding: '10px 12px 10px 28px', marginBottom: 10,
        }}>
          <ol style={{ margin: 0, padding: 0, fontSize: 12, color: t.textSecondary, lineHeight: 1.6 }}>
            {CUSTOM_HELP_STEPS.map((step, i) => (
              <li key={i} style={{ marginBottom: i < CUSTOM_HELP_STEPS.length - 1 ? 4 : 0 }}>{step}</li>
            ))}
          </ol>
        </div>
      )}
      <input
        placeholder="URL del servidor — ej. http://localhost:3000"
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        style={fieldStyle(t)}
      />
      <input
        placeholder="Modelo (opcional) — el nombre que espere tu servidor"
        value={model}
        onChange={(e) => setModel(e.target.value)}
        style={fieldStyle(t)}
      />
      <input
        type="password"
        placeholder={config.apiKey ? 'Key ya configurada — pegá una nueva para reemplazarla' : 'API key (opcional, solo si tu servidor la exige)'}
        value={apiKey}
        onChange={(e) => setApiKeyValue(e.target.value)}
        style={{ ...fieldStyle(t), marginBottom: 8 }}
      />
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 14, alignItems: 'center' }}>
        {hasConfig && !isActive && (
          <button onClick={onSetActive} style={{
            padding: 0, border: 'none', background: 'transparent', color: '#818cf8',
            fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'Inter, sans-serif',
          }}>
            Usar este proveedor
          </button>
        )}
        {hasConfig && (
          <button onClick={onClear} style={{
            padding: 0, border: 'none', background: 'transparent', color: 'rgba(248,113,113,0.85)',
            fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'Inter, sans-serif',
          }}>
            Quitar configuración
          </button>
        )}
        <button onClick={handleSave} disabled={!url.trim()} style={{
          padding: '7px 14px', borderRadius: 7, border: 'none',
          background: '#6366f1', color: '#fff', fontSize: 12.5, fontWeight: 600,
          cursor: url.trim() ? 'pointer' : 'not-allowed', opacity: url.trim() ? 1 : 0.6,
          fontFamily: 'Inter, sans-serif', whiteSpace: 'nowrap',
        }}>
          Guardar
        </button>
      </div>
    </div>
  )
}

function formatElapsed(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000)
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

export function AiGenerateModal({ providerLabel, onGenerate, onClose }: {
  providerLabel: string
  onGenerate: (prompt: string, signal: AbortSignal) => Promise<void>
  onClose: () => void
}) {
  const t = useTheme()
  const [prompt, setPrompt] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [rawResponse, setRawResponse] = useState<string | null>(null)
  const [showRaw, setShowRaw] = useState(false)
  const [copied, setCopied] = useState(false)
  const [elapsedMs, setElapsedMs] = useState(0)
  const controllerRef = useRef<AbortController | null>(null)
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  useEffect(() => () => { if (timerRef.current) clearInterval(timerRef.current) }, [])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const trimmed = prompt.trim()
    if (!trimmed || busy) return

    const controller = new AbortController()
    controllerRef.current = controller
    const startedAt = Date.now()
    setElapsedMs(0)
    timerRef.current = setInterval(() => setElapsedMs(Date.now() - startedAt), 1000)

    setBusy(true)
    setError(null)
    setRawResponse(null)
    setShowRaw(false)
    try {
      await onGenerate(trimmed, controller.signal)
      onClose()
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err instanceof Error ? err.message : 'No se pudo generar el diagrama.')
        setRawResponse(err instanceof AiGenerationError ? err.rawResponse ?? null : null)
      }
    } finally {
      if (timerRef.current) clearInterval(timerRef.current)
      setBusy(false)
    }
  }

  async function handleCopyRaw() {
    if (!rawResponse) return
    await navigator.clipboard.writeText(rawResponse)
    setCopied(true)
    setTimeout(() => setCopied(false), 1300)
  }

  function handleCancel() {
    controllerRef.current?.abort()
  }

  return (
    <Overlay onClose={() => { if (!busy) onClose() }}>
      <div onClick={(e) => e.stopPropagation()} style={{
        width: 460, maxWidth: '90vw',
        background: t.cardBg, border: `1px solid ${t.surfaceBorder}`,
        borderRadius: 14, padding: 22, boxShadow: t.panelShadow,
        fontFamily: 'Inter, sans-serif', color: t.textPrimary,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
          <h2 style={{ fontSize: 16, fontWeight: 700, letterSpacing: '-0.3px' }}>Generar con IA</h2>
          {!busy && (
            <button onClick={onClose} style={{
              width: 26, height: 26, borderRadius: 6, border: 'none',
              background: 'transparent', color: t.textSecondary, cursor: 'pointer',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>
              <CloseIcon />
            </button>
          )}
        </div>
        <p style={{ fontSize: 12, color: t.textMuted, marginBottom: 14 }}>Usando {providerLabel}</p>
        <form onSubmit={handleSubmit}>
          <textarea
            autoFocus
            rows={4}
            placeholder="Ej: diagrama de flujo del proceso de login con Google, incluyendo el caso de usuario no aprobado"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            disabled={busy}
            style={{
              width: '100%', fontSize: 13, color: t.textPrimary,
              background: t.inputBg, border: `1px solid ${t.inputBorder}`,
              borderRadius: 7, padding: '9px 10px', outline: 'none',
              fontFamily: 'Inter, sans-serif', resize: 'vertical', marginBottom: 12, boxSizing: 'border-box',
            }}
          />
          {error && (
            <div style={{ fontSize: 12, color: 'rgba(248,113,113,0.9)', marginBottom: rawResponse ? 6 : 12 }}>{error}</div>
          )}
          {rawResponse && (
            <div style={{ marginBottom: 12 }}>
              <button type="button" onClick={() => setShowRaw((v) => !v)} style={{
                padding: 0, border: 'none', background: 'transparent', color: '#818cf8',
                fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'Inter, sans-serif',
              }}>
                {showRaw ? 'Ocultar respuesta de la IA ▲' : 'Ver respuesta de la IA ▾'}
              </button>
              {showRaw && (
                <div style={{
                  marginTop: 8, background: t.inputBg, border: `1px solid ${t.inputBorder}`,
                  borderRadius: 8, padding: 10,
                }}>
                  <pre style={{
                    margin: 0, maxHeight: 220, overflow: 'auto', whiteSpace: 'pre-wrap', wordBreak: 'break-word',
                    fontSize: 11.5, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', color: t.textSecondary,
                  }}>
                    {rawResponse}
                  </pre>
                  <button type="button" onClick={handleCopyRaw} style={{
                    marginTop: 8, padding: '5px 10px', borderRadius: 6, border: `1px solid ${t.inputBorder}`,
                    background: 'transparent', color: t.textSecondary, fontSize: 11.5, fontWeight: 600,
                    cursor: 'pointer', fontFamily: 'Inter, sans-serif',
                  }}>
                    {copied ? '¡Copiado!' : 'Copiar'}
                  </button>
                </div>
              )}
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 10 }}>
            {busy && (
              <>
                <span style={{ fontSize: 12, color: t.textMuted, fontVariantNumeric: 'tabular-nums' }}>
                  Generando… {formatElapsed(elapsedMs)}
                </span>
                <button type="button" onClick={handleCancel} style={{
                  padding: '7px 14px', borderRadius: 7, border: `1px solid ${t.inputBorder}`,
                  background: 'transparent', color: t.textSecondary, fontSize: 12.5, fontWeight: 600,
                  cursor: 'pointer', fontFamily: 'Inter, sans-serif',
                }}>
                  Cancelar
                </button>
              </>
            )}
            {!busy && (
              <button type="submit" disabled={!prompt.trim()} style={{
                padding: '7px 16px', borderRadius: 7, border: 'none',
                background: '#6366f1', color: '#fff', fontSize: 12.5, fontWeight: 600,
                cursor: prompt.trim() ? 'pointer' : 'not-allowed', opacity: prompt.trim() ? 1 : 0.6,
                fontFamily: 'Inter, sans-serif',
              }}>
                Generar
              </button>
            )}
          </div>
        </form>
      </div>
    </Overlay>
  )
}

function CloseIcon() {
  return <svg width="14" height="14" viewBox="0 0 14 14" fill="none"
    stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
    <path d="M2 2l10 10M12 2L2 12" />
  </svg>
}
