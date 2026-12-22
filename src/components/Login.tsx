import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useTheme } from '../theme'
import { getOrCreateGuestBoardId } from '../lib/guestBoard'

export function Login() {
  const t = useTheme()
  const navigate = useNavigate()
  const [loading, setLoading] = useState(false)
  const [error, setError]     = useState<string | null>(null)

  async function handleGoogleLogin() {
    setLoading(true)
    setError(null)
    const { error: err } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin },
    })
    if (err) { setError(err.message); setLoading(false) }
  }

  async function handleGuestBoard() {
    setLoading(true)
    setError(null)
    try {
      const id = await getOrCreateGuestBoardId()
      navigate(`/board/${id}`)
    } catch {
      setError('No se pudo crear el lienzo de invitado. Probá de nuevo.')
      setLoading(false)
    }
  }

  return (
    <div style={{
      minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: t.canvas, fontFamily: 'Inter, sans-serif', padding: 24,
    }}>
      <div style={{
        background: t.cardBg, backdropFilter: 'blur(16px)',
        border: `1px solid ${t.surfaceBorder}`, borderRadius: 16,
        padding: '48px 44px', textAlign: 'center', maxWidth: 360, width: '100%',
        boxShadow: t.panelShadow,
      }}>
        <div style={{
          width: 48, height: 48, borderRadius: 12, margin: '0 auto 20px',
          background: 'linear-gradient(135deg,#6366f1 0%,#8b5cf6 100%)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: 20, fontWeight: 800, color: '#fff',
        }}>D</div>

        <h1 style={{ color: t.cardTitle, fontSize: 22, fontWeight: 700, marginBottom: 8, letterSpacing: '-0.4px' }}>
          Bienvenido a Deriva
        </h1>
        <p style={{ color: t.cardSub, fontSize: 14, marginBottom: 28, lineHeight: 1.5 }}>
          Iniciá sesión para acceder a tus lienzos.
        </p>

        <button onClick={handleGoogleLogin} disabled={loading} style={{
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10,
          width: '100%', padding: '11px 16px', borderRadius: 9,
          background: '#fff', border: '1px solid rgba(0,0,0,0.12)',
          fontSize: 14, fontWeight: 600, color: '#1f1f1f',
          cursor: loading ? 'not-allowed' : 'pointer', opacity: loading ? 0.7 : 1,
          fontFamily: 'Inter, sans-serif',
        }}>
          <GoogleIcon />
          {loading ? 'Redirigiendo…' : 'Continuar con Google'}
        </button>

        {error && (
          <p style={{ color: 'rgba(248,113,113,0.9)', fontSize: 12.5, marginTop: 14, lineHeight: 1.4 }}>
            {error}
          </p>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '20px 0' }}>
          <div style={{ flex: 1, height: 1, background: t.surfaceBorder }} />
          <span style={{ fontSize: 11.5, color: t.textMuted }}>o</span>
          <div style={{ flex: 1, height: 1, background: t.surfaceBorder }} />
        </div>

        <button onClick={handleGuestBoard} disabled={loading} style={{
          width: '100%', padding: '10px 16px', borderRadius: 9,
          background: 'transparent', border: `1px dashed ${t.surfaceBorder}`,
          fontSize: 13, fontWeight: 600, color: t.cardSub,
          cursor: loading ? 'not-allowed' : 'pointer', opacity: loading ? 0.7 : 1,
          fontFamily: 'Inter, sans-serif',
        }}>
          Probar sin registrarte
        </button>
        <p style={{ color: t.textMuted, fontSize: 11.5, marginTop: 10, lineHeight: 1.4 }}>
          Se crea un lienzo temporal solo para vos, sin necesidad de cuenta. Puede eliminarse después de 24hs — exportalo (menú Exportar) si querés conservarlo.
        </p>
      </div>
    </div>
  )
}

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18">
      <path fill="#4285F4" d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844a4.14 4.14 0 01-1.796 2.716v2.259h2.908c1.702-1.567 2.684-3.875 2.684-6.615z" />
      <path fill="#34A853" d="M9 18c2.43 0 4.467-.806 5.956-2.184l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 009 18z" />
      <path fill="#FBBC05" d="M3.964 10.706A5.41 5.41 0 013.682 9c0-.593.102-1.17.282-1.706V4.962H.957A8.996 8.996 0 000 9c0 1.452.348 2.827.957 4.038l3.007-2.332z" />
      <path fill="#EA4335" d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 00.957 4.962L3.964 7.294C4.672 5.167 6.656 3.58 9 3.58z" />
    </svg>
  )
}
