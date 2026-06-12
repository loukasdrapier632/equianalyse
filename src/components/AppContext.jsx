// Navigation globale : onglet actif + pile de vues superposées
// (course -> fiche cheval -> course archivée -> ...).
import { createContext, useCallback, useContext, useMemo, useState } from 'react'

const Ctx = createContext(null)

export function AppProvider({ children }) {
  const [tab, setTabRaw] = useState('aujourdhui')
  const [stack, setStack] = useState([]) // [{kind:'course'|'horse'|'archivedRace', ...props}]
  const [watchlistOpen, setWatchlistOpen] = useState(false)

  const push = useCallback((view) => setStack((s) => [...s, view]), [])
  const pop = useCallback(() => setStack((s) => s.slice(0, -1)), [])
  const setTab = useCallback((t) => { setStack([]); setTabRaw(t) }, [])

  const openHorse = useCallback((nom, ctx = {}) => push({ kind: 'horse', nom, ...ctx }), [push])
  const openCourse = useCallback((course) => push({ kind: 'course', course }), [push])
  const openPerson = useCallback((personKind, nom, genyId = null) => push({ kind: 'person', personKind, nom, genyId }), [push])

  const value = useMemo(
    () => ({ tab, setTab, stack, push, pop, openHorse, openCourse, openPerson, watchlistOpen, setWatchlistOpen }),
    [tab, setTab, stack, push, pop, openHorse, openCourse, openPerson, watchlistOpen]
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useApp() {
  return useContext(Ctx)
}
