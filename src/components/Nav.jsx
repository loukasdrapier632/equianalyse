// Bandeau supérieur vert Equidia : logo + onglets + bouton suivis.
import { useApp } from './AppContext.jsx'

const TABS = [
  ['aujourdhui', "Aujourd'hui"],
  ['recherche', 'Recherche'],
  ['journal', 'Journal'],
  ['archives', 'Archives'],
  ['data', 'Data'],
]

export default function Nav() {
  const { tab, setTab, watchlistOpen, setWatchlistOpen } = useApp()
  return (
    <header className="banner-green sticky top-0 z-40 shadow-md">
      <div className="max-w-6xl mx-auto px-3 sm:px-4">
        <div className="flex items-center justify-between h-14">
          <button onClick={() => setTab('aujourdhui')} className="heading text-xl sm:text-2xl font-semibold tracking-wider">
            🏇 Equi<span className="text-gold">Analyse</span>
          </button>
          <button
            onClick={() => setWatchlistOpen(!watchlistOpen)}
            className={`chip border ${watchlistOpen ? 'bg-gold text-ink border-gold' : 'border-white/30 text-white hover:bg-white/10'}`}
            title="Mes chevaux suivis"
          >
            🔖 Suivis
          </button>
        </div>
        <nav className="flex gap-1 overflow-x-auto pb-2 -mb-px">
          {TABS.map(([id, label]) => (
            <button
              key={id}
              onClick={() => setTab(id)}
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
