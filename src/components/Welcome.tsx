import { useTheme } from '../theme'

export function Welcome() {
  const t = useTheme()
  return (
    <div style={{
      position: 'fixed', inset: 0,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      pointerEvents: 'none', zIndex: 10,
    }}>
      <div style={{
        background: t.cardBg,
        backdropFilter: 'blur(16px)',
        border: `1px solid ${t.surfaceBorder}`,
        borderRadius: 16, padding: '40px 48px',
        textAlign: 'center', maxWidth: 400,
        fontFamily: 'Inter, sans-serif',
      }}>
        <div style={{ marginBottom: 20, display: 'flex', justifyContent: 'center' }}>
          <svg width="48" height="48" viewBox="0 0 48 48" fill="none">
            <circle cx="16" cy="24" r="10" fill="rgba(99,102,241,0.25)" stroke="#6366f1" strokeWidth="2" />
            <rect x="26" y="16" width="16" height="12" rx="2" fill="rgba(16,185,129,0.25)" stroke="#10b981" strokeWidth="2" />
            <line x1="26" y1="24" x2="36" y2="24" stroke="#6366f1" strokeWidth="1.5" strokeDasharray="2 2" />
          </svg>
        </div>
        <h1 style={{ color: t.cardTitle, fontSize: 24, fontWeight: 700, marginBottom: 8, letterSpacing: '-0.5px' }}>
          Bienvenido a Deriva
        </h1>
        <p style={{ color: t.cardSub, fontSize: 14, marginBottom: 6, lineHeight: 1.5 }}>
          Un lienzo infinito para visualizar ideas y conexiones.
        </p>
        <p style={{ color: t.cardHint, fontSize: 13, marginBottom: 24, lineHeight: 1.5 }}>
          Arrastrá una forma desde la barra lateral al lienzo.
        </p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'center' }}>
          <Shortcut icon="▭" desc="Arrastrá formas al lienzo y conectalas entre sí" t={t} />
          <Shortcut icon="↩" desc="Ctrl+Z / Ctrl+Y para deshacer y rehacer" t={t} />
          <Shortcut icon="⧉" desc="Ctrl+C/V/D para copiar, pegar y duplicar" t={t} />
          <Shortcut icon="⇱" desc="Compartí el lienzo con otras personas" t={t} />
        </div>
      </div>
    </div>
  )
}

function Shortcut({ icon, desc, t }: { icon: string; desc: string; t: ReturnType<typeof useTheme> }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: t.textSecondary }}>
      <kbd style={{
        background: t.kbdBg,
        border: `1px solid ${t.kbdBorder}`,
        borderRadius: 6, padding: '3px 10px', fontSize: 14,
        color: t.elemColor, fontFamily: 'Inter, sans-serif',
      }}>{icon}</kbd>
      <span>{desc}</span>
    </div>
  )
}
