import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import './index.css'
import { syncFromSupabase } from './services/storage.js'
import { reloadWatchlist } from './services/watchlist.js'
import { reloadJournal } from './services/journal.js'
import { reloadRatings } from './services/ratings.js'
import { reloadHorsesDB } from './services/horsesDB.js'
import { reloadOdds } from './services/odds.js'
import { reloadPapier } from './services/papier.js'
import { initTheme } from './services/theme.js'

initTheme()

// Recharge les caches mémoire des services depuis le localStorage fusionné, puis
// notifie les composants déjà montés (utile si la sync finit après le 1er rendu).
function hydrate() {
  reloadWatchlist(); reloadJournal(); reloadRatings(); reloadHorsesDB(); reloadOdds(); reloadPapier()
}

function mount() {
  ReactDOM.createRoot(document.getElementById('root')).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  )
}

// On laisse la réconciliation Supabase se terminer avant le 1er rendu (pour que
// les données des autres appareils s'affichent dès le lancement), mais sans
// jamais bloquer plus de 3,5 s : hors-ligne ou réseau lent → on affiche le local
// et la sync (qui ré-hydrate quand elle finit) rattrapera ensuite.
const synced = syncFromSupabase().then(hydrate).catch(() => {})
Promise.race([synced, new Promise((r) => setTimeout(r, 3500))]).finally(mount)

// PWA : installable + démarrage hors-ligne du shell (le SW n'intercepte jamais /api).
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}))
}
