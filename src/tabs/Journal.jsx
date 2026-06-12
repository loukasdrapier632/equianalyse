// Journal de paris FICTIFS + analyses de courses notées. Aucune vraie mise.
import { useEffect, useMemo, useState } from 'react'
import { getProgramme, flattenProgramme, getParticipants, normParticipant } from '../services/pmu.js'
import { toPmuDate, hhmm } from '../utils/dates.js'
import { allBets, addBet, deleteBet, settlePending, journalStats, BET_TYPES, onJournalChange } from '../services/journal.js'
import { allRatings, ratingsCsv, onRatingsChange } from '../services/ratings.js'
import { downloadCsv, euros, pct, cote as fmtCote } from '../utils/format.js'
import { Section, Spinner, EmptyState, Stars, Badge } from '../components/ui.jsx'

export default function Journal() {
  const [, force] = useState(0)
  useEffect(() => {
    const off1 = onJournalChange(() => force((x) => x + 1))
    const off2 = onRatingsChange(() => force((x) => x + 1))
    settlePending().then((n) => n && force((x) => x + 1))
    return () => { off1(); off2() }
  }, [])

  const stats = journalStats()
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Kpi label="Paris placés" value={stats.total} />
        <Kpi label="Taux de réussite" value={stats.winRate != null ? pct(stats.winRate) : '—'} />
        <Kpi label="ROI fictif" value={stats.roi != null ? pct(stats.roi, 1) : '—'} colored={stats.roi} />
        <Kpi label="Solde fictif" value={euros(Math.round((stats.totalGain - stats.totalMise) * 100) / 100)} colored={stats.totalGain - stats.totalMise} />
      </div>

      <BetForm />
      <BetList />
      <MyAnalyses />
      <p className="text-xs text-muted text-center">
        💡 Journal 100 % fictif : aucune transaction réelle, aucun lien vers des sites de paris.
        Gains calculés sur les rapports définitifs PMU réels.
      </p>
    </div>
  )
}

function Kpi({ label, value, colored }) {
  const cls = colored == null ? 'text-green-deep' : colored >= 0 ? 'text-emerald-700' : 'text-rose-700'
  return (
    <div className="card px-3 py-4 text-center">
      <div className={`text-xl font-bold ${cls}`}>{value}</div>
      <div className="text-xs text-muted">{label}</div>
    </div>
  )
}

function BetForm() {
  const pmuDate = toPmuDate()
  const [courses, setCourses] = useState(null)
  const [courseId, setCourseId] = useState('')
  const [parts, setParts] = useState(null)
  const [type, setType] = useState('Gagnant')
  const [nums, setNums] = useState([])
  const [mise, setMise] = useState(2)

  useEffect(() => {
    getProgramme(pmuDate).then((p) => setCourses(flattenProgramme(p).courses)).catch(() => setCourses([]))
  }, [pmuDate])

  const course = useMemo(() => courses?.find((c) => c.id === courseId), [courses, courseId])

  useEffect(() => {
    setParts(null)
    setNums([])
    if (!course) return
    getParticipants(pmuDate, course.R, course.C).then((d) =>
      setParts((d?.participants || []).map(normParticipant).filter((p) => !p.nonPartant))
    )
  }, [courseId]) // eslint-disable-line react-hooks/exhaustive-deps

  const needed = { Gagnant: 1, 'Placé': 1, 'Couplé': 2, 'Tiercé': 3, 'Quarté': 4, 'Quinté': 5 }[type] || 1

  const toggleNum = (n) => {
    setNums((prev) => prev.includes(n) ? prev.filter((x) => x !== n) : (prev.length < needed ? [...prev, n] : prev))
  }

  const submit = () => {
    const sel = parts.filter((p) => nums.includes(p.num))
    addBet({
      pmuDate, R: course.R, C: course.C, hippodrome: course.hippodrome, libelle: course.libelle,
      type, nums, mise: +mise,
      cheval: sel[0]?.nom, jockey: sel[0]?.jockey, cote: sel[0]?.cote,
      nbPartants: parts.length,
    })
    setNums([])
  }

  return (
    <Section title="Nouveau pari fictif">
      {!courses && <Spinner label="Programme…" />}
      {courses && (
        <div className="space-y-3">
          <div className="grid sm:grid-cols-3 gap-3">
            <select className="input" value={courseId} onChange={(e) => setCourseId(e.target.value)}>
              <option value="">— Choisir une course du jour —</option>
              {courses.map((c) => (
                <option key={c.id} value={c.id}>R{c.R}C{c.C} {c.hippodrome} · {hhmm(c.heureDepart)} · {c.libelle?.slice(0, 40)}</option>
              ))}
            </select>
            <select className="input" value={type} onChange={(e) => { setType(e.target.value); setNums([]) }}>
              {BET_TYPES.map((t) => <option key={t}>{t}</option>)}
            </select>
            <div className="flex items-center gap-2">
              <input className="input" type="number" min="0.5" step="0.5" value={mise} onChange={(e) => setMise(e.target.value)} />
              <span className="text-sm text-muted whitespace-nowrap">€ (fictifs)</span>
            </div>
          </div>

          {course && !parts && <Spinner label="Partants…" />}
          {parts && (
            <>
              <div className="text-xs text-muted">Sélectionnez {needed} cheval{needed > 1 ? 'aux' : ''} ({nums.length}/{needed}) {needed > 1 ? '— ordre de clic = ordre joué' : ''}</div>
              <div className="flex flex-wrap gap-1.5">
                {parts.map((p) => (
                  <button
                    key={p.num}
                    onClick={() => toggleNum(p.num)}
                    className={`chip border ${nums.includes(p.num) ? 'bg-green text-white border-green' : 'border-line hover:border-green'}`}
                  >
                    <b>{p.num}</b> {p.nom} {p.cote != null && <span className="gold-text">({fmtCote(p.cote)})</span>}
                  </button>
                ))}
              </div>
              <button className="btn-gold" disabled={nums.length !== needed || !mise} onClick={submit}>
                Enregistrer le pari fictif
              </button>
            </>
          )}
        </div>
      )}
    </Section>
  )
}

function BetList() {
  const bets = allBets()
  const [, force] = useState(0)
  useEffect(() => onJournalChange(() => force((x) => x + 1)), [])
  return (
    <Section
      title="Mes paris"
      right={<button className="text-xs text-green hover:underline" onClick={() => settlePending().then(() => force((x) => x + 1))}>↻ Vérifier les résultats</button>}
    >
      {!bets.length && <EmptyState icon="🎫" title="Aucun pari fictif" hint="Enregistrez votre premier pronostic ci-dessus." />}
      {bets.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr><th className="th">Course</th><th className="th">Type</th><th className="th">Sélection</th><th className="th">Mise</th><th className="th">Résultat</th><th className="th"></th></tr>
            </thead>
            <tbody>
              {bets.map((b) => (
                <tr key={b.id}>
                  <td className="td text-sm">
                    <div className="font-semibold">R{b.R}C{b.C} {b.hippodrome}</div>
                    <div className="text-xs text-muted">{b.pmuDate.replace(/(\d{2})(\d{2})(\d{4})/, '$1/$2/$3')}</div>
                  </td>
                  <td className="td text-sm">{b.type}</td>
                  <td className="td text-sm">{b.nums.join('-')} {b.cheval && <span className="text-muted text-xs">({b.cheval})</span>}</td>
                  <td className="td text-sm">{b.mise} €</td>
                  <td className="td">
                    {b.status === 'pending' && <Badge className="bg-gold-soft text-gold-deep">En attente</Badge>}
                    {b.status === 'won' && <Badge className="bg-green-soft text-green">Gagné +{b.gain} €</Badge>}
                    {b.status === 'lost' && <Badge className="bg-rose-50 text-rose-700">Perdu −{b.mise} €</Badge>}
                  </td>
                  <td className="td"><button className="text-xs text-rose-600 hover:underline" onClick={() => deleteBet(b.id)}>✕</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  )
}

function MyAnalyses() {
  const ratings = allRatings()
  return (
    <Section
      title="Mes analyses de courses"
      right={ratings.length > 0 && (
        <button className="text-xs text-green hover:underline" onClick={() => downloadCsv('mes-analyses-courses.csv', ratingsCsv())}>
          ⬇ Export CSV
        </button>
      )}
    >
      {!ratings.length && <EmptyState icon="⭐" title="Aucune course notée" hint="Notez une course terminée depuis sa fiche." />}
      <ul className="divide-y divide-line">
        {ratings.map((r) => (
          <li key={`${r.pmuDate}-${r.R}-${r.C}`} className="py-2 flex items-center gap-3 flex-wrap">
            <span className="font-semibold text-sm">R{r.R}C{r.C} {r.hippodrome}</span>
            <span className="text-xs text-muted">{r.pmuDate.replace(/(\d{2})(\d{2})(\d{4})/, '$1/$2/$3')}</span>
            <Stars value={r.stars || 0} size="text-sm" />
            {r.qualite && <Badge className="bg-page text-muted">{r.qualite}</Badge>}
            {r.comment && <span className="text-xs text-muted italic flex-1 truncate">« {r.comment} »</span>}
          </li>
        ))}
      </ul>
    </Section>
  )
}
