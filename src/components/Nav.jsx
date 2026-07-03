// Bandeau supérieur vert Equidia : logo + thème + alertes + suivis.
// Desktop (md+) : barre d'onglets horizontale sous le bandeau.
// Mobile : barre d'onglets FIXE EN BAS (façon app iOS) — 4 onglets au pouce + « Plus »
// qui ouvre une feuille listant tous les onglets. Navigation en 1 tap.
import { useEffect, useState } from 'react'
import { useApp } from './AppContext.jsx'
import { getTheme, setTheme } from '../services/theme.js'
import { prefetchTab } from '../services/prefetch.js'
import { onAlertsChange, unreadCount } from '../services/alerts.js'

// [id, label, icône]
const TABS = [
  ['aujourdhui', "Aujourd'hui", '📅'],
  ['majournee', 'Ma journée', '☀️'],
  ['recherche', 'Recherche', '🔍'],
  ['hommeschevaux', 'Homme/Chevaux', '👤'],
  ['baisses', 'Baisses', '📉'],
  ['racheter', 'À racheter', '⭐'],
  ['malchance', 'Malchance', '🍀'],
  ['platia', 'Analyse IA', '🤖'],
  ['debuts', 'Débuts', '🌱'],
  ['engagements', 'Engagements', '📋'],
  ['media', 'Média', '📰'],
  ['papier', 'Papier', '📝'],
  ['journal', 'Journal', '📓'],
  ['data', 'Data', '📊'],
]
// Onglets directement accessibles dans la barre du bas (le reste va sous « Plus »).
const BOTTOM = ['aujourdhui', 'majournee', 'platia', 'recherche']

export default function Nav() {
  const { tab, setTab, watchlistOpen, setWatchlistOpen, alertsOpen, setAlertsOpen } = useApp()
  const [theme, setThemeState] = useState(getTheme())
  const [unread, setUnread] = useState(unreadCount())
  const [sheetOpen, setSheetOpen] = useState(false) // feuille « Plus » (mobile)
  const [installPrompt, setInstallPrompt] = useState(null) // PWA : event beforeinstallprompt
  useEffect(() => onAlertsChange(() => setUnread(unreadCount())), [])

  // PWA installable : on capture l'événement (Chrome/Edge/Android) pour proposer un
  // bouton « Installer » maison. iOS Safari ne déclenche rien → bouton masqué (l'ajout
  // à l'écran d'accueil s'y fait via Partager, déjà géré par les meta apple-*).
  useEffect(() => {
    const onPrompt = (e) => { e.preventDefault(); setInstallPrompt(e) }
    const onInstalled = () => setInstallPrompt(null)
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  const install = async () => {
    if (!installPrompt) return
    installPrompt.prompt()
    await installPrompt.userChoice.catch(() => {})
    setInstallPrompt(null)
  }
  // Échap ferme la feuille ; on bloque le scroll de fond tant qu'elle est ouverte.
  useEffect(() => {
    if (!sheetOpen) return
    const onKey = (e) => e.key === 'Escape' && setSheetOpen(false)
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev }
  }, [sheetOpen])

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    setThemeState(next)
  }
  const go = (id) => { setTab(id); setSheetOpen(false) }

  const bottom = BOTTOM.map((id) => TABS.find(([t]) => t === id)).filter(Boolean)
  // « Plus » est actif quand l'onglet courant n'est pas dans la barre du bas.
  const moreActive = !BOTTOM.includes(tab)

  return (
    <>
      <header className="banner-green sticky top-0 z-40 shadow-md pt-[env(safe-area-inset-top)] no-print">
        <div className="max-w-6xl mx-auto px-3 sm:px-4">
          <div className="flex items-center justify-between h-14">
            <button onClick={() => setTab('aujourdhui')} className="heading text-xl sm:text-2xl font-semibold tracking-wider">
              🏇 Equi<span className="text-gold">Analyse</span>
            </button>
            <div className="flex items-center gap-2">
              {installPrompt && (
                <button
                  onClick={install}
                  className="chip border border-gold bg-gold/20 text-white hover:bg-gold/30"
                  title="Installer EquiAnalyse comme une application"
                >
                  ⬇️<span className="hidden sm:inline ml-1">Installer</span>
                </button>
              )}
              <button
                onClick={() => window.dispatchEvent(new Event('ea2:palette'))}
                className="chip hidden md:inline-flex border border-white/30 text-white hover:bg-white/10"
                title="Recherche rapide (Ctrl+K) : chevaux et onglets"
              >
                🔍 <span className="ml-1 opacity-75">Ctrl+K</span>
              </button>
              <button
                onClick={toggleTheme}
                className="chip border border-white/30 text-white hover:bg-white/10"
                title={theme === 'dark' ? 'Passer en thème clair' : 'Passer en thème sombre'}
              >
                {theme === 'dark' ? '☀️' : '🌙'}<span className="hidden sm:inline ml-1">{theme === 'dark' ? 'Clair' : 'Sombre'}</span>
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
          {/* Barre d'onglets : desktop uniquement (mobile = barre du bas).
              Les onglets passent à la ligne (wrap) pour rester tous sur le bandeau vert,
              sans barre de défilement horizontale. */}
          <nav className="hidden md:flex flex-wrap gap-x-1 gap-y-1 pb-2">
            {TABS.map(([id, label]) => (
              <button
                key={id}
                onClick={() => setTab(id)}
                onPointerDown={() => prefetchTab(id)}
                className={`heading text-sm px-3 py-1.5 rounded-lg whitespace-nowrap transition ${
                  tab === id ? 'bg-gold text-ink font-semibold' : 'text-white/85 hover:bg-white/10'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>
        </div>
      </header>

      {/* Barre d'onglets fixe en bas (mobile uniquement) */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-surface border-t border-line shadow-[0_-2px_10px_rgba(0,0,0,0.08)] pb-[env(safe-area-inset-bottom)] no-print">
        <div className="flex items-stretch">
          {bottom.map(([id, label, icon]) => (
            <TabButton key={id} active={tab === id} icon={icon} label={label} onClick={() => go(id)} onPrefetch={() => prefetchTab(id)} />
          ))}
          <TabButton active={moreActive} icon="☰" label="Plus" onClick={() => setSheetOpen(true)} />
        </div>
      </nav>

      {/* Feuille « Plus » : tous les onglets, en grille, ancrée en bas. */}
      {sheetOpen && (
        <div className="md:hidden fixed inset-0 z-50" onClick={() => setSheetOpen(false)}>
          <div className="absolute inset-0 bg-ink/40" />
          <div
            className="absolute inset-x-0 bottom-0 bg-surface rounded-t-2xl shadow-2xl max-h-[80vh] overflow-y-auto pb-[env(safe-area-inset-bottom)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 pt-3 pb-2 sticky top-0 bg-surface">
              <span className="heading text-base text-green-deep">Tous les onglets</span>
              <button onClick={() => setSheetOpen(false)} className="text-muted hover:text-ink text-xl px-2 -mr-2" aria-label="Fermer">✕</button>
            </div>
            <div className="grid grid-cols-3 gap-2 p-3 pt-1">
              {TABS.map(([id, label, icon]) => (
                <button
                  key={id}
                  onClick={() => go(id)}
                  onPointerDown={() => prefetchTab(id)}
                  className={`flex flex-col items-center justify-center gap-1 rounded-xl py-3 px-1 text-center transition ${
                    tab === id ? 'bg-gold text-ink font-semibold' : 'bg-page text-ink hover:bg-green-soft'
                  }`}
                >
                  <span className="text-2xl leading-none">{icon}</span>
                  <span className="heading text-[11px] leading-tight">{label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  )
}

// Bouton de la barre du bas : icône + libellé, cible tactile ≥ 56px de haut.
function TabButton({ active, icon, label, onClick, onPrefetch }) {
  return (
    <button
      onClick={onClick}
      onPointerDown={onPrefetch}
      className={`flex-1 flex flex-col items-center justify-center gap-0.5 min-h-[56px] py-1.5 transition ${
        active ? 'text-green-deep' : 'text-muted'
      }`}
      aria-current={active ? 'page' : undefined}
    >
      <span className={`text-xl leading-none ${active ? 'scale-110' : ''} transition-transform`}>{icon}</span>
      <span className={`text-[10px] leading-none ${active ? 'font-semibold' : ''}`}>{label}</span>
    </button>
  )
}
