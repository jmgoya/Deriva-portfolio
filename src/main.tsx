import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Fuentes del selector de tipografía (ver FONTS en PropertiesPanel).
// Todas son de uso libre (SIL Open Font License / Apache 2.0) vía fontsource.
import '@fontsource/inter/400.css'
import '@fontsource/lato/400.css'
import '@fontsource/open-sans/400.css'
import '@fontsource/roboto/400.css'
import '@fontsource/oswald/400.css'
import '@fontsource/playfair-display/400.css'
import '@fontsource/merriweather/400.css'
import '@fontsource/libre-baskerville/400.css'
import '@fontsource/lora/400.css'
import '@fontsource/cormorant-garamond/400.css'
import '@fontsource/space-mono/400.css'
import '@fontsource/roboto-mono/400.css'
import '@fontsource/pacifico/400.css'
import '@fontsource/dancing-script/400.css'
import '@fontsource/great-vibes/400.css'
import '@fontsource/caveat/400.css'
import '@fontsource/indie-flower/400.css'
import '@fontsource/architects-daughter/400.css'
import '@fontsource/patrick-hand/400.css'
import '@fontsource/comic-neue/400.css'
import './index.css'
import App from './App'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
