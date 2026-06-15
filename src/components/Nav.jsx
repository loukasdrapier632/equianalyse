// Bandeau supérieur vert Equidia : logo + onglets + thème + alertes + suivis.
// Desktop (md+) : barre d'onglets horizontale. Mobile : bouton ☰ → tiroir latéral.
import { useEffect, useState } from 'react'
import { useApp } from './AppContext.jsx'
import { getTheme, setTheme } from '../services/theme.js'
import { prefetchTab } from '../services/prefetch.js'
import { onAlertsChange, unreadCount } from '../services/alerts.js'

// [id, label, icône]
const TABS = [
  ['aujourdhui', "Aujourd'hui", '📅'],
  ['recherche', 'Recherche', '🔍'],
  ['hommeschevaux', 'Homme/Chevaux', '👤'],
  ['quinte', 'Quinté+', '➕'],
  ['baisses', 'Baisses', '📉'],
  ['tendances', 'Tendances', '🔥'],
  ['analyseia', 'Analyse IA', '🤖'],
  ['fiabilite', 'Fiabilité', '🎯'],
  ['media', 'Média', '📰'],
  ['papier', 'Papier', '📝'],
  ['journal', 'Journal', '📓'],
  ['archives', 'Archives', '🗂️'],
  ['data', 'Data', '📊'],
]
// Onglets mis en avant dans le tiroir mobile (le reste va sous « Plus »).
const PRIMARY = ['aujourdhui', 'quinte', 'baisses', 'tendances', 'analyseia']

export default function Nav() {
  const { tab, setTab, watchlistOpen, setWatchlistOpen, alertsOpen, setAlertsOpen } = useApp()
  const [theme, setThemeState] = useState(getTheme())
  const [unread, setUnread] = useState(unreadCount())
  const [menuOpen, setMenuOpen] = useState(false)
  useEffect(() => onAlertsChange(() => setUnread(unreadCount())), [])
  // Échap ferme le tiroir ; on bloque le scroll de fond tant qu'il est ouvert.
  useEffect(() => {
    if (!menuOpen) return
    const onKey = (e) => e.key === 'Escape' && setMenuOpen(false)
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev }
  }, [menuOpen])

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    setThemeState(next)
  }
  const go = (id) => { setTab(id); setMenuOpen(false) }

  const primary = TABS.filter(([id]) => PRIMARY.includes(id))
  const rest = TABS.filter(([id]) => !PRIMARY.includes(id))

  const DrawerItem = ([id, label, icon]) => (
    <button
      key={id}
      onClick={() => go(id)}
      onPointerDown={() => prefetchTab(id)}
      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left transition ${
        tab === id ? 'bg-gold text-ink font-semibold' : 'text-ink hover:bg-page'
      }`}
    >
      <span className="text-lg w-6 text-center">{icon}</span>
      <span className="heading text-sm">{label}</span>
    </button>
  )

  return (
    <header className="banner-green sticky top-0 z-40 shadow-md">
      <div className="max-w-6xl mx-auto px-3 sm:px-4">
        <div className="flex items-center justify-between h-14">
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setMenuOpen(true)}
              className="md:hidden chip border border-white/30 text-white hover:bg-white/10 text-lg leading-none"
              title="Menu"
              aria-label="Ouvrir le menu"
            >
              ☰
            </button>
            <button onClick={() => setTab('aujourdhui')} className="heading text-xl sm:text-2xl font-semibold tracking-wider">
              🏇 Equi<span className="text-gold">Analyse</span>
            </button>
          </div>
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
              🔖 <span className="hidden sm:inline">Suivis</span>
            </button>
          </div>
        </div>
        {/* Barre d'onglets : desktop uniquement (mobile = tiroir ☰). */}
        <nav className="hidden md:flex gap-1 overflow-x-auto pb-2 -mb-px">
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

      {/* Tiroir de navigation mobile */}
      {menuOpen && (
        <div className="fixed inset-0 z-50 md:hidden" onClick={() => setMenuOpen(false)}>
          <div className="absolute inset-0 bg-ink/40" />
          <aside className="relative w-72 max-w-[82%] bg-surface h-full shadow-2xl flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="banner-green px-4 py-3 flex items-center justify-between">
              <span className="heading text-lg">Navigation</span>
              <button onClick={() => setMenuOpen(false)} className="text-white/80 hover:text-white text-xl" aria-label="Fermer">✕</button>
            </div>
            <nav className="flex-1 overflow-y-auto p-3">
              <div className="text-[11px] uppercase tracking-wide text-muted font-semibold px-2 mb-1">Principaux</div>
              {primary.map(DrawerItem)}
              <div className="text-[11px] uppercase tracking-wide text-muted font-semibold px-2 mt-4 mb-1">Plus</div>
              {rest.map(DrawerItem)}
            </nav>
          </aside>
        </div>
      )}
    </header>
  )
}
