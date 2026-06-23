// « Carte de course » : vue condensée d'une course sur un seul écran, pensée pour
// le mobile ET l'impression (bouton 🖨). Reprend l'essentiel sans dépliage :
// conditions, synthèse (top picks + raisons), et le tableau complet des partants
// avec cote + score EquiAnalyse + value (sous-coté presse). 100 % données réelles,
// aucune requête nouvelle hors de ce que CourseView charge déjà (tout est caché).
import { useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from './AppContext.jsx'
import { buildCourseModel } from '../services/courseModel.js'
import { getCourse, getProgramme, normTerrain, reunionMeteo, disciplineLabel, getFullPastRace } from '../services/pmu.js'
import { equidiaNotes } from '../services/external.js'
import { oddsMovement } from '../services/odds.js'
import { scoreBadge } from '../services/score.js'
import { aggregateStyle } from '../services/stats.js'
import { raceProbabilities, valueBet, scoreReason, valueBadge, racePace, paceBadge, paceEdgeForStyle } from '../services/explain.js'
import { buildTickets } from '../services/tickets.js'
import { metres, cote as fmtCote } from '../utils/format.js'
import { hhmm } from '../utils/dates.js'
import { Spinner, ErrorBanner, HorseName, PersonName } from './ui.jsx'

const money = (n) => (n != null ? Number(n).toLocaleString('fr-FR') : null)
// JJMMAAAA -> « JJ/MM/AAAA ».
const frDate = (d) => (d && d.length === 8 ? `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}` : d || '')

const CATEGORIE_LBL = {
  GROUPE_I: 'Groupe I', GROUPE_II: 'Groupe II', GROUPE_III: 'Groupe III',
  LISTED: 'Listed', HANDICAP: 'Handicap', A_RECLAMER: 'À réclamer',
}
const prettyCategorie = (c) => (!c ? null : CATEGORIE_LBL[c] || c.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (m) => m.toUpperCase()))

// Value « sous-coté » : la presse Equidia l'estime nettement mieux que le marché.
// Mêmes seuils que la pastille de CourseView (cohérence d'analyse).
function coteValue(cote, coteJournaliste) {
  if (cote == null || coteJournaliste == null || coteJournaliste <= 0) return null
  if (coteJournaliste > 12 || cote < 3) return null
  const ratio = cote / coteJournaliste
  if (ratio < 1.7) return null
  return { coteJournaliste, cote, ratio: Math.round(ratio * 10) / 10 }
}

export default function RaceCard({ course }) {
  const { pmuDate, R, C } = course
  const { pop, openHorse } = useApp()
  const [model, setModel] = useState(null)
  const [detail, setDetail] = useState(null)
  const [meteo, setMeteo] = useState(null)
  const [notes, setNotes] = useState(null) // map num -> note Equidia
  const [error, setError] = useState(null)

  useEffect(() => {
    let dead = false
    setModel(null); setError(null)
    buildCourseModel(pmuDate, course)
      .then((m) => { if (!dead) setModel(m) })
      .catch((e) => { if (!dead) setError('Données indisponibles : ' + e.message) })
    getCourse(pmuDate, R, C).then((cd) => !dead && setDetail(cd)).catch(() => {})
    getProgramme(pmuDate).then((prog) => !dead && setMeteo(reunionMeteo(prog, R))).catch(() => {})
    equidiaNotes(pmuDate, R, C).then((d) => {
      if (dead || !d?.available) return
      const map = {}
      ;(d.notes || []).forEach((n) => { map[n.num] = n })
      setNotes(map)
    }).catch(() => {})
    return () => { dead = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pmuDate, R, C])

  const terrain = useMemo(() => (detail ? normTerrain(detail) : null), [detail])

  // Enrichit chaque ligne du modèle (déjà trié par score) avec value + mouvement de
  // cote + flags « favori marché / meilleur ELO » pour les raisons de la synthèse.
  const rows = useMemo(() => {
    const base = model?.rows || []
    if (!base.length) return []
    const cotes = base.filter((r) => r.cote != null).map((r) => r.cote)
    const minCote = cotes.length ? Math.min(...cotes) : null
    const elos = base.filter((r) => r.elo != null).map((r) => r.elo)
    const maxElo = elos.length ? Math.max(...elos) : null
    // Proba estimée par partant (score normalisé dans la course) -> value vs cote.
    const probs = raceProbabilities(base)
    const cond = { distance: course.distance, terrain: terrain?.intitule, hippodrome: course.hippodrome }
    return base.map((r) => {
      const eqNote = notes?.[r.num]
      const estP = probs.get(r.num) ?? null
      const vb = valueBet(estP, r.cote)
      const enriched = {
        ...r,
        estP,
        valueBet: vb, // value sur NOTRE proba vs cote PMU
        value: coteValue(r.cote, eqNote?.coteJournaliste), // « sous-coté » presse Equidia
        move: oddsMovement(pmuDate, R, C, r.num, r.cote),
        isFav: minCote != null && r.cote === minCote,
        isBestElo: maxElo != null && r.elo === maxElo,
      }
      enriched.reason = scoreReason(enriched, { cond, value: vb })
      return enriched
    })
  }, [model, notes, pmuDate, R, C, course.distance, course.hippodrome, terrain])

  const picks = rows.filter((r) => r.score != null).slice(0, 4)

  const cat = prettyCategorie(detail?.categorieParticularite)
  const allocation = detail?.montantPrix || detail?.montantTotalOffert || null
  const nbPartants = rows.length

  return (
    <div className="space-y-4">
      {/* Barre d'actions — exclue de l'impression */}
      <div className="no-print flex items-center gap-2 flex-wrap">
        <button onClick={pop} className="chip border border-line text-ink hover:bg-page">← Retour</button>
        <button onClick={() => window.print()} className="btn-gold text-sm">🖨 Imprimer / PDF</button>
        <span className="text-xs text-muted">Vue condensée façon programme papier · idéale mobile & impression.</span>
      </div>

      <div className="card overflow-hidden">
        {/* En-tête */}
        <div className="banner-green px-4 py-3">
          <div className="flex items-baseline gap-2 flex-wrap">
            <span className="heading text-lg font-semibold">R{R}C{C}</span>
            <span className="heading text-lg">{course.hippodrome}</span>
            {cat && <span className="chip bg-gold text-ink font-semibold ml-1">{cat}</span>}
          </div>
          <div className="mt-1 text-sm text-white/85">
            {course.libelle} · {disciplineLabel(course.discipline)} · {metres(course.distance)} · départ {hhmm(course.heure)} · {frDate(pmuDate)}
          </div>
        </div>

        {/* Conditions (chips compactes) */}
        <div className="px-4 py-2 flex flex-wrap items-center gap-1.5 border-b border-line bg-page/40 text-sm">
          {nbPartants > 0 && <span className="chip bg-surface border border-line">{nbPartants} partants</span>}
          {terrain?.intitule && (
            <span className="chip bg-green-soft text-green">
              Terrain : {terrain.intitule}{terrain.valeur ? ` (${terrain.valeur})` : ''}
            </span>
          )}
          {terrain?.typePiste && <span className="chip bg-surface border border-line text-muted">Piste {terrain.typePiste.toLowerCase()}</span>}
          {meteo?.cielCourt && (
            <span className="chip bg-surface border border-line">
              {meteo.cielCourt}{meteo.temperature != null ? ` ${meteo.temperature}°` : ''}
              {meteo.vent != null ? ` · 💨 ${meteo.vent} km/h` : ''}
            </span>
          )}
          {allocation > 0 && <span className="chip bg-gold-soft text-gold-deep font-semibold">Allocation {money(allocation)} €</span>}
        </div>

        {error && <div className="p-3"><ErrorBanner message={error} /></div>}
        {!model && !error && <Spinner label="Construction de la carte…" />}

        {/* Synthèse : top picks + raisons */}
        {picks.length > 0 && (
          <div className="px-4 pt-3">
            <h3 className="heading text-sm text-green-deep mb-2">🎯 Synthèse — top {picks.length}</h3>
            <div className="grid sm:grid-cols-2 gap-2">
              {picks.map((r, i) => (
                <PickCard key={r.num} rank={i + 1} r={r} onClick={() => openHorse(r.nom, { perfCtx: { pmuDate, R, C } })} />
              ))}
            </div>
          </div>
        )}

        {/* Tableau complet condensé */}
        {rows.length > 0 && (
          <div className="px-4 py-3">
            <h3 className="heading text-sm text-green-deep mb-2">Partants</h3>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr>
                    <th className="th w-10">N°</th>
                    <th className="th">Cheval<span className="block font-normal normal-case text-[10px] text-muted">Jockey / Entraîneur</span></th>
                    <th className="th text-right">Cote</th>
                    <th className="th text-right">Score</th>
                    <th className="th hidden sm:table-cell">Signaux</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const b = scoreBadge(r.score)
                    return (
                      <tr key={r.num} className="hover:bg-green-soft/40 align-top">
                        <td className="td"><span className="num-badge">{r.num}</span></td>
                        <td className="td">
                          <HorseName nom={r.nom} onClick={() => openHorse(r.nom, { perfCtx: { pmuDate, R, C } })} className="uppercase tracking-tight font-semibold" />
                          <div className="text-xs text-muted mt-0.5">
                            <PersonName nom={r.jockey} kind="jockey" />
                            <span className="mx-1 text-line">/</span>
                            <PersonName nom={r.entraineur} kind="entraineur" />
                          </div>
                          {/* Signaux repliés sous le nom en mobile */}
                          <div className="sm:hidden mt-1"><RowChips r={r} /></div>
                        </td>
                        <td className="td text-right">
                          <span className="font-bold gold-text">{fmtCote(r.cote)}</span>
                          {r.move && (
                            <span className={`block text-[10px] ${r.move.direction === 'down' ? 'text-green' : 'text-rose-600'}`}>
                              {r.move.direction === 'down' ? '▼' : '▲'} {r.move.delta > 0 ? '+' : ''}{r.move.delta}
                            </span>
                          )}
                        </td>
                        <td className="td text-right">
                          {r.score != null && b ? <span className={`chip ${b.cls}`}>{r.score}</span> : <span className="text-muted">—</span>}
                        </td>
                        <td className="td hidden sm:table-cell"><RowChips r={r} /></td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <p className="text-[10px] text-muted mt-2">
              Score de confiance EquiAnalyse (cote PMU, musique, historique réel{model?.bzh?.available ? ', ELO turf.bzh' : ''}).
              « Value » = notre proba estimée dépasse la cote PMU. « Sous-coté » = la presse Equidia l'estime mieux que le marché. 100 % données réelles.
            </p>
          </div>
        )}

        {/* Profil de course (train prévu) — calcul à la demande (coût réseau). */}
        {rows.length > 0 && <PaceSection rows={rows} />}

        {/* Générateur de tickets à partir du score + value. */}
        {rows.length > 0 && <TicketsSection rows={rows} />}
      </div>
    </div>
  )
}

// Profil de course : déduit le train prévu (pointeurs vs finisseurs) en analysant
// le style dominant de chaque partant. Coûteux (1 requête / course passée, throttle
// PMU 1/s) -> déclenché par un bouton, avec barre de progression. Réutilise la même
// source que la fiche cheval (commentaires d'après-course Geny via getFullPastRace).
const STYLE_LBL = { meneur: '🏇 Meneur', suiveur: '➡️ Suiveur', finisseur: '🏁 Finisseur' }
const RACES_PER_HORSE = 4 // borne le coût par partant

function PaceSection({ rows }) {
  const { openHorse } = useApp()
  const [state, setState] = useState('idle') // idle | running | done
  const [progress, setProgress] = useState({ done: 0, total: 0 })
  const [pace, setPace] = useState(null)
  const [horseStyles, setHorseStyles] = useState([]) // [{num, nom, style}]
  const deadRef = useRef(false)
  useEffect(() => () => { deadRef.current = true }, [])

  const analyze = async () => {
    deadRef.current = false
    setState('running'); setPace(null); setHorseStyles([])
    const targets = rows.filter((r) => (r.history || []).some((h) => h.iso))
    const total = targets.reduce((s, r) => s + Math.min(RACES_PER_HORSE, r.history.filter((h) => h.iso).length), 0)
    setProgress({ done: 0, total })
    let done = 0
    const styles = []
    for (const r of targets) {
      if (deadRef.current) return
      const races = r.history.filter((h) => h.iso).slice(0, RACES_PER_HORSE)
      const comments = []
      for (const race of races) {
        if (deadRef.current) return
        try {
          const c = (await getFullPastRace(race))?.field?.find((f) => f.itsHim)?.commentaire
          if (c) comments.push(c)
        } catch { /* course introuvable : ignorée */ }
        done++; setProgress({ done, total })
      }
      const agg = aggregateStyle(comments)
      styles.push({ num: r.num, nom: r.nom, style: agg.mixed ? null : agg.dominant })
    }
    if (deadRef.current) return
    setHorseStyles(styles)
    setPace(racePace(styles.map((s) => s.style)))
    setState('done')
  }

  const badge = paceBadge(pace)
  return (
    <div className="px-4 py-3 border-t border-line no-print">
      <div className="flex items-center gap-2 flex-wrap">
        <h3 className="heading text-sm text-green-deep">🏇 Profil de course</h3>
        {state === 'idle' && (
          <button onClick={analyze} className="chip border border-line text-ink hover:bg-page text-xs">Analyser le train</button>
        )}
        {state === 'running' && (
          <span className="text-xs text-muted">Analyse… {progress.done}/{progress.total} courses</span>
        )}
      </div>
      {state === 'idle' && (
        <p className="text-[11px] text-muted mt-1">Déduit le train prévu (pointeurs vs finisseurs) à partir du style de chaque partant. Quelques secondes (données Geny réelles).</p>
      )}
      {state === 'done' && !pace && (
        <p className="text-xs text-muted mt-2">Pas assez de styles identifiables pour juger le scénario.</p>
      )}
      {state === 'done' && pace && (
        <div className="mt-2 space-y-2">
          <div className="flex items-center gap-2 flex-wrap">
            {badge && <span className={`chip text-sm ${badge.cls}`}>{badge.icon} {badge.short}</span>}
            <span className="text-sm text-ink">{pace.label}.</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {horseStyles.filter((h) => h.style).map((h) => {
              const edge = paceEdgeForStyle(pace, h.style)
              const cls = edge === 'plus' ? 'bg-green-soft text-green' : edge === 'moins' ? 'bg-rose-50 text-rose-600' : 'bg-page text-muted border border-line'
              return (
                <button key={h.num} onClick={() => openHorse(h.nom)} className={`chip text-[11px] ${cls}`}>
                  {h.num} {STYLE_LBL[h.style]}{edge === 'plus' ? ' ✓' : edge === 'moins' ? ' ✗' : ''}
                </button>
              )
            })}
          </div>
          <p className="text-[10px] text-muted">✓ = avantagé par le scénario · ✗ = désavantagé. Style déduit des commentaires d'après-course réels (Geny).</p>
        </div>
      )}
    </div>
  )
}

// Générateur de tickets : à partir du score + value, propose des champs par type de
// pari tenant dans un budget. Coût exact, gain laissé au rapport officiel (honnête).
const BUDGETS = [5, 10, 20, 50]

function TicketsSection({ rows }) {
  const [budget, setBudget] = useState(10)
  const tickets = useMemo(() => buildTickets(rows, { budget }), [rows, budget])
  return (
    <div className="px-4 py-3 border-t border-line">
      <div className="flex items-center gap-2 flex-wrap mb-2">
        <h3 className="heading text-sm text-green-deep">🎟️ Tickets suggérés</h3>
        <div className="flex items-center gap-1 ml-auto no-print">
          <span className="text-xs text-muted">Budget</span>
          {BUDGETS.map((b) => (
            <button
              key={b}
              onClick={() => setBudget(b)}
              className={`chip text-xs ${budget === b ? 'bg-gold text-ink font-semibold' : 'border border-line text-muted hover:bg-page'}`}
            >{b} €</button>
          ))}
        </div>
      </div>
      {!tickets.length ? (
        <p className="text-xs text-muted">Pas assez de partants notés pour proposer des tickets.</p>
      ) : (
        <div className="grid sm:grid-cols-2 gap-2">
          {tickets.map((t) => (
            <div key={t.id} className="rounded-lg border border-line bg-surface px-3 py-2">
              <div className="flex items-baseline gap-2">
                <span className="heading text-sm font-bold text-green-deep">{t.label}</span>
                <span className="ml-auto chip bg-gold-soft text-gold-deep text-xs font-semibold">{t.cost.toLocaleString('fr-FR')} €</span>
              </div>
              <div className="text-xs text-muted mt-0.5">{t.size} chevaux · {t.combos} combinaison{t.combos > 1 ? 's' : ''} à {t.unit} €</div>
              <div className="flex flex-wrap gap-1 mt-1.5">
                {t.horses.map((h) => (
                  <span key={h.num} className={`chip text-[11px] ${t.base.includes(h.num) ? 'bg-green-soft text-green font-semibold' : 'border border-line text-ink'}`}>
                    {h.num}
                  </span>
                ))}
              </div>
              {t.longshot != null && <div className="text-[10px] text-muted mt-1">Plus gros outsider du champ : cote {fmtCote(t.longshot)}</div>}
            </div>
          ))}
        </div>
      )}
      <p className="text-[10px] text-muted mt-2">
        Champs bâtis sur le score EquiAnalyse (noyau en vert = top score). Coût exact ; le gain dépend des rapports PMU officiels (inconnus avant la course). Jouez responsable.
      </p>
    </div>
  )
}

// Carte d'un pick de la synthèse : rang, cheval, cote/score + raisons.
function PickCard({ rank, r, onClick }) {
  const b = scoreBadge(r.score)
  return (
    <div className="rounded-lg border border-line bg-surface px-3 py-2">
      <div className="flex items-baseline gap-2">
        <span className="heading text-base font-bold text-green-deep">{rank}.</span>
        <span className="num-badge">{r.num}</span>
        <HorseName nom={r.nom} onClick={onClick} className="uppercase tracking-tight font-semibold truncate" />
        <span className="ml-auto font-bold gold-text whitespace-nowrap">{fmtCote(r.cote)}</span>
      </div>
      <div className="flex items-center gap-1.5 flex-wrap mt-1.5">
        {r.score != null && b && <span className={`chip ${b.cls}`}>{b.label} · {r.score}/100</span>}
        <Reasons r={r} />
      </div>
      {r.reason?.line && (
        <p className="text-xs text-muted mt-1.5 leading-snug">
          <span className="text-green-deep font-semibold">Pourquoi : </span>{r.reason.line}.
        </p>
      )}
    </div>
  )
}

// Raisons textuelles d'un pick (favori marché, ELO, forme, baisse de cote, value).
function Reasons({ r }) {
  const out = []
  if (r.isFav) out.push(['★ Favori du marché', 'bg-gold-soft text-gold-deep'])
  if (r.isBestElo && r.elo != null) out.push(['🔵 Meilleur ELO', 'bg-green-soft text-green'])
  if (r.forme != null && r.forme >= 0.6) out.push(['💪 En forme', 'bg-green-soft text-green'])
  if (r.move?.direction === 'down') out.push(['▼ Cote en baisse', 'bg-green-soft text-green'])
  const vb = valueBadge(r.valueBet)
  if (vb) out.push([vb.label, vb.cls])
  if (r.value) out.push([`💎 Sous-coté (presse ${r.value.coteJournaliste})`, 'bg-violet-100 text-violet-800'])
  if (!out.length) return null
  return <>{out.map(([label, cls]) => <span key={label} className={`chip text-[10px] ${cls}`}>{label}</span>)}</>
}

// Pastilles compactes de signaux d'une ligne du tableau (sous-ensemble des raisons).
function RowChips({ r }) {
  const out = []
  if (r.isFav) out.push(['★ Fav', 'bg-gold-soft text-gold-deep'])
  if (r.isBestElo && r.elo != null) out.push(['🔵 ELO', 'bg-green-soft text-green'])
  if (r.forme != null && r.forme >= 0.6) out.push(['💪 Forme', 'bg-green-soft text-green'])
  if (r.valueBet) out.push([`📈 Value +${r.valueBet.ev}%`, 'bg-emerald-100 text-emerald-800'])
  if (r.value) out.push(['💎 Sous-coté', 'bg-violet-100 text-violet-800'])
  if (!out.length) return <span className="text-muted text-xs">—</span>
  return (
    <span className="inline-flex items-center gap-1 flex-wrap">
      {out.map(([label, cls]) => <span key={label} className={`chip text-[10px] ${cls}`}>{label}</span>)}
    </span>
  )
}
