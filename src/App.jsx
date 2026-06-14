import { lazy, Suspense } from 'react'
import { AppProvider, useApp } from './components/AppContext.jsx'
import Nav from './components/Nav.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import WatchlistPanel from './components/WatchlistPanel.jsx'
import ReplayPanel from './components/ReplayPanel.jsx'
import { Spinner } from './components/ui.jsx'
import Today from './tabs/Today.jsx'

// Today reste chargé d'emblée (onglet par défaut/prioritaire). Tout le reste est
// découpé en chunks chargés à la demande : ça sort Recharts et les grosses vues
// du bundle initial (cold start Render + PWA iPhone).
const CourseView = lazy(() => import('./components/CourseView.jsx'))
const HorseSheet = lazy(() => import('./components/HorseSheet.jsx'))
const PersonSheet = lazy(() => import('./components/PersonSheet.jsx'))
const ArchivedRace = lazy(() => import('./components/ArchivedRace.jsx'))
const Search = lazy(() => import('./tabs/Search.jsx'))
const HommeChevaux = lazy(() => import('./tabs/HommeChevaux.jsx'))
const BaisseCote = lazy(() => import('./tabs/BaisseCote.jsx'))
const Media = lazy(() => import('./tabs/Media.jsx'))
const Journal = lazy(() => import('./tabs/Journal.jsx'))
const Archives = lazy(() => import('./tabs/Archives.jsx'))
const Data = lazy(() => import('./tabs/Data.jsx'))

const TABS = { aujourdhui: Today, recherche: Search, hommeschevaux: HommeChevaux, baisses: BaisseCote, media: Media, journal: Journal, archives: Archives, data: Data }

function Main() {
  const { tab, stack } = useApp()
  const top = stack[stack.length - 1]
  const TabComp = TABS[tab] || Today
  return (
    <main className="max-w-6xl mx-auto px-3 sm:px-4 py-4 pb-16">
      <ErrorBoundary key={tab + stack.length}>
        <Suspense fallback={<Spinner />}>
          {!top && <TabComp />}
          {top?.kind === 'course' && <CourseView course={top.course} />}
          {top?.kind === 'horse' && <HorseSheet nom={top.nom} perfCtx={top.perfCtx} />}
          {top?.kind === 'person' && <PersonSheet personKind={top.personKind} nom={top.nom} genyId={top.genyId} />}
          {top?.kind === 'archivedRace' && <ArchivedRace race={top.race} highlight={top.highlight} />}
        </Suspense>
      </ErrorBoundary>
    </main>
  )
}

export default function App() {
  return (
    <AppProvider>
      <Nav />
      <Main />
      <WatchlistPanel />
      <ReplayPanel />
    </AppProvider>
  )
}
