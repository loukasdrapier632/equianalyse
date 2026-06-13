// Tableau de statistiques par hippodrome × année (façon Turfomania), alimenté
// par l'index PMU profond (Supabase pmu_perf). Toutes années indexées, tous
// hippodromes. 100 % réel ; s'auto-explique si l'index est vide/non configuré.
import { Fragment, useEffect, useMemo, useState } from 'react'
import { deepHistory, historyConfigured } from '../services/history.js'
import { perfPivot } from '../services/persons.js'
import { Section, Spinner, EmptyState } from './ui.jsx'

// Couleur façon tableaux de réussite : rouge 0 %, or sous le seuil, vert au-dessus.
const cls = (pct, good) =>
  pct === 0 ? 'bg-rose-50 text-rose-700' : pct < good ? 'bg-gold-soft text-gold-deep' : 'bg-green-soft text-green'

const GOOD_V = 15 // seuil « bon » victoires (%)
const GOOD_P = 34 // seuil « bon » places top 3 (%)

function YearCells({ c, head }) {
  // head = colonne d'en-tête de l'année (bordure gauche pour séparer les blocs).
  if (!c) return (
    <>
      <td className="td text-center text-muted border-l border-line">–</td>
      <td className="td text-center text-muted">–</td>
      <td className="td text-center text-muted">–</td>
    </>
  )
  return (
    <>
      <td className="td text-center border-l border-line">{c.courses}</td>
      <td className="td text-center p-1"><span className={`chip text-xs ${cls(c.pctV, GOOD_V)}`}>{c.victoires} ({c.pctV}%)</span></td>
      <td className="td text-center p-1"><span className={`chip text-xs ${cls(c.pctP, GOOD_P)}`}>{c.places3} ({c.pctP}%)</span></td>
    </>
  )
}

export default function PersonStatsTable({ kind, name }) {
  const [perfs, setPerfs] = useState(null)
  const [state, setState] = useState('loading') // loading | ok | empty | off

  useEffect(() => {
    if (!historyConfigured()) { setState('off'); return }
    let dead = false
    setState('loading'); setPerfs(null)
    deepHistory(kind, name).then((r) => {
      if (dead) return
      if (!r.available) { setState('off'); return }
      setPerfs(r.perfs)
      setState(r.perfs.length ? 'ok' : 'empty')
    })
    return () => { dead = true }
  }, [kind, name])

  const pivot = useMemo(() => (perfs ? perfPivot(perfs) : null), [perfs])

  return (
    <Section title="📊 Statistiques par hippodrome (toutes années)">
      {state === 'loading' && <Spinner label="Lecture de l'index PMU…" />}
      {state === 'off' && (
        <div className="text-sm text-muted">
          Index PMU non configuré : ce tableau s'alimente depuis l'index Supabase des résultats officiels.
        </div>
      )}
      {state === 'empty' && (
        <div className="text-sm text-muted">
          Aucune course indexée pour ce nom. L'index se remplit quand le crawl PMU tourne
          (<span className="font-mono">node --env-file=.env server/indexer.mjs --days 365</span>).
        </div>
      )}
      {state === 'ok' && pivot && (
        pivot.rows.length === 0
          ? <EmptyState icon="📭" title="Pas d'hippodrome daté dans l'index" />
          : (
            <div className="overflow-x-auto">
              <table className="w-full whitespace-nowrap">
                <thead>
                  <tr>
                    <th className="th" />
                    {pivot.years.map((y) => (
                      <th key={y} colSpan={3} className="th text-center border-l border-line">{y}</th>
                    ))}
                  </tr>
                  <tr>
                    <th className="th">Hippodrome</th>
                    {pivot.years.map((y) => (
                      <Fragment key={y}>
                        <th className="th text-center border-l border-line">Cour.</th>
                        <th className="th text-center">Victoires</th>
                        <th className="th text-center">Places</th>
                      </Fragment>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {pivot.rows.map((r) => (
                    <tr key={r.hippodrome} className="hover:bg-green-soft/30">
                      <td className="td font-semibold text-green-deep">{r.hippodrome}</td>
                      {pivot.years.map((y) => <YearCells key={y} c={r.byYear[y]} />)}
                    </tr>
                  ))}
                  <tr className="bg-page font-semibold">
                    <td className="td text-green-deep uppercase text-xs">Total</td>
                    {pivot.years.map((y) => <YearCells key={y} c={pivot.totals[y]} />)}
                  </tr>
                </tbody>
              </table>
            </div>
          )
      )}
    </Section>
  )
}
