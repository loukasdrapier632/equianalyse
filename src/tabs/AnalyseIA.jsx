// Onglet « Analyse IA » : toutes les analyses prédictives/IA par course, sorties des
// programmes pour être regroupées ici — score de confiance EquiAnalyse, ELO & IA
// turf.bzh, prono TurfOStats, classement ELO du jour — plus un ASSISTANT déterministe
// qui répond depuis les vraies données de la course (aucun LLM, aucun coût API).
import { useEffect, useMemo, useRef, useState } from 'react'
import { bzhCourse, bzhCached } from '../services/external.js'
import { getProgramme, flattenProgramme } from '../services/pmu.js'
import { buildCourseModel } from '../services/courseModel.js'
import { toPmuDate, hhmm } from '../utils/dates.js'
import { cote as fmtCote, pct } from '../utils/format.js'
import { scoreBadge, eloRank } from '../services/score.js'
import { Section, Spinner, EmptyState, Badge } from '../components/ui.jsx'
import { FormScatter } from '../components/charts.jsx'
import { useApp } from '../components/AppContext.jsx'
import TurfostatsPanel from '../components/TurfostatsPanel.jsx'
import FiltresAvances from '../components/FiltresAvances.jsx'

export default function AnalyseIA() {
  const pmuDate = toPmuDate()
  const [courses, setCourses] = useState(null)
  const [courseId, setCourseId] = useState('')
  const [model, setModel] = useState(null)
  // null = aucun filtre actif (tout affiché) ; Set<num> = partants retenus.
  const [allowed, setAllowed] = useState(null)

  useEffect(() => {
    getProgramme(pmuDate).then((p) => {
      const cs = flattenProgramme(p).courses
      setCourses(cs)
      setCourseId((id) => id || cs[0]?.id || '')
    }).catch(() => setCourses([]))
  }, [pmuDate])

  const course = useMemo(() => courses?.find((c) => c.id === courseId), [courses, courseId])

  // Modèle de course construit UNE fois ici, partagé par le panneau de filtres,
  // l'assistant et la vue croisée (évite 3 fetchs identiques).
  useEffect(() => {
    if (!course) { setModel(null); return }
    let dead = false
    setModel(null)
    setAllowed(null)
    buildCourseModel(pmuDate, course).then((m) => !dead && setModel(m))
    return () => { dead = true }
  }, [pmuDate, course?.R, course?.C]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="space-y-4">
      <div className="card p-4">
        <h2 className="heading text-lg text-green-deep mb-1">🤖 Analyse IA</h2>
        <p className="text-xs text-muted mb-2">
          Pronostics & scores IA (score EquiAnalyse, ELO & IA turf.bzh, TurfOStats) + assistant data. 100 % données réelles.
        </p>
        {!courses && <Spinner label="Programme PMU…" />}
        {courses && !courses.length && <EmptyState icon="📅" title="Pas de programme aujourd'hui" />}
        {courses?.length > 0 && (
          <select className="input" value={courseId} onChange={(e) => setCourseId(e.target.value)}>
            {courses.map((c) => <option key={c.id} value={c.id}>R{c.R}C{c.C} {c.hippodrome} · {hhmm(c.heureDepart)} · {c.libelle?.slice(0, 50)}</option>)}
          </select>
        )}
      </div>

      {course && model && (
        <FiltresAvances key={courseId} rows={model.rows} course={course} onChange={setAllowed} />
      )}
      {course && <CourseChat pmuDate={pmuDate} course={course} model={model} />}
      {course && <CrossView pmuDate={pmuDate} course={course} model={model} allowed={allowed} />}
      {course && <div className="card"><TurfostatsPanel course={{ ...course, pmuDate }} /></div>}
      {course && <BzhSection pmuDate={pmuDate} course={course} allowed={allowed} />}
      <EloRanking pmuDate={pmuDate} />
    </div>
  )
}

// --- Vue croisée : score de confiance EquiAnalyse (PMU + ELO BZH) -----------------
function CrossView({ pmuDate, course, model, allowed }) {
  const { openHorse } = useApp()

  const allRows = model?.rows
  const rows = useMemo(
    () => (allRows && allowed ? allRows.filter((r) => allowed.has(r.num)) : allRows),
    [allRows, allowed]
  )
  const bzh = model?.bzh
  const scatter = (rows || []).filter((r) => r.forme != null && (r.elo != null || r.cote != null))
    .map((r) => ({ nom: r.nom, x: r.elo ?? r.cote, y: r.forme }))

  return (
    <Section
      title="🟡 Vue croisée — score de confiance EquiAnalyse"
      right={
        <div className="flex items-center gap-1.5">
          {allowed && <Badge className="bg-gold-soft text-gold-deep">🎛️ {rows?.length ?? 0}/{allRows?.length ?? 0} filtrés</Badge>}
          <Badge className="bg-green-soft text-green">{bzh?.available ? '✓ PMU + Turf BZH' : '✓ Données réelles PMU'}</Badge>
        </div>
      }
    >
      <p className="text-xs text-muted mb-3">
        Composantes réellement disponibles : cote PMU, musique officielle, historique réel
        {bzh?.available ? ', ELO Turf BZH' : ''}. Poids renormalisés — rien n'est inventé.
      </p>
      {!rows && <Spinner label="Croisement des sources…" />}
      {rows && !rows.length && (
        <EmptyState icon="🎛️" title="Aucun partant ne correspond aux filtres" hint="Élargissez ou réinitialisez vos critères dans « Filtres avancés »." />
      )}
      {rows && rows.length > 0 && (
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

// --- Turf BZH : table IA complète pour la course sélectionnée ---------------------
function BzhSection({ pmuDate, course, allowed }) {
  const [data, setData] = useState(null)
  useEffect(() => {
    let dead = false
    setData(null)
    bzhCourse(pmuDate, course.R, course.C).then((d) => !dead && setData(d))
    return () => { dead = true }
  }, [pmuDate, course.R, course.C])

  const horses = useMemo(
    () => (data?.horses && allowed ? data.horses.filter((h) => allowed.has(h.num)) : data?.horses),
    [data, allowed]
  )

  return (
    <Section
      title={`🔵 Scores ELO & prédictions IA — R${course.R}C${course.C}`}
      right={data?.available && <Badge className="bg-green-soft text-green">✓ turf.bzh · {new Date(data.fetchedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</Badge>}
    >
      {!data && <Spinner label="Connexion à turf.bzh…" />}
      {data && !data.available && (
        <EmptyState icon="📡" title="Données ELO indisponibles" hint={`turf.bzh inaccessible pour cette course (${data.reason}). Aucune donnée simulée n'est affichée.`} />
      )}
      {data?.available && !horses.length && (
        <EmptyState icon="🎛️" title="Aucun partant ne correspond aux filtres" hint="Élargissez ou réinitialisez vos critères dans « Filtres avancés »." />
      )}
      {data?.available && horses.length > 0 && (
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
              {horses.map((h) => {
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

// --- Classement ELO du jour (agrégé sur les courses déjà consultées) -------------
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

// --- Assistant déterministe : répond depuis les données réelles de la course ------
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

const SUGGESTIONS = ['Quel est ton pronostic ?', 'Qui est le favori ?', 'Y a-t-il un outsider intéressant ?', 'Meilleur ELO ?', 'Cheval en forme ?']

function CourseChat({ pmuDate, course, model }) {
  const { openHorse } = useApp()
  const [messages, setMessages] = useState([])
  const [input, setInput] = useState('')
  const scrollRef = useRef(null)

  useEffect(() => {
    setMessages([{ from: 'bot', text: `Pose-moi une question sur la course R${course.R}C${course.C} à ${course.hippodrome}. Je réponds uniquement à partir des données réelles (cote, ELO, forme, score).` }])
  }, [course.R, course.C]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { scrollRef.current?.scrollTo(0, scrollRef.current.scrollHeight) }, [messages])

  const send = (text) => {
    const q = (text ?? input).trim()
    if (!q) return
    const reply = model ? botAnswer(q, model) : "Je charge encore les données de la course, réessaie dans un instant."
    setMessages((m) => [...m, { from: 'me', text: q }, { from: 'bot', text: reply }])
    setInput('')
  }

  return (
    <Section title="💬 Assistant analyse (données réelles)">
      <div ref={scrollRef} className="max-h-72 overflow-y-auto space-y-2 mb-3 pr-1">
        {messages.map((m, i) => (
          <div key={i} className={`flex ${m.from === 'me' ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm whitespace-pre-line ${m.from === 'me' ? 'bg-green text-white' : 'bg-page text-ink'}`}>
              {m.text}
            </div>
          </div>
        ))}
        {!model && <div className="text-xs text-muted">⏳ Lecture des données de la course…</div>}
      </div>

      <div className="flex flex-wrap gap-1.5 mb-2">
        {SUGGESTIONS.map((s) => (
          <button key={s} onClick={() => send(s)} className="chip bg-green-soft text-green hover:bg-green hover:text-white text-xs">{s}</button>
        ))}
      </div>

      <form onSubmit={(e) => { e.preventDefault(); send() }} className="flex gap-2">
        <input
          className="input"
          placeholder="Ex : que vaut le 7 ? / un bon outsider ?"
          value={input}
          onChange={(e) => setInput(e.target.value)}
        />
        <button type="submit" className="btn-ghost text-sm shrink-0">Envoyer</button>
      </form>

      {model?.rows?.length > 0 && (
        <p className="text-[11px] text-muted mt-2">
          Astuce : clique un cheval dans la vue croisée ci-dessous pour sa fiche complète. Le top score actuel est{' '}
          <button className="underline hover:text-green" onClick={() => openHorse(model.rows[0].nom, { perfCtx: { pmuDate, R: course.R, C: course.C } })}>
            #{model.rows[0].num} {model.rows[0].nom}
          </button>.
        </p>
      )}
    </Section>
  )
}

// Trouve un cheval cité dans la question (par n° puis par nom).
function findHorse(rows, q) {
  const m = q.match(/\b(?:n[°o]?\s*)?(\d{1,2})\b/)
  if (m) { const r = rows.find((x) => x.num === Number(m[1])); if (r) return r }
  const nq = norm(q)
  return rows.find((x) => x.nom && nq.includes(norm(x.nom))) || null
}

const horseCard = (r) => {
  const bits = [`cote ${fmtCote(r.cote)}`]
  if (r.elo != null) bits.push(`ELO ${Math.round(r.elo)}${r.noteIA ? ` (note IA ${r.noteIA})` : ''}`)
  if (r.forme != null) bits.push(`forme ${Math.round(r.forme * 100)}%`)
  if (r.score != null) bits.push(`score ${r.score}/100`)
  return `#${r.num} ${r.nom} — ${bits.join(', ')}.`
}

// Réponses 100 % déterministes, dérivées du modèle de course (aucun LLM).
function botAnswer(q, model) {
  const rows = model?.rows || []
  if (!rows.length) return "Je n'ai pas les partants de cette course (programme indisponible)."
  const ql = norm(q)
  const byScore = [...rows] // déjà trié par score décroissant
  const withCote = rows.filter((r) => r.cote != null)
  const fav = withCote.length ? withCote.reduce((a, b) => (b.cote < a.cote ? b : a)) : null
  const bestElo = rows.filter((r) => r.elo != null).sort((a, b) => b.elo - a.elo)[0]
  const bestForme = rows.filter((r) => r.forme != null).sort((a, b) => b.forme - a.forme)[0]

  // Nb de partants
  if (/(combien|nombre).*(partant|cheval)|partants\s*\?/.test(ql)) return `${rows.length} partants déclarés.`

  // Favori (cote)
  if (/(favori|plus.*(courte|basse|petite).*cote|cote.*(basse|courte|petite))/.test(ql))
    return fav ? `Le favori du marché est ${horseCard(fav)}` : "Aucune cote disponible pour l'instant."

  // ELO
  if (/\belo\b/.test(ql))
    return bestElo ? `Meilleur ELO turf.bzh : ${horseCard(bestElo)}` : "Pas d'ELO turf.bzh disponible pour cette course."

  // Forme / musique
  if (/(forme|musique)/.test(ql))
    return bestForme ? `Le mieux en forme d'après sa musique : ${horseCard(bestForme)}` : "Pas de musique exploitable ici."

  // Value / outsider
  if (/(value|sous.?cot|outsider|rapport|surcot)/.test(ql)) {
    const cand = rows.filter((r) => r.score != null && r.cote != null)
      .map((r) => ({ r, edge: r.score - 100 / (r.cote + 1) }))
      .sort((a, b) => b.edge - a.edge)
    const v = cand.find((c) => c.r.cote >= 6) || cand[0]
    return v ? `Outsider au meilleur rapport score/cote : ${horseCard(v.r)} Le marché le paie généreusement vu son profil.` : "Pas assez de données pour juger les outsiders."
  }

  // Pronostic / conseil
  if (/(prono|conseil|tuyau|jouer|parier|gagnant|base|qui.*(gagne|conseille|joue)|meilleur cheval|ton avis)/.test(ql)) {
    const top = byScore.slice(0, 3).filter((r) => r.score != null)
    if (!top.length) return "Score indisponible (sources insuffisantes) — je ne préfère pas avancer un pronostic."
    const lines = top.map((r, i) => `${i + 1}. ${horseCard(r)}`)
    return `Mon classement par score de confiance EquiAnalyse :\n${lines.join('\n')}\n\n⚠️ Score algorithmique sur données réelles, pas une certitude.`
  }

  // Cheval précis
  const h = findHorse(rows, q)
  if (h) {
    const rank = byScore.findIndex((r) => r.num === h.num) + 1
    return `${horseCard(h)} Il se classe ${rank}${rank === 1 ? 'er' : 'e'} sur ${rows.length} au score de confiance.`
  }

  // Repli : top 3
  const top = byScore.slice(0, 3).filter((r) => r.score != null)
  return top.length
    ? `Je n'ai pas saisi la question, mais voici le top 3 au score :\n${top.map((r, i) => `${i + 1}. ${horseCard(r)}`).join('\n')}`
    : "Reformule ta question : je peux parler du favori, des ELO, de la forme, des outsiders ou d'un cheval précis (par numéro ou nom)."
}
