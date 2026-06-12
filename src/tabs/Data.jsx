// Onglet Data : ELO & IA Turf BZH (réels, scrapés), cordes TurfData (API JSON)
// + vue croisée multi-sources. Jamais de données inventées.
import { useEffect, useMemo, useState } from 'react'
import { bzhCourse, bzhCached } from '../services/external.js'
import { getProgramme, flattenProgramme, getParticipants, normParticipant, getPerformances, extractHorseHistory } from '../services/pmu.js'
import { toPmuDate, hhmm } from '../utils/dates.js'
import { cote as fmtCote, pct } from '../utils/format.js'
import { musiqueScore } from '../services/stats.js'
import { confidenceScore, scoreBadge, eloRank } from '../services/score.js'
import { Section, Spinner, EmptyState, Badge } from '../components/ui.jsx'
import { FormScatter } from '../components/charts.jsx'
import { useApp } from '../components/AppContext.jsx'
import { CordesExplorer } from '../components/CordesPanel.jsx'

export default function Data() {
  const pmuDate = toPmuDate()
  const [courses, setCourses] = useState(null)
  const [courseId, setCourseId] = useState('')

  useEffect(() => {
    getProgramme(pmuDate).then((p) => {
      const cs = flattenProgramme(p).courses
      setCourses(cs)
      setCourseId((id) => id || cs[0]?.id || '')
    }).catch(() => setCourses([]))
  }, [pmuDate])

  const course = useMemo(() => courses?.find((c) => c.id === courseId), [courses, courseId])

  return (
    <div className="space-y-4">
      <div className="card p-4">
        <h2 className="heading text-lg text-green-deep mb-2">📊 Analyse de données</h2>
        {!courses && <Spinner label="Programme PMU…" />}
        {courses && !courses.length && <EmptyState icon="📅" title="Pas de programme aujourd'hui" />}
        {courses?.length > 0 && (
          <select className="input" value={courseId} onChange={(e) => setCourseId(e.target.value)}>
            {courses.map((c) => <option key={c.id} value={c.id}>R{c.R}C{c.C} {c.hippodrome} · {hhmm(c.heureDepart)} · {c.libelle?.slice(0, 50)}</option>)}
          </select>
        )}
      </div>
      {course && <CrossView pmuDate={pmuDate} course={course} />}
      {course && <BzhSection pmuDate={pmuDate} course={course} />}
      <EloRanking pmuDate={pmuDate} />
      <CordesExplorer />
    </div>
  )
}

// --- Vue croisée : PMU réel + ELO BZH si disponible ----------------------------
function CrossView({ pmuDate, course }) {
  const { openHorse } = useApp()
  const [rows, setRows] = useState(null)
  const [bzh, setBzh] = useState(null)

  useEffect(() => {
    let dead = false
    setRows(null)
    setBzh(null)
    Promise.all([
      getParticipants(pmuDate, course.R, course.C),
      getPerformances(pmuDate, course.R, course.C),
      bzhCourse(pmuDate, course.R, course.C),
    ]).then(([pData, perfData, bzhData]) => {
      if (dead) return
      setBzh(bzhData)
      const parts = (pData?.participants || []).map(normParticipant).filter((p) => !p.nonPartant)
      const allCotes = parts.filter((p) => p.cote != null).map((p) => p.cote)
      const elos = bzhData?.available ? bzhData.horses : null
      setRows(parts.map((p) => {
        const history = perfData ? extractHorseHistory(perfData, p.nom) : null
        const e = elos?.find((h) => h.num === p.num)
        return {
          ...p,
          forme: musiqueScore(p.musique),
          elo: e?.eloCheval ?? null,
          eloNorm: e && elos ? eloRank(e.eloCheval, elos.map((h) => h.eloCheval)) : null,
          score: confidenceScore(p, { history, allCotes, elo: e && elos ? eloRank(e.eloCheval, elos.map((h) => h.eloCheval)) : null }),
        }
      }).sort((a, b) => (b.score ?? -1) - (a.score ?? -1)))
    })
    return () => { dead = true }
  }, [pmuDate, course.R, course.C]) // eslint-disable-line react-hooks/exhaustive-deps

  const scatter = (rows || []).filter((r) => r.forme != null && (r.elo != null || r.cote != null))
    .map((r) => ({ nom: r.nom, x: r.elo ?? r.cote, y: r.forme }))

  return (
    <Section
      title="🟡 Vue croisée — score de confiance EquiAnalyse"
      right={<Badge className="bg-green-soft text-green">{bzh?.available ? '✓ PMU + Turf BZH' : '✓ Données réelles PMU'}</Badge>}
    >
      <p className="text-xs text-muted mb-3">
        Composantes réellement disponibles : cote PMU, musique officielle, historique réel
        {bzh?.available ? ', ELO Turf BZH' : ''}. Poids renormalisés — rien n'est inventé.
      </p>
      {!rows && <Spinner label="Croisement des sources…" />}
      {rows && (
        <>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className="th">N°</th><th className="th">Cheval</th><th className="th">Cote PMU</th>
                  {bzh?.available && <th className="th">ELO BZH</th>}
                  <th className="th">Forme</th><th className="th">Score EquiAnalyse</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const b = scoreBadge(r.score)
                  return (
                    <tr key={r.num} className="hover:bg-green-soft/40">
                      <td className="td"><span className="num-badge">{r.num}</span></td>
                      <td className="td">
                        <button className="font-semibold hover:text-green hover:underline" onClick={() => openHorse(r.nom, { perfCtx: { pmuDate, R: course.R, C: course.C } })}>
                          {r.nom}
                        </button>
                      </td>
                      <td className="td gold-text font-bold">{fmtCote(r.cote)}</td>
                      {bzh?.available && <td className="td"><EloBadge elo={r.elo} norm={r.eloNorm} /></td>}
                      <td className="td">
                        {r.forme != null ? (
                          <div className="w-20 h-2 rounded bg-page overflow-hidden">
                            <div className={`h-full ${r.forme >= 0.6 ? 'bg-green-bright' : r.forme >= 0.35 ? 'bg-gold' : 'bg-rose-400'}`} style={{ width: `${r.forme * 100}%` }} />
                          </div>
                        ) : '—'}
                      </td>
                      <td className="td">
                        {r.score != null && b ? <span className={`chip ${b.cls}`}>{b.label} · {r.score}/100</span> : '—'}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {scatter.length > 2 && (
            <div className="mt-4">
              <h4 className="text-xs font-semibold text-muted uppercase mb-1">
                Forme × {bzh?.available ? 'ELO Turf BZH' : 'Cote PMU'}
              </h4>
              <FormScatter data={scatter} xLabel={bzh?.available ? 'ELO' : 'Cote PMU'} />
            </div>
          )}
        </>
      )}
    </Section>
  )
}

export function EloBadge({ elo, norm }) {
  if (elo == null) return <span className="text-muted">—</span>
  const cls = norm == null ? 'bg-page text-muted'
    : norm >= 0.66 ? 'bg-green-soft text-green'
    : norm >= 0.33 ? 'bg-gold-soft text-gold-deep'
    : 'bg-rose-50 text-rose-700'
  return <span className={`chip font-mono ${cls}`}>{Math.round(elo)}</span>
}

// --- Turf BZH : table IA complète pour la course sélectionnée -------------------
function BzhSection({ pmuDate, course }) {
  const [data, setData] = useState(null)
  useEffect(() => {
    let dead = false
    setData(null)
    bzhCourse(pmuDate, course.R, course.C).then((d) => !dead && setData(d))
    return () => { dead = true }
  }, [pmuDate, course.R, course.C])

  return (
    <Section
      title={`🔵 Scores ELO & prédictions IA — R${course.R}C${course.C}`}
      right={data?.available && <Badge className="bg-green-soft text-green">✓ turf.bzh · {new Date(data.fetchedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</Badge>}
    >
      {!data && <Spinner label="Connexion à turf.bzh…" />}
      {data && !data.available && (
        <EmptyState icon="📡" title="Données ELO indisponibles" hint={`turf.bzh inaccessible pour cette course (${data.reason}). Aucune donnée simulée n'est affichée.`} />
      )}
      {data?.available && (
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="th">N°</th><th className="th">Cheval</th>
                <th className="th">ELO Cheval</th><th className="th hidden sm:table-cell">ELO Jockey</th><th className="th hidden md:table-cell">ELO Entr.</th>
                <th className="th">Note IA</th>
                <th className="th hidden sm:table-cell">IA Gagnant</th><th className="th hidden md:table-cell">IA Couplé</th><th className="th hidden md:table-cell">IA Quinté</th>
                <th className="th hidden lg:table-cell">Taux vict.</th>
              </tr>
            </thead>
            <tbody>
              {data.horses.map((h) => {
                const all = data.horses.map((x) => x.eloCheval)
                return (
                  <tr key={h.num} className="hover:bg-green-soft/40" title={h.resume?.slice(0, 300)}>
                    <td className="td"><span className="num-badge">{h.num}</span></td>
                    <td className="td font-semibold">{h.nom}</td>
                    <td className="td"><EloBadge elo={h.eloCheval} norm={eloRank(h.eloCheval, all)} /></td>
                    <td className="td hidden sm:table-cell font-mono text-sm">{h.eloJockey != null ? Math.round(h.eloJockey) : '—'}</td>
                    <td className="td hidden md:table-cell font-mono text-sm">{h.eloEntraineur != null ? Math.round(h.eloEntraineur) : '—'}</td>
                    <td className="td text-sm">{h.noteIA ?? '—'}</td>
                    <td className="td hidden sm:table-cell"><IaBar v={h.iaGagnant} /></td>
                    <td className="td hidden md:table-cell"><IaBar v={h.iaCouple} /></td>
                    <td className="td hidden md:table-cell"><IaBar v={h.iaQuinte} /></td>
                    <td className="td hidden lg:table-cell text-sm">{h.tauxVictoire != null ? pct(h.tauxVictoire / 100) : '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  )
}

function IaBar({ v }) {
  if (v == null) return <span className="text-muted">—</span>
  const p = v > 1 ? v : v * 100 // certains champs sont déjà en %
  return (
    <div className="flex items-center gap-1.5 min-w-16">
      <div className="w-12 h-1.5 rounded bg-page overflow-hidden">
        <div className={`h-full ${p >= 50 ? 'bg-green-bright' : p >= 20 ? 'bg-gold' : 'bg-rose-300'}`} style={{ width: `${Math.min(100, p)}%` }} />
      </div>
      <span className="text-xs text-muted">{Math.round(p)}%</span>
    </div>
  )
}

// --- Classement ELO du jour (agrégé sur les courses déjà consultées) -----------
function EloRanking({ pmuDate }) {
  const cached = bzhCached(pmuDate)
  const top = useMemo(() => {
    const best = new Map()
    for (const entry of cached) {
      for (const h of entry.horses || []) {
        if (h.eloCheval == null) continue
        const prev = best.get(h.nom)
        if (!prev || h.eloCheval > prev.eloCheval) best.set(h.nom, { ...h, rc: entry.rc })
      }
    }
    return [...best.values()].sort((a, b) => b.eloCheval - a.eloCheval).slice(0, 20)
  }, [cached])

  return (
    <Section title="🏆 Classement ELO du jour (chevaux déjà consultés)">
      {!top.length && (
        <EmptyState icon="📈" title="Aucune donnée ELO en cache" hint="Sélectionnez des courses ci-dessus : leur classement ELO turf.bzh alimentera ce tableau." />
      )}
      {top.length > 0 && (
        <table className="w-full">
          <thead><tr><th className="th w-10">#</th><th className="th">Cheval</th><th className="th">ELO</th><th className="th hidden sm:table-cell">Course</th><th className="th hidden sm:table-cell">Jockey</th></tr></thead>
          <tbody>
            {top.map((h, i) => (
              <tr key={h.nom} className={i === 0 ? 'bg-gold-soft/60' : ''}>
                <td className="td font-bold text-green-deep">{i + 1}</td>
                <td className="td font-semibold">{h.nom}</td>
                <td className="td font-mono font-bold gold-text">{Math.round(h.eloCheval)}</td>
                <td className="td hidden sm:table-cell text-sm">{h.rc}</td>
                <td className="td hidden sm:table-cell text-sm">{h.jockey}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Section>
  )
}

