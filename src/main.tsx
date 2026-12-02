import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import favicon from './assets/favicon.svg?inline'
import './index.css'
import App from './App.tsx'
import { completeSignInPopup } from './sync/oauth'

// Set from the bundle (as a data URL) so the built single-file HTML needs no separate icon file.
const icon = document.createElement('link')
icon.rel = 'icon'
icon.type = 'image/svg+xml'
icon.href = favicon
document.head.append(icon)

// A cloud sign-in popup returning here hands its result to the app window instead of starting the app.
if (!completeSignInPopup()) {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}
