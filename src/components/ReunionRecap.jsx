// Vue « réunion en un coup d'œil » : toutes les courses d'une réunion sur une
// seule page, avec la sélection de l'IA (top score) par course quand l'analyse
// existe en cache. Pensée pour l'impression (bouton Imprimer + .no-print sur les
// boutons) : on emporte la feuille au PMU. 100 % données réelles — programme PMU
// + sélections produites par l'algo AVANT la course (aucune donnée de marché).
import { useEffect, useMemo, useState } from 'react'
import { listAnalyses } from '../services/platia.js'
import { useApp } from './AppContext.jsx'
import { disciplineLabel } from '../services/pmu.js'
import { pmuToIso, hhmm, fromPmuDate, frDate, raceStatus } from '../utils/dates.js'
import { metres } from '../utils/format.js'
import { Spinner, StatusChip } from './ui.jsx'

export default function ReunionRecap({ reunion, pmuDate }) {
  const { pop } = useApp()
  const iso = pmuToIso(pmuDate)
  const hippo = reunion.hippodrome?.libelleCourt || reunion.hippodrome?.libelleLong || '—'
  const courses = reunion.courses || []

  // Sélections IA en cache pour CETTE réunion (date + numéro), indexées par course.
  const [picksByCourse, setPicksByCourse] = useState(null)
  useEffect(() => {
    let dead = false
    listAnalyses()
      .then((all) => {
        if (dead) return
        const map = {}
        for (const a of all) {
          if (a.date === iso && a.reunion === reunion.numOfficiel) map[a.course] = a.picks
        }
        setPicksByCourse(map)
      })
      .catch(() => !dead && setPicksByCourse({}))
    return () => { dead = true }
  }, [iso, reunion.numOfficiel])

  const analysees = useMemo(
    () => (picksByCourse ? Object.keys(picksByCourse).length : 0),
    [picksByCourse]
  )

  return (
    <div className="space-y-4">
      <div className="card overflow-hidden">
        <div className="banner-green px-4 py-3">
          <div className="flex items-center gap-3 flex-wrap">
            <button onClick={pop} className="chip border border-white/30 text-white hover:bg-white/10 no-print">← Retour</button>
            <span className="heading text-lg font-semibold">R{reunion.numOfficiel}</span>
            <span className="heading text-lg">{hippo}</span>
            <span className="text-white/80 text-xs">· {courses.length} courses</span>
            <button
              onClick={() => window.print()}
              className="ml-auto chip border border-white/30 text-white hover:bg-white/10 no-print"
              title="Imprimer ou enregistrer en PDF la feuille de la réunion"
            >🖨️ Imprimer</button>
          </div>
          <div className="mt-1 text-sm text-white/85 capitalize">{frDate(fromPmuDate(pmuDate))}</div>
        </div>

        <div className="px-4 py-2 text-xs text-muted border-b border-line">
          {picksByCourse == null
            ? 'Chargement des sélections IA…'
            : analysees > 0
              ? <>🤖 Sélection de l'IA (top score) affichée pour <b>{analysees}/{courses.length}</b> course(s) analysée(s).</>
              : 'Aucune course de cette réunion n\'a encore été analysée par l\'IA — programme seul.'}
        </div>

        {picksByCourse == null ? (
          <Spinner label="Lecture des analyses…" />
        ) : (
          <ul className="divide-y divide-line">
            {courses.map((c) => (
              <CourseLine key={c.numOrdre} c={c} picks={picksByCourse[c.numOrdre]} />
            ))}
          </ul>
        )}
      </div>

      <p className="text-[11px] text-muted no-print">
        ⚠️ Sélections indicatives produites par l'algorithme avant la course (top score). Le jeu comporte des risques.
      </p>
    </div>
  )
}

// Une course = une ligne : repère C# + horaire + libellé + distance/discipline, et
// en dessous la sélection IA (1er en or, suivants en vert) ou « non analysée ».
function CourseLine({ c, picks }) {
  const status = raceStatus(c.heureDepart, !!c.ordreArrivee)
  return (
    <li className="px-4 py-3">
      <div className="flex items-baseline gap-3 flex-wrap">
        <span className="heading text-green font-semibold w-12 shrink-0">C{c.numOrdre}</span>
        <span className="font-semibold text-sm flex-1 min-w-0">{c.libelle}</span>
        <span className="text-xs text-muted">{disciplineLabel(c.discipline)} · {metres(c.distance)}</span>
        <span className="text-sm font-semibold gold-text w-14 text-right">{hhmm(c.heureDepart)}</span>
        <StatusChip status={status} />
      </div>
      <div className="mt-1.5 pl-12 flex flex-wrap items-center gap-1.5">
        {picks?.length ? (
          picks.slice(0, 3).map((p, i) => (
            <span
              key={p.num}
              className={`chip ${i === 0 ? 'bg-gold text-ink font-semibold' : 'bg-green-soft text-green'}`}
              title={`Score IA ${p.score}`}
            >
              N°{p.num} {p.nom} <span className="opacity-70">· {p.score}</span>
            </span>
          ))
        ) : (
          <span className="text-xs text-muted italic">Non analysée par l'IA</span>
        )}
      </div>
    </li>
  )
}
