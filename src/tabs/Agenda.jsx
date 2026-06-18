// Onglet « Agenda » : calendrier des grandes courses à venir (Quinté+ et courses
// de Groupe / Listed) sur les prochains jours du programme PMU publié. Données 100 %
// réelles ; l'horizon dépend de ce que PMU a déclaré (affiché honnêtement).
import { useEffect, useMemo, useState } from 'react'
import { findBigRaces, groupByDay } from '../services/calendar.js'
import { fromPmuDate, frDate, hhmm } from '../utils/dates.js'
import { metres, euros } from '../utils/format.js'
import { Section, Spinner, EmptyState, Badge } from '../components/ui.jsx'
import { useApp } from '../components/AppContext.jsx'

const HORIZON = 8 // jours scannés (PMU publie rarement plus loin)

const FILTERS = [
  ['all', 'Tout'],
  ['groupe', 'Groupes & Listed'],
  ['quinte', 'Quinté+'],
]

export default function Agenda() {
  const { openCourse } = useApp()
  const [data, setData] = useState(undefined) // undefined = chargement
  const [progress, setProgress] = useState({ cur: 0, total: HORIZON })
  const [filter, setFilter] = useState('all')

  useEffect(() => {
    let dead = false
    setData(undefined)
    findBigRaces(HORIZON, (cur, total) => !dead && setProgress({ cur, total }))
      .then((d) => { if (!dead) setData(d) })
      .catch(() => { if (!dead) setData({ races: [], covered: 0, days: HORIZON }) })
    return () => { dead = true }
  }, [])

  const races = useMemo(() => {
    const all = data?.races || []
    if (filter === 'groupe') return all.filter((r) => r.tier)
    if (filter === 'quinte') return all.filter((r) => r.isQuinte)
    return all
  }, [data, filter])

  const days = useMemo(() => groupByDay(races), [races])
  const open = (r) => openCourse({ ...r.course, pmuDate: r.pmuDate, heure: r.heureDepart })

  return (
    <div className="space-y-4">
      <div className="card p-4">
        <h2 className="heading text-lg text-green-deep mb-1">🗓️ Agenda des grandes courses</h2>
        <p className="text-xs text-muted">
          Quinté+ et courses de Groupe / Listed à venir, d'après le programme PMU publié.
        </p>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {FILTERS.map(([id, label]) => (
            <button
              key={id}
              onClick={() => setFilter(id)}
              className={`chip text-sm ${filter === id ? 'bg-gold text-ink font-semibold' : 'bg-page text-muted border border-line hover:bg-green-soft'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {data === undefined && <Spinner label={`Analyse du programme… jour ${progress.cur}/${progress.total}`} />}

      {data && !races.length && (
        <EmptyState
          icon="📅"
          title="Aucune grande course en vue"
          hint={`Aucun Quinté+ ni course de Groupe/Listed sur les ${data.covered || 0} prochain(s) jour(s) déclarés au programme PMU.`}
        />
      )}

      {data && days.map((d) => (
        <Section key={d.iso} title={<span className="capitalize">{frDate(fromPmuDate(d.pmuDate))}</span>}>
          <div className="space-y-2">
            {d.races.map((r) => <RaceRow key={`${r.pmuDate}-${r.id}`} r={r} onOpen={() => open(r)} />)}
          </div>
        </Section>
      ))}

      {data && data.covered < data.days && !!races.length && (
        <p className="text-[11px] text-muted px-1">
          Horizon : {data.covered} jour(s) couvert(s) — PMU n'a pas encore publié le programme au-delà.
        </p>
      )}
    </div>
  )
}

function RaceRow({ r, onOpen }) {
  return (
    <button
      onClick={onOpen}
      className="w-full text-left card p-3 hover:bg-green-soft/40 transition flex items-center gap-3"
    >
      <div className="text-center shrink-0 w-12">
        <div className="heading text-base text-green-deep leading-none">{hhmm(r.heureDepart)}</div>
        <div className="text-[10px] text-muted mt-0.5">R{r.R}C{r.C}</div>
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 flex-wrap">
          {r.tier && <Badge className="bg-green-soft text-green">{r.tier.label}</Badge>}
          {r.isQuinte && <Badge className="bg-gold text-ink font-semibold">Quinté+</Badge>}
          <span className="font-semibold text-ink truncate">{r.hippodrome}</span>
          {r.pays && r.pays !== 'FRANCE' && <span className="text-[10px] text-muted">({r.pays})</span>}
        </div>
        {r.libelle && <div className="text-xs text-muted truncate mt-0.5">{r.libelle}</div>}
        <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-muted mt-1">
          {r.discipline && <span>{r.discipline}</span>}
          {r.distance && <span>· {metres(r.distance)}</span>}
          {r.partants ? <span>· {r.partants} partants</span> : null}
          {r.allocation ? <span>· {euros(r.allocation)}</span> : null}
        </div>
      </div>
      <span className="text-muted shrink-0">→</span>
    </button>
  )
}
