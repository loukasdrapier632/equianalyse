import { AppProvider, useApp } from './components/AppContext.jsx'
import Nav from './components/Nav.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import WatchlistPanel from './components/WatchlistPanel.jsx'
import ReplayPanel from './components/ReplayPanel.jsx'
import CourseView from './components/CourseView.jsx'
import HorseSheet from './components/HorseSheet.jsx'
import PersonSheet from './components/PersonSheet.jsx'
import ArchivedRace from './components/ArchivedRace.jsx'
import Today from './tabs/Today.jsx'
import Search from './tabs/Search.jsx'
import BaisseCote from './tabs/BaisseCote.jsx'
import Media from './tabs/Media.jsx'
import Journal from './tabs/Journal.jsx'
import Archives from './tabs/Archives.jsx'
import Data from './tabs/Data.jsx'

const TABS = { aujourdhui: Today, recherche: Search, baisses: BaisseCote, media: Media, journal: Journal, archives: Archives, data: Data }

function Main() {
  const { tab, stack } = useApp()
  const top = stack[stack.length - 1]
  const TabComp = TABS[tab] || Today
  return (
    <main className="max-w-6xl mx-auto px-3 sm:px-4 py-4 pb-16">
      <ErrorBoundary key={tab + stack.length}>
        {!top && <TabComp />}
        {top?.kind === 'course' && <CourseView course={top.course} />}
        {top?.kind === 'horse' && <HorseSheet nom={top.nom} perfCtx={top.perfCtx} />}
        {top?.kind === 'person' && <PersonSheet personKind={top.personKind} nom={top.nom} genyId={top.genyId} />}
        {top?.kind === 'archivedRace' && <ArchivedRace race={top.race} highlight={top.highlight} />}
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
