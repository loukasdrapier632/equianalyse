// ⚔️ Confrontations directes : les courses passées (index PMU) où au moins deux
// partants du jour se sont déjà rencontrés, + bilan des duels. Une seule requête
// Supabase pour toute la course ; section masquée si l'index n'est pas configuré
// ou si aucun face-à-face n'existe (100 % réel, pas de mock).
import { useEffect, useMemo, useState } from 'react'
import { confrontations, historyConfigured } from '../services/history.js'
import { frDate } from '../utils/dates.js'
import { metres } from '../utils/format.js'
import { disciplineLabel, isGalop } from '../services/pmu.js'
import { Section, Spinner, HorseName, PosBadge } from './ui.jsx'

const MAX_MEETINGS = 12

export default function Confrontations({ parts, course, openHorse }) {
  const noms = useMemo(
    () => (parts || []).filter((p) => !p.nonPartant).map((p) => p.nom),
    [parts]
  )
  const [res, setRes] = useState(null)
  const [showAll, setShowAll] = useState(false)

  useEffect(() => {
    if (!historyConfigured() || noms.length < 2) return
    let dead = false
    setRes(null)
    confrontations(noms, { galop: course?.discipline ? isGalop(course.discipline) : null })
      .then((r) => !dead && setRes(r))
      .catch((e) => !dead && setRes({ available: false, reason: e.message }))
    return () => { dead = true }
  }, [noms, course?.discipline])

  if (!historyConfigured() || noms.length < 2) return null
  if (res && (!res.available || !res.meetings.length)) return null // rien à montrer → section masquée

  const meetings = res?.meetings || []
  const duels = (res?.duels || []).filter((d) => d.total >= 2).slice(0, 6)
  const shown = showAll ? meetings : meetings.slice(0, MAX_MEETINGS)

  return (
    <Section
      title={`⚔️ Confrontations directes${meetings.length ? ` · ${meetings.length} rencontre${meetings.length > 1 ? 's' : ''}` : ''}`}
      right={<span className="text-[10px] text-muted">index PMU</span>}
    >
      {!res && <Spinner label="Recherche des face-à-face…" />}
      {res && (
        <div className="space-y-4">
          {duels.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {duels.map((d) => {
                const lead = d.aWins === d.bWins ? null : d.aWins > d.bWins ? d : { ...d, a: d.b, b: d.a, aWins: d.bWins, bWins: d.aWins }
                return (
                  <span key={`${d.a}|${d.b}`} className="chip bg-green-soft/50 border border-green/20 text-green-deep text-xs">
                    {lead
                      ? <><b>{lead.a}</b>&nbsp;mène&nbsp;<b>{lead.aWins}–{lead.bWins}</b>&nbsp;contre&nbsp;{lead.b}</>
                      : <><b>{d.a}</b>&nbsp;et&nbsp;{d.b}&nbsp;à égalité&nbsp;<b>{d.aWins}–{d.bWins}</b></>}
                  </span>
                )
              })}
            </div>
          )}

          <ul className="divide-y divide-line">
            {shown.map((m, i) => (
              <li key={i} className="py-2 flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-3">
                <div className="text-xs text-muted whitespace-nowrap sm:w-52 shrink-0">
                  <span className="capitalize">{frDate(m.date)}</span>
                  <span className="block">{m.hippodrome}{m.distance ? ` · ${metres(m.distance)}` : ''}{m.discipline ? ` · ${disciplineLabel(m.discipline)}` : ''}</span>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  {m.runners.map((r) => (
                    <span key={r.norm} className="inline-flex items-center gap-1.5 text-sm">
                      <PosBadge pos={r.rang} />
                      <HorseName nom={r.nom} onClick={() => openHorse?.(r.nom)} />
                    </span>
                  ))}
                </div>
              </li>
            ))}
          </ul>

          {meetings.length > MAX_MEETINGS && (
            <button onClick={() => setShowAll((x) => !x)} className="btn-ghost text-xs">
              {showAll ? 'Réduire' : `Voir les ${meetings.length - MAX_MEETINGS} rencontres plus anciennes`}
            </button>
          )}
        </div>
      )}
    </Section>
  )
}
