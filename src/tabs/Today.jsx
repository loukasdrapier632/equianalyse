// Onglet Aujourd'hui : programme réel du jour, groupé par réunion.
import { useEffect, useState } from 'react'
import { getProgramme, flattenProgramme } from '../services/pmu.js'
import { toPmuDate, hhmm, raceStatus, frDate } from '../utils/dates.js'
import { metres } from '../utils/format.js'
import { useApp } from '../components/AppContext.jsx'
import { Spinner, ErrorBanner, StatusChip, EmptyState } from '../components/ui.jsx'
import { getRating } from '../services/ratings.js'

export default function Today() {
  const pmuDate = toPmuDate()
  const [prog, setProg] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    let dead = false
    const load = (fresh) =>
      getProgramme(pmuDate, { fresh })
        .then((d) => !dead && (setProg(d), setError(null)))
        .catch((e) => !dead && setError('API PMU injoignable : ' + e.message))
    load(false)
    const t = setInterval(() => load(true), 2 * 60e3) // polling cotes/statuts
    return () => { dead = true; clearInterval(t) }
  }, [pmuDate])

  if (error && !prog) return <ErrorBanner message={error} />
  if (!prog) return <Spinner label="Chargement du programme PMU…" />

  const { reunions } = flattenProgramme(prog)
  if (!reunions.length) return <EmptyState icon="🏇" title="Aucune réunion aujourd'hui" hint="Le programme PMU du jour est vide." />

  return (
    <div className="space-y-4">
      <h2 className="heading text-lg text-green-deep">{frDate(new Date())}</h2>
      {error && <ErrorBanner message={error + ' — affichage des dernières données connues.'} />}
      {reunions.map((r) => <ReunionBlock key={r.numOfficiel} reunion={r} pmuDate={pmuDate} />)}
    </div>
  )
}

function ReunionBlock({ reunion, pmuDate }) {
  const { openCourse } = useApp()
  const hippo = reunion.hippodrome?.libelleCourt || reunion.hippodrome?.libelleLong || '—'
  return (
    <div className="card overflow-hidden">
      <div className="banner-green px-4 py-2.5 flex items-baseline gap-3">
        <span className="heading text-lg font-semibold">R{reunion.numOfficiel}</span>
        <span className="heading text-lg">{hippo}</span>
        <span className="text-white/70 text-xs ml-auto">{reunion.pays?.libelle || ''}</span>
      </div>
      <ul className="divide-y divide-line">
        {(reunion.courses || []).map((c) => {
          const status = raceStatus(c.heureDepart, !!c.ordreArrivee)
          const rated = getRating(pmuDate, reunion.numOfficiel, c.numOrdre)
          return (
            <li key={c.numOrdre}>
              <button
                onClick={() => openCourse({
                  pmuDate, R: reunion.numOfficiel, C: c.numOrdre,
                  hippodrome: hippo, libelle: c.libelle, heure: c.heureDepart,
                  discipline: c.discipline, distance: c.distance, status,
                })}
                className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-green-soft/50 transition"
              >
                <span className="heading text-green font-semibold w-9">C{c.numOrdre}</span>
                <span className="font-semibold text-sm flex-1 truncate">
                  {c.libelle}
                  {rated && <span className="ml-2 text-gold" title="Course notée">★ {rated.stars}</span>}
                </span>
                <span className="hidden sm:block text-xs text-muted">{c.disciplineLabel || c.discipline}</span>
                <span className="hidden sm:block text-xs text-muted w-20 text-right">{metres(c.distance)}</span>
                <span className="text-sm font-semibold gold-text w-14 text-right">{hhmm(c.heureDepart)}</span>
                <StatusChip status={status} />
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
