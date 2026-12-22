import { supabase } from '../lib/supabase'
import { useTheme } from '../theme'
import { ADMIN_EMAIL } from '../hooks/useAuth'

export function PendingApproval({ email }: { email: string | null | undefined }) {
  const t = useTheme()

  async function handleLogout() {
    await supabase.auth.signOut()
  }

  return (
    <div style={{
      minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: t.canvas, fontFamily: 'Inter, sans-serif', padding: 24,
    }}>
      <div style={{
        background: t.cardBg, backdropFilter: 'blur(16px)',
        border: `1px solid ${t.surfaceBorder}`, borderRadius: 16,
        padding: '48px 44px', textAlign: 'center', maxWidth: 380, width: '100%',
        boxShadow: t.panelShadow,
      }}>
        <div style={{
          width: 48, height: 48, borderRadius: 12, margin: '0 auto 20px',
          background: 'linear-gradient(135deg,#f59e0b 0%,#ef4444 100%)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: 22,
        }}>⏳</div>

        <h1 style={{ color: t.cardTitle, fontSize: 20, fontWeight: 700, marginBottom: 8, letterSpacing: '-0.4px' }}>
          Cuenta pendiente de aprobación
        </h1>
        <p style={{ color: t.cardSub, fontSize: 14, marginBottom: 6, lineHeight: 1.5 }}>
          Tu cuenta <strong>{email}</strong> todavía no fue autorizada para usar Deriva.
        </p>
        <p style={{ color: t.cardHint, fontSize: 13, marginBottom: 28, lineHeight: 1.5 }}>
          {ADMIN_EMAIL ? `Escribile a ${ADMIN_EMAIL} para pedir acceso.` : 'Contactá al administrador para pedir acceso.'}
        </p>

        <button onClick={handleLogout} style={{
          width: '100%', padding: '10px 16px', borderRadius: 9,
          background: t.elemBg, border: `1px solid ${t.elemBorder}`,
          fontSize: 13.5, fontWeight: 600, color: t.elemColor,
          cursor: 'pointer', fontFamily: 'Inter, sans-serif',
        }}>
          Cerrar sesión
        </button>
      </div>
    </div>
  )
}
