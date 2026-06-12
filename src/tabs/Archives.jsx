// Archives : programme + résultats réels d'une date passée.
import { useEffect, useState } from 'react'
import { getProgramme, flattenProgramme } from '../services/pmu.js'
import { isoToPmu, hhmm } from '../utils/dates.js'
import { metres } from '../utils/format.js'
import { useApp } from '../components/AppContext.jsx'
import { Spinner, ErrorBanner, EmptyState, Stars } from '../components/ui.jsx'
import { getRating } from '../services/ratings.js'

export default function Archives() {
  const { openCourse } = useApp()
  const [iso, setIso] = useState(() => {
    const d = new Date(Date.now() - 86400e3)
    return d.toISOString().slice(0, 10)
  })
  const [prog, setProg] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    let dead = false
    setLoading(true)
    setError(null)
    getProgramme(isoToPmu(iso))
      .then((d) => !dead && setProg(d))
      .catch((e) => !dead && (setError('Programme indisponible pour cette date : ' + e.message), setProg(null)))
      .finally(() => !dead && setLoading(false))
    return () => { dead = true }
  }, [iso])

  const pmuDate = isoToPmu(iso)
  const { reunions } = prog ? flattenProgramme(prog) : { reunions: [] }

  return (
    <div className="space-y-4">
      <div className="card p-4 flex items-center gap-3 flex-wrap">
        <h2 className="heading text-lg text-green-deep">Archives</h2>
        <input type="date" className="input max-w-44" value={iso} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setIso(e.target.value)} />
      </div>
      {loading && <Spinner label="Chargement du programme archivé…" />}
      {error && <ErrorBanner message={error} />}
      {!loading && !error && !reunions.length && <EmptyState icon="🗂️" title="Aucune réunion à cette date" />}
      {!loading && reunions.map((r) => (
        <div key={r.numOfficiel} className="card overflow-hidden">
          <div className="banner-green px-4 py-2.5 flex items-baseline gap-3">
            <span className="heading text-lg font-semibold">R{r.numOfficiel}</span>
            <span className="heading text-lg">{r.hippodrome?.libelleCourt || r.hippodrome?.libelleLong || '—'}</span>
          </div>
          <ul className="divide-y divide-line">
            {(r.courses || []).map((c) => {
              const rated = getRating(pmuDate, r.numOfficiel, c.numOrdre)
              return (
                <li key={c.numOrdre}>
                  <button
                    onClick={() => openCourse({
                      pmuDate, R: r.numOfficiel, C: c.numOrdre,
                      hippodrome: r.hippodrome?.libelleCourt || '—', libelle: c.libelle,
                      heure: c.heureDepart, discipline: c.discipline, distance: c.distance,
                    })}
                    className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-green-soft/50"
                  >
                    <span className="heading text-green font-semibold w-9">C{c.numOrdre}</span>
                    <span className="font-semibold text-sm flex-1 truncate">{c.libelle}</span>
                    {rated && <span className="flex items-center gap-1"><Stars value={rated.stars || 0} size="text-xs" />{rated.comment && <span className="text-xs text-muted italic max-w-40 truncate">« {rated.comment} »</span>}</span>}
                    <span className="hidden sm:block text-xs text-muted w-20 text-right">{metres(c.distance)}</span>
                    <span className="text-sm gold-text font-semibold w-14 text-right">{hhmm(c.heureDepart)}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      ))}
    </div>
  )
}
