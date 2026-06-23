// Onglet Baisse de cote : navigation par réunion → on choisit une course →
// TOUS les chevaux de la course apparaissent avec leur mouvement de cote en
// direct (baisse = argent qui arrive). Suivi en direct : la baisse est mesurée
// depuis le 1er relevé observé par l'app, pas depuis la cote du matin.
// On ne relève que la course sélectionnée (léger pour PMU). Zéro donnée inventée.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getProgramme, flattenProgramme, getParticipants, normParticipant, lbl, disciplineLabel } from '../services/pmu.js'
import { recordOdds, oddsTrend, oddsHeatmap } from '../services/odds.js'
import { evaluateOdds } from '../services/alerts.js'
import { toPmuDate, hhmm, raceStatus } from '../utils/dates.js'
import { cote as fmtCote, metres } from '../utils/format.js'
import { useApp } from '../components/AppContext.jsx'
import { Spinner, EmptyState, ErrorBanner, HorseName, StatusChip } from '../components/ui.jsx'

export default function BaisseCote() {
  const pmuDate = toPmuDate()
  const [prog, setProg] = useState(null)
  const [error, setError] = useState(null)
  const [selected, setSelected] = useState(null) // {R, C, hippodrome, libelle, heure, discipline, distance}

  useEffect(() => {
    let dead = false
    getProgramme(pmuDate)
      .then((d) => !dead && (setProg(d), setError(null)))
      .catch((e) => !dead && setError('Programme PMU injoignable : ' + e.message))
    return () => { dead = true }
  }, [pmuDate])

  if (selected) return <CourseDrops pmuDate={pmuDate} course={selected} onBack={() => setSelected(null)} />

  if (error) return <ErrorBanner message={error} />
  if (!prog) return <Spinner label="Chargement du programme…" />

  const { reunions } = flattenProgramme(prog)
  if (!reunions.length) return <EmptyState icon="🏇" title="Aucune réunion aujourd'hui" />

  return (
    <div className="space-y-4">
      <h2 className="heading text-lg text-green-deep">📉 Baisses de cote — choisis une course</h2>
      <p className="text-sm text-muted -mt-2">
        Sélectionne une course : tous ses partants s'affichent, triés par baisse de cote (suivi en direct, rafraîchi
        automatiquement tant que la course est ouverte).
      </p>
      {reunions.map((r) => (
        <ReunionBlock key={r.numOfficiel} reunion={r} pmuDate={pmuDate} onSelect={setSelected} />
      ))}
    </div>
  )
}

function ReunionBlock({ reunion, pmuDate, onSelect }) {
  const hippo = lbl(reunion.hippodrome) || '—'
  return (
    <div className="card overflow-hidden">
      <div className="banner-green px-4 py-2.5 flex items-baseline gap-3">
        <span className="heading text-lg font-semibold">R{reunion.numOfficiel}</span>
        <span className="heading text-lg">{hippo}</span>
        <span className="text-white/70 text-xs ml-auto">{lbl(reunion.pays)}</span>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 p-3">
        {(reunion.courses || []).map((c) => {
          const status = raceStatus(c.heureDepart, !!c.ordreArrivee)
          return (
            <button
              key={c.numOrdre}
              onClick={() => onSelect({
                pmuDate, R: reunion.numOfficiel, C: c.numOrdre, hippodrome: hippo,
                libelle: c.libelle, heure: c.heureDepart, discipline: c.discipline, distance: c.distance,
              })}
              className="text-left rounded-lg border border-line p-2 hover:bg-green-soft/50 transition"
            >
              <div className="flex items-center justify-between">
                <span className="heading text-green font-semibold text-sm">C{c.numOrdre}</span>
                <span className="text-xs gold-text font-semibold">{hhmm(c.heureDepart)}</span>
              </div>
              <div className="text-xs truncate mt-0.5">{c.libelle}</div>
              <div className="mt-1"><StatusChip status={status} /></div>
            </button>
          )
        })}
      </div>
    </div>
  )
}

// Couleur d'une cellule de heatmap selon la variation relative de cote depuis le
// 1er relevé : baisse -> vert (argent qui arrive), hausse -> rose, vide -> neutre.
function heatColor(d) {
  if (d == null) return 'var(--page, #f5f3ee)'
  const x = Math.max(-0.4, Math.min(0.4, d)) / 0.4 // -1..1
  if (x <= 0) return `rgba(22,163,74,${(0.12 + 0.62 * Math.min(1, -x)).toFixed(3)})` // vert
  return `rgba(225,29,72,${(0.10 + 0.5 * Math.min(1, x)).toFixed(3)})` // rose
}

// Heatmap d'évolution des cotes : une ligne par partant, une colonne par relevé,
// couleur = baisse/hausse relative. Lit l'historique réel accumulé par recordOdds.
// `at` force le recalcul à chaque rafraîchissement. Masquée tant que < 2 relevés.
function OddsHeatmap({ pmuDate, R, C, parts, at }) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const data = useMemo(() => oddsHeatmap(pmuDate, R, C, parts), [pmuDate, R, C, at])
  if (!data) return null
  return (
    <div className="px-4 pt-3 pb-1">
      <h3 className="heading text-sm text-green-deep mb-1">🌡️ Évolution des cotes — le marché parle</h3>
      <p className="text-[11px] text-muted mb-2">Vert = la cote baisse (argent qui arrive) · rose = elle dérive. Chaque colonne = un relevé, du plus ancien au plus récent.</p>
      <div className="overflow-x-auto">
        <div className="inline-block min-w-full">
          {data.rows.map((r) => (
            <div key={r.num} className="flex items-center gap-1 mb-0.5">
              <span className="num-badge shrink-0">{r.num}</span>
              <span className="text-xs truncate w-24 sm:w-32 shrink-0">{r.nom}</span>
              <span className="flex gap-px">
                {r.cells.map((c, i) => (
                  <span
                    key={i}
                    title={c.cote != null ? `${c.cote} (${c.deltaPct != null ? (c.deltaPct >= 0 ? '+' : '') + Math.round(c.deltaPct * 100) + '%' : '—'})` : '—'}
                    style={{ backgroundColor: heatColor(c.deltaPct) }}
                    className="inline-block w-2.5 h-4 rounded-[2px]"
                  />
                ))}
              </span>
              <span className="text-xs text-muted ml-1 shrink-0 tabular-nums">
                {fmtCote(r.first)}→<b className="text-ink">{fmtCote(r.last)}</b>
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

// Vue d'une course : tous les partants triés par baisse de cote (live).
function CourseDrops({ pmuDate, course, onBack }) {
  const { R, C } = course
  const { openHorse } = useApp()
  const [rows, setRows] = useState(null)
  const [error, setError] = useState(null)
  const [at, setAt] = useState(null)
  const [refreshing, setRefreshing] = useState(false)
  const aliveRef = useRef(true)

  const load = useCallback(async () => {
    setRefreshing(true)
    try {
      const data = await getParticipants(pmuDate, R, C, { fresh: true })
      if (!aliveRef.current) return
      if (!data?.participants) { setError('Partants indisponibles.'); return }
      const parts = data.participants.map(normParticipant)
      recordOdds(pmuDate, R, C, parts) // accumule l'historique réel pour le suivi en direct
      evaluateOdds({ pmuDate, R, C, hippodrome: course.hippodrome, libelle: course.libelle }, parts)
      const built = parts.map((p) => {
        const mv = p.cote == null ? null : oddsTrend(pmuDate, R, C, p.num, p.cote)
        const baisse = mv?.direction === 'down' ? Math.round(mv.dropPct * 1000) / 10 : 0
        const hausse = mv?.direction === 'up' ? Math.round(mv.pct * 1000) / 10 : 0
        return { p, mv, baisse, hausse, steam: !!mv?.steam }
      })
      // Tri : non-partants en bas ; steam d'abord (argent informé), puis plus grosse
      // baisse, puis cote croissante.
      built.sort((a, b) => {
        if (a.p.nonPartant !== b.p.nonPartant) return a.p.nonPartant ? 1 : -1
        if (a.steam !== b.steam) return a.steam ? -1 : 1
        if (b.baisse !== a.baisse) return b.baisse - a.baisse
        return (a.p.cote ?? 999) - (b.p.cote ?? 999)
      })
      if (!aliveRef.current) return
      setRows(built)
      setError(null)
      setAt(Date.now())
    } catch (e) {
      if (aliveRef.current) setError('Erreur PMU : ' + e.message)
    } finally {
      if (aliveRef.current) setRefreshing(false)
    }
  }, [pmuDate, R, C])

  useEffect(() => {
    aliveRef.current = true
    load()
    // Rafraîchit tant que la course n'est pas terminée.
    const t = setInterval(() => { if (raceStatus(course.heure, false) !== 'terminee') load() }, 2 * 60e3)
    return () => { aliveRef.current = false; clearInterval(t) }
  }, [load, course.heure])

  const status = raceStatus(course.heure, false)
  const nbBaisses = (rows || []).filter((r) => r.baisse > 0).length
  const nbSteam = (rows || []).filter((r) => r.steam).length

  return (
    <div className="space-y-4">
      <div className="card overflow-hidden">
        <div className="banner-green px-4 py-3">
          <div className="flex items-center gap-3 flex-wrap">
            <button onClick={onBack} className="chip border border-white/30 text-white hover:bg-white/10">← Réunions</button>
            <span className="heading text-lg font-semibold">R{R}C{C}</span>
            <span className="heading text-lg">{course.hippodrome}</span>
            <StatusChip status={status} />
            <button
              onClick={() => load()}
              disabled={refreshing}
              className="chip ml-auto border border-white/30 text-white hover:bg-white/10 disabled:opacity-60"
              title="Relever les cotes maintenant"
            >
              {refreshing ? '⏳ Maj…' : '🔄 Actualiser'}
            </button>
          </div>
          <div className="mt-1 text-sm text-white/85">
            {course.libelle} · {disciplineLabel(course.discipline)} · {metres(course.distance)} · départ {hhmm(course.heure)}
          </div>
        </div>

        {error && <div className="p-3"><ErrorBanner message={error} /></div>}
        {!rows && !error && <Spinner label="Relevé des cotes…" />}

        {rows && (
          <>
            <div className="px-4 pt-3 text-xs text-muted">
              {nbBaisses > 0
                ? `${nbBaisses} cheval(aux) en baisse${nbSteam > 0 ? ` · 🔥 ${nbSteam} steam` : ''} · maj ${hhmm(at)}`
                : `Aucune baisse observée pour l'instant · maj ${hhmm(at)} (le suivi démarre dès l'ouverture, les baisses apparaissent au fil des relevés)`}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full mt-2">
                <thead>
                  <tr>
                    <th className="th">Mouvement</th>
                    <th className="th w-10">N°</th>
                    <th className="th">Cheval</th>
                    <th className="th hidden sm:table-cell">Jockey</th>
                    <th className="th">Cote</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ p, mv, baisse, hausse, steam }) => (
                    <tr key={p.num} className={`${p.nonPartant ? 'opacity-40 line-through' : ''} ${steam ? 'bg-gold-soft/40' : ''} hover:bg-green-soft/40`}>
                      <td className="td">
                        {steam ? (
                          <span className="chip font-bold bg-gold text-ink" title={`Baisse rapide (argent informé)${mv?.spanMin != null ? ` · sur ~${mv.spanMin} min` : ''}`}>
                            🔥 Steam −{baisse}%{mv?.moving && ' ●'}
                          </span>
                        ) : baisse > 0 ? (
                          <span className={`chip font-semibold ${baisse >= 25 ? 'bg-green text-white' : 'bg-green-soft text-green'}`}>
                            ▼ {baisse}%{mv?.moving && ' ●'}
                          </span>
                        ) : hausse > 0 ? (
                          <span className="chip bg-rose-50 text-rose-700">▲ {hausse}%{mv?.moving && ' ●'}</span>
                        ) : (
                          <span className="text-muted text-xs">—</span>
                        )}
                      </td>
                      <td className="td"><span className="num-badge">{p.num}</span></td>
                      <td className="td">
                        <HorseName nom={p.nom} onClick={() => openHorse(p.nom, { perfCtx: { pmuDate, R, C } })} />
                      </td>
                      <td className="td hidden sm:table-cell text-sm text-muted">{p.jockey}</td>
                      <td className="td text-sm">
                        {mv ? (
                          <>
                            <span className="text-muted">{fmtCote(mv.from)}</span>
                            <span className="mx-1">→</span>
                            <span className="font-bold gold-text">{fmtCote(p.cote)}</span>
                          </>
                        ) : (
                          <span className="font-bold gold-text">{fmtCote(p.cote)}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <OddsHeatmap pmuDate={pmuDate} R={R} C={C} parts={rows.map((r) => r.p)} at={at} />
          </>
        )}
      </div>
      <p className="text-xs text-muted">
        🔥 <b>Steam</b> = baisse forte et rapide (chute ≥ 12 % d'un coup ou ≥ 20 % en moins de 20 min) — signe d'argent
        informé, à distinguer d'une dérive lente. ● = cote encore en mouvement (&lt; 10 min). La baisse est mesurée
        depuis le 1er relevé observé par l'app sur cette course (suivi en direct), pas depuis la cote du matin.
      </p>
    </div>
  )
}
