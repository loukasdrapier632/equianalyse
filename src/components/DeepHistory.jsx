// Section « Historique complet » alimentée par l'index PMU (Supabase pmu_perf).
// Profondeur illimitée (vs la fenêtre ~1 mois de Geny). S'auto-masque si Supabase
// n'est pas configuré, et invite à lancer le crawl si l'index est encore vide.
import { useEffect, useMemo, useState } from 'react'
import { deepHistory, historyConfigured } from '../services/history.js'
import { perfBreakdown, perfWindow, currentGaps } from '../services/persons.js'
import { Section, Spinner, Badge, EmptyState } from './ui.jsx'

const dShort = (iso) => (iso ? new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '—')
const DIMS = [['hippodrome', 'Hippodrome'], ['distance', 'Distance'], ['annee', 'Année']]

function PctCell({ n, pct, good }) {
  const cls = pct === 0 ? 'bg-rose-50 text-rose-700' : pct < good ? 'bg-gold-soft text-gold-deep' : 'bg-green-soft text-green'
  return <td className="td"><span className={`chip text-xs ${cls}`}>{n} ({pct}%)</span></td>
}

export default function DeepHistory({ kind, name, galop = null }) {
  const [perfs, setPerfs] = useState(null)
  const [state, setState] = useState('loading') // loading | ok | empty | off
  const [dim, setDim] = useState('hippodrome')

  useEffect(() => {
    if (!historyConfigured()) { setState('off'); return }
    let dead = false
    setState('loading'); setPerfs(null)
    deepHistory(kind, name, { galop }).then((r) => {
      if (dead) return
      if (!r.available) { setState('off'); return }
      setPerfs(r.perfs)
      setState(r.perfs.length ? 'ok' : 'empty')
    })
    return () => { dead = true }
  }, [kind, name, galop])

  const period = useMemo(() => perfWindow(perfs), [perfs])
  const gaps = useMemo(() => currentGaps(perfs), [perfs])
  const rows = useMemo(() => (perfs ? perfBreakdown(perfs, dim) : []), [perfs, dim])
  const summary = useMemo(() => {
    const ran = (perfs || []).filter((p) => typeof p.rang === 'number' && p.rang > 0)
    const v = ran.filter((p) => p.rang === 1).length
    const pod = ran.filter((p) => p.rang <= 3).length
    return { n: ran.length, v, pod, pctV: ran.length ? Math.round((v / ran.length) * 100) : 0, pctP: ran.length ? Math.round((pod / ran.length) * 100) : 0 }
  }, [perfs])

  if (state === 'off') return null // Supabase non configuré : section masquée

  return (
    <Section
      title="📚 Historique complet (index PMU)"
      right={state === 'ok' && period && (
        <Badge className="bg-page text-muted" title="Profondeur issue de notre index des résultats officiels PMU">
          {period.n} courses · {dShort(period.from)} → {dShort(period.to)}
        </Badge>
      )}
    >
      {state === 'loading' && <Spinner label="Lecture de l'index PMU…" />}
      {state === 'empty' && (
        <div className="text-sm text-muted">
          Aucune course indexée pour ce nom pour l'instant. L'index se remplit quand le crawl PMU tourne
          (<span className="font-mono">node --env-file=.env server/indexer.mjs --days 365</span>) — la profondeur grandit ensuite toute seule.
        </div>
      )}
      {state === 'ok' && (
        <>
          <div className="grid grid-cols-3 gap-2 text-center mb-2 max-w-md">
            <Kpi label="Courses" value={summary.n} />
            <Kpi label="Victoires" value={`${summary.v} (${summary.pctV}%)`} gold />
            <Kpi label="Podiums" value={`${summary.pod} (${summary.pctP}%)`} />
          </div>
          {gaps && (gaps.sinceWin != null || gaps.sincePodium != null) && (
            <div className="flex flex-wrap gap-2 mb-3 text-xs">
              {gaps.sinceWin != null && (
                <span className="chip bg-page text-muted" title="Nombre de courses courues depuis la dernière victoire">
                  Écart victoire : <b className="ml-1 text-green-deep">{gaps.sinceWin === 0 ? 'gagnant sortant' : `${gaps.sinceWin} crs`}</b>
                </span>
              )}
              {gaps.sincePodium != null && (
                <span className="chip bg-page text-muted" title="Nombre de courses courues depuis le dernier podium">
                  Écart podium : <b className="ml-1 text-green-deep">{gaps.sincePodium === 0 ? 'placé sortant' : `${gaps.sincePodium} crs`}</b>
                </span>
              )}
            </div>
          )}
          <div className="flex items-center gap-1.5 flex-wrap mb-3">
            <span className="text-xs text-muted">Réussite par :</span>
            {DIMS.map(([d, label]) => (
              <button
                key={d}
                onClick={() => setDim(d)}
                className={`chip ${dim === d ? 'bg-green text-white' : 'bg-page text-muted hover:bg-green-soft'}`}
              >
                {label}
              </button>
            ))}
          </div>
          {!rows.length && <EmptyState icon="📭" title="Pas de donnée pour cette dimension" />}
          {rows.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr>
                    <th className="th">{DIMS.find(([d]) => d === dim)[1]}</th>
                    <th className="th">Cour.</th>
                    <th className="th">Victoires</th>
                    <th className="th">Podiums</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.label}>
                      <td className="td text-sm font-semibold">{r.label}</td>
                      <td className="td text-sm">{r.courses}</td>
                      <PctCell n={r.victoires} pct={r.pctV} good={12} />
                      <PctCell n={r.places3} pct={r.pctP} good={33} />
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </Section>
  )
}

function Kpi({ label, value, gold }) {
  return (
    <div className="rounded bg-page px-1 py-1.5">
      <div className={`font-bold ${gold ? 'gold-text' : 'text-green-deep'}`}>{value}</div>
      <div className="text-[10px] text-muted uppercase">{label}</div>
    </div>
  )
}
