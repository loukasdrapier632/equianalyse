// Navigation globale : onglet actif + pile de vues superposées
// (course -> fiche cheval -> course archivée -> ...).
import { createContext, useCallback, useContext, useMemo, useState } from 'react'

const Ctx = createContext(null)

// Onglet de départ : depuis ?tab=… (clic sur une notification push) sinon défaut.
const VALID_TABS = ['aujourdhui', 'recherche', 'hommeschevaux', 'baisses', 'racheter', 'majournee', 'platia', 'engagements', 'media', 'papier', 'journal', 'data']
function initialTab() {
  try {
    const t = new URLSearchParams(window.location.search).get('tab')
    return t && VALID_TABS.includes(t) ? t : 'aujourdhui'
  } catch {
    return 'aujourdhui'
  }
}

export function AppProvider({ children }) {
  const [tab, setTabRaw] = useState(initialTab)
  const [stack, setStack] = useState([]) // [{kind:'course'|'horse'|'archivedRace', ...props}]
  const [watchlistOpen, setWatchlistOpen] = useState(false)
  const [alertsOpen, setAlertsOpen] = useState(false)
  const [replay, setReplay] = useState(null) // {pmuDate, R, C, label} ou null

  const push = useCallback((view) => setStack((s) => [...s, view]), [])
  const pop = useCallback(() => setStack((s) => s.slice(0, -1)), [])
  // Remplace la vue du sommet (navigation latérale : course -> course voisine).
  const replace = useCallback((view) => setStack((s) => (s.length ? [...s.slice(0, -1), view] : [view])), [])
  const setTab = useCallback((t) => { setStack([]); setTabRaw(t) }, [])

  const openHorse = useCallback((nom, ctx = {}) => push({ kind: 'horse', nom, ...ctx }), [push])
  const openCourse = useCallback((course, { replace: rep = false } = {}) => (rep ? replace : push)({ kind: 'course', course }), [push, replace])
  const openRaceCard = useCallback((course) => push({ kind: 'raceCard', course }), [push])
  const openPerson = useCallback((personKind, nom, genyId = null) => push({ kind: 'person', personKind, nom, genyId }), [push])
  const openArchivedRace = useCallback((race, highlight = null) => push({ kind: 'archivedRace', race, highlight }), [push])
  const openReunionRecap = useCallback((reunion, pmuDate) => push({ kind: 'reunionRecap', reunion, pmuDate }), [push])
  const openReplay = useCallback((ref) => setReplay(ref), [])
  const closeReplay = useCallback(() => setReplay(null), [])

  const value = useMemo(
    () => ({ tab, setTab, stack, push, pop, replace, openHorse, openCourse, openRaceCard, openPerson, openArchivedRace, openReunionRecap, watchlistOpen, setWatchlistOpen, alertsOpen, setAlertsOpen, replay, openReplay, closeReplay }),
    [tab, setTab, stack, push, pop, replace, openHorse, openCourse, openRaceCard, openPerson, openArchivedRace, openReunionRecap, watchlistOpen, alertsOpen, replay, openReplay, closeReplay]
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useApp() {
  return useContext(Ctx)
}
