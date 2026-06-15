// Bandeau supérieur vert Equidia : logo + onglets + thème + alertes + suivis.
import { useEffect, useState } from 'react'
import { useApp } from './AppContext.jsx'
import { getTheme, setTheme } from '../services/theme.js'
import { prefetchTab } from '../services/prefetch.js'
import { onAlertsChange, unreadCount } from '../services/alerts.js'

const TABS = [
  ['aujourdhui', "Aujourd'hui"],
  ['recherche', 'Recherche'],
  ['hommeschevaux', 'Homme/Chevaux'],
  ['baisses', 'Baisses'],
  ['analyseia', 'Analyse IA'],
  ['fiabilite', 'Fiabilité'],
  ['media', 'Média'],
  ['papier', 'Papier'],
  ['journal', 'Journal'],
  ['archives', 'Archives'],
  ['data', 'Data'],
]

export default function Nav() {
  const { tab, setTab, watchlistOpen, setWatchlistOpen, alertsOpen, setAlertsOpen } = useApp()
  const [theme, setThemeState] = useState(getTheme())
  const [unread, setUnread] = useState(unreadCount())
  useEffect(() => onAlertsChange(() => setUnread(unreadCount())), [])
  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    setThemeState(next)
  }
  return (
    <header className="banner-green sticky top-0 z-40 shadow-md">
      <div className="max-w-6xl mx-auto px-3 sm:px-4">
        <div className="flex items-center justify-between h-14">
          <button onClick={() => setTab('aujourdhui')} className="heading text-xl sm:text-2xl font-semibold tracking-wider">
            🏇 Equi<span className="text-gold">Analyse</span>
          </button>
          <div className="flex items-center gap-2">
            <button
              onClick={toggleTheme}
              className="chip border border-white/30 text-white hover:bg-white/10"
              title={theme === 'dark' ? 'Passer en thème clair' : 'Passer en thème sombre'}
            >
              {theme === 'dark' ? '☀️ Clair' : '🌙 Sombre'}
            </button>
            <button
              onClick={() => setAlertsOpen(!alertsOpen)}
              className={`chip relative border ${alertsOpen ? 'bg-gold text-ink border-gold' : 'border-white/30 text-white hover:bg-white/10'}`}
              title="Alertes chute de cote"
            >
              🔔
              {unread > 0 && (
                <span className="absolute -top-1.5 -right-1.5 min-w-4 h-4 px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center">
                  {unread > 9 ? '9+' : unread}
                </span>
              )}
            </button>
            <button
              onClick={() => setWatchlistOpen(!watchlistOpen)}
              className={`chip border ${watchlistOpen ? 'bg-gold text-ink border-gold' : 'border-white/30 text-white hover:bg-white/10'}`}
              title="Mes chevaux suivis"
            >
              🔖 Suivis
            </button>
          </div>
        </div>
        <nav className="flex gap-1 overflow-x-auto pb-2 -mb-px">
          {TABS.map(([id, label]) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              onPointerDown={() => prefetchTab(id)}
              className={`heading text-sm px-4 py-1.5 rounded-t-lg whitespace-nowrap transition ${
                tab === id ? 'bg-gold text-ink font-semibold' : 'text-white/85 hover:bg-white/10'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>
      </div>
    </header>
  )
}
