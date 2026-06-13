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
