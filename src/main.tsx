import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import favicon from './assets/favicon.svg?inline'
import './index.css'
import App from './App.tsx'
import { isNativeApp } from './native'
import { completeSignInPopup } from './sync/oauth'
import { followVisibleScreen } from './visibleScreen'

// Set from the bundle (as a data URL) so the built single-file HTML needs no separate icon file.
const icon = document.createElement('link')
icon.rel = 'icon'
icon.type = 'image/svg+xml'
icon.href = favicon
document.head.append(icon)

// A cloud sign-in popup returning here hands its result to the app window instead of starting the app.
if (!completeSignInPopup()) {
  // Caches the whole app after the first visit so it works offline (built site only; see vite.config.ts).
  // The phone apps carry their files with them, so they don't need it.
  if (import.meta.env.PROD && !isNativeApp && 'serviceWorker' in navigator) {
    void navigator.serviceWorker.register('./sw.js').catch(() => {})
  }
  followVisibleScreen()
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}
