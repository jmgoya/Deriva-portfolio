import { useCanvasStore } from './store'

export type ThemeMode = 'dark' | 'light'

export interface Theme {
  mode: ThemeMode
  // canvas
  canvas: string
  canvasDot: string
  // surfaces (sidebar, panel)
  surfaceBg: string
  surfaceBorder: string
  panelShadow: string
  // text levels
  textPrimary: string
  textSecondary: string
  textMuted: string
  // interactive elements (buttons, etc.)
  elemBg: string
  elemBorder: string
  elemColor: string
  elemDisabled: string
  // separators
  divider: string
  // accent
  accent: string
  accentBg: string
  accentText: string
  // inputs / compact controls
  inputBg: string
  inputBorder: string
  // popovers (color picker, font dropdown)
  popoverBg: string
  popoverBorder: string
  popoverText: string
  // welcome card
  cardBg: string
  cardTitle: string
  cardSub: string
  cardHint: string
  kbdBg: string
  kbdBorder: string
}

export const darkTheme: Theme = {
  mode: 'dark',
  canvas: '#13131f',
  canvasDot: 'rgba(255,255,255,0.045)',
  surfaceBg: 'rgba(12,12,22,0.97)',
  surfaceBorder: 'rgba(255,255,255,0.07)',
  panelShadow: '0 8px 40px rgba(0,0,0,0.7)',
  textPrimary: 'rgba(255,255,255,0.85)',
  textSecondary: 'rgba(255,255,255,0.55)',
  textMuted: 'rgba(255,255,255,0.3)',
  elemBg: 'rgba(255,255,255,0.05)',
  elemBorder: 'rgba(255,255,255,0.08)',
  elemColor: 'rgba(255,255,255,0.72)',
  elemDisabled: 'rgba(255,255,255,0.18)',
  divider: 'rgba(255,255,255,0.08)',
  accent: '#6366f1',
  accentBg: 'rgba(99,102,241,0.25)',
  accentText: '#a5b4fc',
  inputBg: 'rgba(255,255,255,0.07)',
  inputBorder: 'rgba(255,255,255,0.09)',
  popoverBg: '#101020',
  popoverBorder: 'rgba(255,255,255,0.11)',
  popoverText: 'rgba(255,255,255,0.78)',
  cardBg: 'rgba(22,22,40,0.88)',
  cardTitle: '#e0e7ff',
  cardSub: 'rgba(255,255,255,0.55)',
  cardHint: 'rgba(165,180,252,0.85)',
  kbdBg: 'rgba(255,255,255,0.07)',
  kbdBorder: 'rgba(255,255,255,0.15)',
}

export const lightTheme: Theme = {
  mode: 'light',
  canvas: '#f0f0f8',
  canvasDot: 'rgba(0,0,0,0.055)',
  surfaceBg: 'rgba(250,250,255,0.97)',
  surfaceBorder: 'rgba(0,0,0,0.08)',
  panelShadow: '0 8px 40px rgba(0,0,0,0.14)',
  textPrimary: 'rgba(15,15,35,0.85)',
  textSecondary: 'rgba(15,15,35,0.55)',
  textMuted: 'rgba(15,15,35,0.38)',
  elemBg: 'rgba(0,0,0,0.04)',
  elemBorder: 'rgba(0,0,0,0.1)',
  elemColor: 'rgba(15,15,35,0.68)',
  elemDisabled: 'rgba(15,15,35,0.2)',
  divider: 'rgba(0,0,0,0.08)',
  accent: '#4f46e5',
  accentBg: 'rgba(79,70,229,0.12)',
  accentText: '#4f46e5',
  inputBg: 'rgba(0,0,0,0.04)',
  inputBorder: 'rgba(0,0,0,0.1)',
  popoverBg: '#ffffff',
  popoverBorder: 'rgba(0,0,0,0.12)',
  popoverText: 'rgba(15,15,35,0.78)',
  cardBg: 'rgba(255,255,255,0.92)',
  cardTitle: '#1a1a3e',
  cardSub: 'rgba(15,15,35,0.55)',
  cardHint: '#4f46e5',
  kbdBg: 'rgba(0,0,0,0.05)',
  kbdBorder: 'rgba(0,0,0,0.12)',
}

export function useTheme(): Theme {
  const mode = useCanvasStore((s) => s.theme)
  return mode === 'dark' ? darkTheme : lightTheme
}
