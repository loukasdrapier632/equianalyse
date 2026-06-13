import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import './index.css'
import { syncFromSupabase } from './services/storage.js'
import { initTheme } from './services/theme.js'

initTheme()
syncFromSupabase()

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)

// PWA : installable + démarrage hors-ligne du shell (le SW n'intercepte jamais /api).
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}))
}
