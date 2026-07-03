import { lazy, Suspense, useEffect } from 'react'
import { AppProvider, useApp } from './components/AppContext.jsx'
import Nav from './components/Nav.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import WatchlistPanel from './components/WatchlistPanel.jsx'
import AlertsPanel from './components/AlertsPanel.jsx'
import ReplayPanel from './components/ReplayPanel.jsx'
import CommandPalette from './components/CommandPalette.jsx'
import { Spinner } from './components/ui.jsx'
import { load, prefetchAll } from './services/prefetch.js'
import Today from './tabs/Today.jsx'

// Today reste chargé d'emblée (onglet par défaut/prioritaire). Tout le reste est
// découpé en chunks chargés à la demande : ça sort Recharts et les grosses vues
// du bundle initial (cold start Render + PWA iPhone). Les loaders viennent de
// prefetch.js pour que le préchargement vise EXACTEMENT les chunks de lazy().
const CourseView = lazy(load.CourseView)
const RaceCard = lazy(load.RaceCard)
const HorseSheet = lazy(load.HorseSheet)
const PersonSheet = lazy(load.PersonSheet)
const ArchivedRace = lazy(load.ArchivedRace)
const ReunionRecap = lazy(load.ReunionRecap)
const Search = lazy(load.recherche)
const HommeChevaux = lazy(load.hommeschevaux)
const BaisseCote = lazy(load.baisses)
const Racheter = lazy(load.racheter)
const Malchance = lazy(load.malchance)
const MaJournee = lazy(load.majournee)
const PlatIA = lazy(load.platia)
const Debuts = lazy(load.debuts)
const Engagements = lazy(load.engagements)
const Media = lazy(load.media)
const Papier = lazy(load.papier)
const Journal = lazy(load.journal)
const Data = lazy(load.data)

const TABS = { aujourdhui: Today, recherche: Search, hommeschevaux: HommeChevaux, baisses: BaisseCote, racheter: Racheter, malchance: Malchance, majournee: MaJournee, platia: PlatIA, debuts: Debuts, engagements: Engagements, media: Media, papier: Papier, journal: Journal, data: Data }

function Main() {
  const { tab, stack } = useApp()
  const top = stack[stack.length - 1]
  const TabComp = TABS[tab] || Today
  return (
    <main className="max-w-6xl mx-auto px-3 sm:px-4 py-4 pb-[calc(5rem+env(safe-area-inset-bottom))] md:pb-16">
      <ErrorBoundary key={tab + stack.length}>
        <Suspense fallback={<Spinner />}>
          {!top && <TabComp />}
          {top?.kind === 'course' && <CourseView course={top.course} />}
          {top?.kind === 'raceCard' && <RaceCard course={top.course} />}
          {top?.kind === 'horse' && <HorseSheet nom={top.nom} perfCtx={top.perfCtx} />}
          {top?.kind === 'person' && <PersonSheet personKind={top.personKind} nom={top.nom} genyId={top.genyId} />}
          {top?.kind === 'archivedRace' && <ArchivedRace race={top.race} highlight={top.highlight} />}
          {top?.kind === 'reunionRecap' && <ReunionRecap reunion={top.reunion} pmuDate={top.pmuDate} />}
        </Suspense>
      </ErrorBoundary>
    </main>
  )
}

export default function App() {
  // Précharge en arrière-plan tous les chunks d'onglets/vues dès que le thread est
  // libre : les clics suivants n'attendent plus le réseau (latence iPhone/PWA).
  useEffect(() => { prefetchAll() }, [])
  return (
    <AppProvider>
      <Nav />
      <Main />
      <WatchlistPanel />
      <AlertsPanel />
      <ReplayPanel />
      <CommandPalette />
    </AppProvider>
  )
}
