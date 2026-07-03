// Onglet « Analyse IA » : les algorithmes déterministes par discipline —
// plat (inédits / handicaps / conditions-listed-groupe), trot (attelé / monté)
// et obstacle (haies / steeple / cross) — intégrés à EquiAnalyse, + un bouton
// « Test des résultats » qui rejoue les sélections de l'IA sur les arrivées et
// rapports PMU réels (5 € par pari : simple gagnant, couplé gagnant/placé, trio).
// L'analyse (synthèse Claude) ne tourne qu'en local ; les scores et le backtest
// fonctionnent partout. 100 % données réelles, jamais de mock.
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  getProgramme, getReunion, getAnalyse, postAnalyse, getSante, getBilan, getEtalons, getDigest, getNickFiche, getDamFiche,
  runBacktest, runBacktestOptimise, listReunions, listBacktestFilters, COTE_BANDS, BET_LINES, OPT_BET_LINES, OPT_POOL, STAKE,
} from '../services/platia.js'
import { Section, Spinner, EmptyState, Badge, ErrorBanner } from '../components/ui.jsx'
import { useApp } from '../components/AppContext.jsx'
import { deepHistory, historyConfigured } from '../services/history.js'
import { careerSummary } from '../services/stats.js'
import { pct } from '../utils/format.js'
import { localISO } from '../utils/dates.js'
import { genererRecapPdf } from '../services/platiaPdf.js'
import { FgReunionsBrowser } from '../components/FgEngages.jsx'

const todayISO = () => localISO(0)

// Montant en euros avec décimales (les dividendes PMU tombent rarement rond).
const eur = (n) =>
  n == null ? '—' : n.toLocaleString('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: 2 }) + ' €'

// Synthèse vocale (Web Speech API) du digest « Ma Journée » : lit à voix haute
// les coups du jour + value bets. Aucune dépendance externe ; renvoie une erreur
// lisible si le navigateur ne supporte pas la synthèse vocale.
async function speakDigest(date) {
  const synth = window.speechSynthesis
  if (!synth) throw new Error("La synthèse vocale n'est pas supportée par ce navigateur.")
  synth.cancel()
  const d = await getDigest(date)
  const frDate = new Date(date + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })
  const parts = [`Ma journée du ${frDate}.`]
  if (!d?.nbCourses) {
    parts.push('Aucune course analysée pour ce jour.')
  } else {
    parts.push(`${d.nbCourses} courses analysées.`)
    if (d.quinte) parts.push(`Quinté plus à ${d.quinte.hippodrome}, base ${d.quinte.base.map((b) => b.num).join(', ')}.`)
    if (d.topCoups?.length) {
      parts.push('Les coups du jour :')
      for (const c of d.topCoups) parts.push(`Réunion ${c.reunion} course ${c.course}, le numéro ${c.num}, ${c.nom}, score ${c.score}.`)
    }
    if (d.valueBets?.length) {
      parts.push('Value bets repérés :')
      for (const v of d.valueBets.slice(0, 3)) parts.push(`Numéro ${v.num}, ${v.nom}, à la cote de ${v.cote}.`)
    }
  }
  const u = new SpeechSynthesisUtterance(parts.join(' '))
  u.lang = 'fr-FR'
  u.rate = 1.02
  synth.speak(u)
}

const ALGO_LABEL = {
  inedits: 'Algo inédits',
  handicap: 'Algo handicaps',
  conditions: 'Algo conditions / listed / groupe',
  trot: 'Algo trot (attelé / monté)',
  obstacle: 'Algo obstacle (haies / steeple / cross)',
}

// Icône + libellé de chaque famille de courses (discipline regroupée).
const FAMILY_ICON = { plat: '🏇', trot: '🛺', obstacle: '🚧' }
const FAMILY_LABEL = { plat: 'Plat', trot: 'Trot', obstacle: 'Obstacle' }
const FAMILIES = ['plat', 'trot', 'obstacle']

// Résumé compact des familles d'une réunion : « 🏇3 · 🛺4 · 🚧1 ».
function familleResume(familles = {}) {
  return FAMILIES.filter((f) => familles[f] > 0)
    .map((f) => `${FAMILY_ICON[f]}${familles[f]}`)
    .join(' · ')
}

// Couleur d'un score 0-100 (chip). Vert = solide, rouge = faible, gris = non évalué.
function scoreCls(s) {
  if (s == null) return 'bg-page text-muted'
  if (s >= 70) return 'bg-emerald-100 text-emerald-800'
  if (s >= 55) return 'bg-lime-100 text-lime-800'
  if (s >= 40) return 'bg-amber-100 text-amber-800'
  return 'bg-rose-100 text-rose-700'
}

export default function PlatIA() {
  const [date, setDate] = useState(todayISO())
  const [terrain, setTerrain] = useState('')
  const [filtreFamille, setFiltreFamille] = useState('all') // all | plat | trot | obstacle
  const [programme, setProgramme] = useState(null)
  const [numReunion, setNumReunion] = useState(null)
  const [reunion, setReunion] = useState(null)
  const [analyse, setAnalyse] = useState(null)
  const [progress, setProgress] = useState(null)
  const [erreur, setErreur] = useState(null)
  const [sante, setSante] = useState(null)
  const [backtest, setBacktest] = useState(null) // null | 'strict' | 'optimise' | 'bilan' | 'recap' | 'etalons'
  const [etalonFocus, setEtalonFocus] = useState(null) // étalon à surligner à l'ouverture du classement

  // Ouvre le classement des étalons en surlignant un géniteur (depuis une fiche partant).
  function ouvrirEtalon(nom) {
    setEtalonFocus(nom || null)
    setBacktest('etalons')
  }

  useEffect(() => { getSante().then(setSante).catch(() => setSante({ claudeErreur: 'backend injoignable' })) }, [])

  useEffect(() => {
    setProgramme(null); setNumReunion(null); setReunion(null); setAnalyse(null); setErreur(null)
    getProgramme(date)
      .then(setProgramme)
      // PMU renvoie 204/erreur tant que la journée n'est pas ouverte : pour un jour
      // présent ou à venir, on traite ça comme « aucune réunion PMU » → repli FG.
      .catch((e) => (date >= todayISO() ? setProgramme({ date, reunions: [] }) : setErreur(e.message)))
  }, [date])

  useEffect(() => {
    if (numReunion == null) return
    setReunion(null); setAnalyse(null)
    getReunion(date, numReunion).then(setReunion).catch((e) => setErreur(e.message))
  }, [date, numReunion])

  async function ouvrirCourse(c) {
    setAnalyse(null)
    try {
      setAnalyse(await getAnalyse(date, numReunion, c.numOrdre))
    } catch {
      setAnalyse({ exists: false, numOrdre: c.numOrdre, libelle: c.libelle })
    }
  }

  async function analyserReunion(force = false) {
    if (!reunion || progress) return
    const aFaire = reunion.courses.filter((c) => force || !c.analysee)
    const erreurs = []
    setProgress({ fait: 0, total: aFaire.length, libelle: '', erreurs })
    for (let i = 0; i < aFaire.length; i++) {
      const c = aFaire[i]
      setProgress({ fait: i, total: aFaire.length, libelle: `C${c.numOrdre} — ${c.libelle}`, erreurs })
      try {
        const a = await postAnalyse(date, numReunion, c.numOrdre, { force, terrain: terrain || null })
        setAnalyse((cur) => (cur && cur.course === c.numOrdre ? a : cur))
      } catch (e) {
        erreurs.push(`C${c.numOrdre} : ${e.message}`)
      }
    }
    setProgress(null)
    getReunion(date, numReunion).then(setReunion).catch(() => {})
  }

  // Ouvre un PDF récapitulatif des 4 premiers choix de chaque course analysée
  // de la réunion (récupère chaque analyse complète depuis le cache serveur).
  async function ouvrirRecapPdf() {
    if (!reunion) return
    const analysees = reunion.courses.filter((c) => c.analysee)
    if (!analysees.length) {
      setErreur('Analyse au moins une course avant de générer le récapitulatif PDF.')
      return
    }
    // Onglet ouvert tout de suite : préserve le geste utilisateur (anti-popup).
    const win = window.open('', '_blank')
    try {
      const analyses = []
      for (const c of analysees) {
        try {
          analyses.push(await getAnalyse(date, numReunion, c.numOrdre))
        } catch { /* course illisible : ignorée */ }
      }
      if (!analyses.length) {
        if (win) win.close()
        setErreur('Aucune analyse récupérable pour le PDF.')
        return
      }
      await genererRecapPdf(date, reunion, analyses, win)
    } catch (e) {
      if (win) win.close()
      setErreur(e.message)
    }
  }

  async function analyserCourse(numOrdre, force) {
    setProgress({ fait: 0, total: 1, libelle: `C${numOrdre}`, erreurs: [] })
    try {
      setAnalyse(await postAnalyse(date, numReunion, numOrdre, { force, terrain: terrain || null }))
      getReunion(date, numReunion).then(setReunion).catch(() => {})
    } catch (e) {
      setErreur(e.message)
    }
    setProgress(null)
  }

  return (
    <div className="space-y-4">
      <div className="card p-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h2 className="heading text-lg text-green-deep mb-1">🤖 Analyse IA</h2>
            <p className="text-xs text-muted">Algorithmes déterministes par discipline — 🏇 plat · 🛺 trot · 🚧 obstacle — + synthèse IA</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => setBacktest((v) => (v === 'strict' ? null : 'strict'))}
              className={`chip border ${backtest === 'strict' ? 'bg-gold text-ink border-gold' : 'border-green text-green hover:bg-green-soft'} font-semibold`}
              title="Rejoue la sélection stricte de l'IA (ordre du score) sur les arrivées PMU réelles"
            >
              🧪 Test des résultats
            </button>
            <button
              onClick={() => setBacktest((v) => (v === 'optimise' ? null : 'optimise'))}
              className={`chip border ${backtest === 'optimise' ? 'bg-gold text-ink border-gold' : 'border-green text-green hover:bg-green-soft'} font-semibold`}
              title="Chevaux du pronostic IA + paris qui nous arrangent (Simple Gagnant toujours, Couplés seulement s'ils tombent)"
            >
              ✨ Test des résultats optimisé
            </button>
            <button
              onClick={() => setBacktest((v) => (v === 'recap' ? null : 'recap'))}
              className={`chip border ${backtest === 'recap' ? 'bg-gold text-ink border-gold' : 'border-green text-green hover:bg-green-soft'} font-semibold`}
              title="Teste automatiquement toutes les réunions analysées et présente un bilan par réunion dans un tableau"
            >
              📊 Récapitulatif des tests
            </button>
            <button
              onClick={() => setBacktest((v) => (v === 'bilan' ? null : 'bilan'))}
              className={`chip border ${backtest === 'bilan' ? 'bg-gold text-ink border-gold' : 'border-green text-green hover:bg-green-soft'} font-semibold`}
              title="Réussite de l'algo par discipline (top-1 / top-3), ROI des value bets et courbe de calibration, sur les arrivées PMU réelles"
            >
              📈 Bilan algo
            </button>
            <button
              onClick={() => setBacktest((v) => (v === 'etalons' ? null : 'etalons'))}
              className={`chip border ${backtest === 'etalons' ? 'bg-gold text-ink border-gold' : 'border-green text-green hover:bg-green-soft'} font-semibold`}
              title="Classe les géniteurs (pères) les plus rentables sur les analyses archivées : volume, % victoire / top-3 et ROI 1 € gagnant au rapport PMU réel"
            >
              🐎 Étalons du moment
            </button>
            <button
              onClick={() => { speakDigest(date).catch((e) => setErreur(e.message)) }}
              className="chip border border-green text-green hover:bg-green-soft font-semibold"
              title="Lit à voix haute le digest « Ma Journée » de la date sélectionnée (coups du jour + value bets)"
            >
              🔊 Écouter Ma Journée
            </button>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-3">
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="rounded-lg border border-line bg-surface px-3 py-1.5 text-sm"
          />
          <label className="flex items-center gap-2 text-sm text-muted">
            Terrain annoncé :
            <select
              value={terrain}
              onChange={(e) => setTerrain(e.target.value)}
              className="rounded-lg border border-line bg-surface px-2 py-1.5 text-sm"
            >
              <option value="">auto / inconnu</option>
              <option value="bon">Bon</option>
              <option value="souple">Souple</option>
              <option value="lourd">Lourd</option>
              <option value="psf">PSF</option>
            </select>
          </label>
          {sante?.claudeErreur && (
            <span className="chip bg-amber-100 text-amber-800" title={sante.claudeErreur}>
              IA indisponible (scores OK)
            </span>
          )}
        </div>
      </div>

      {backtest === 'recap'
        ? <RecapPanel key="recap" />
        : backtest === 'bilan'
          ? <BilanPanel key="bilan" />
          : backtest === 'etalons'
            ? <EtalonsPanel key="etalons" focus={etalonFocus} />
            : backtest && <BacktestPanel key={backtest} optimise={backtest === 'optimise'} />}

      {erreur && <ErrorBanner message={erreur} />}

      {/* Réunions */}
      {!programme && !erreur && <Spinner label="Chargement du programme…" />}
      {programme && (
        <Section title="Réunions du jour">
          {!programme.reunions.length ? (
            date >= todayISO() ? (
              // PMU n'a pas (encore) publié les partants : on bascule sur les
              // engagements France Galop, disponibles plusieurs jours à l'avance.
              <div className="space-y-3">
                <div className="rounded-xl border border-gold/40 bg-gold-soft/50 p-3 text-sm text-ink">
                  <span className="font-semibold text-green-deep">Partants PMU pas encore publiés.</span>{' '}
                  Engagements déclarés à France Galop pour ce jour (l'analyse IA reste indisponible tant que le PMU n'a pas ouvert la course) :
                </div>
                <FgReunionsBrowser date={date} autoOpenSingle />
              </div>
            ) : (
              <EmptyState icon="📅" title="Aucune réunion ce jour" />
            )
          ) : (
            <div className="flex flex-wrap gap-2">
              {programme.reunions.map((r) => (
                <button
                  key={r.numOfficiel}
                  onClick={() => setNumReunion(r.numOfficiel)}
                  className={`rounded-xl border px-3 py-2 text-sm transition ${
                    numReunion === r.numOfficiel ? 'border-green bg-green text-white' : 'border-line bg-surface hover:border-green'
                  }`}
                >
                  <span className="font-bold">R{r.numOfficiel}</span> {r.hippodrome}
                  <span className="ml-1.5 text-xs opacity-70">
                    {r.pays !== 'FRA' && r.pays ? r.pays + ' · ' : ''}{familleResume(r.familles) || `${r.courses} c.`}
                  </span>
                </button>
              ))}
            </div>
          )}
        </Section>
      )}

      {/* Courses de la réunion */}
      {reunion && (
        <Section
          title={`R${reunion.reunion} · ${reunion.hippodrome}`}
          right={
            <div className="flex gap-2">
              <button onClick={() => analyserReunion(false)} disabled={!!progress}
                className="chip bg-green text-white hover:bg-green-deep disabled:opacity-40">Analyser la réunion</button>
              <button onClick={() => analyserReunion(true)} disabled={!!progress}
                className="chip border border-line text-muted hover:border-green disabled:opacity-40" title="Relance tout, courses déjà analysées comprises">Tout ré-analyser</button>
              <button onClick={ouvrirRecapPdf} disabled={!!progress || !reunion.courses.some((c) => c.analysee)}
                className="chip border border-gold text-gold-deep hover:bg-gold-soft disabled:opacity-40"
                title="Génère un PDF récapitulatif des 4 premiers choix de chaque course analysée">📄 Export PDF</button>
            </div>
          }
        >
          {progress && (
            <div className="mb-3 rounded-xl border border-line bg-page p-3">
              <div className="mb-1 flex justify-between text-xs text-muted">
                <span>Analyse en cours : {progress.libelle}</span>
                <span>{progress.fait}/{progress.total}</span>
              </div>
              <div className="h-2 overflow-hidden rounded bg-line/40">
                <div className="h-full bg-green transition-all" style={{ width: `${(progress.fait / Math.max(1, progress.total)) * 100}%` }} />
              </div>
              {progress.erreurs.length > 0 && <div className="mt-2 text-xs text-rose-600">{progress.erreurs.join(' · ')}</div>}
            </div>
          )}

          <DisciplineFilter courses={reunion.courses} value={filtreFamille} onChange={setFiltreFamille} />

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {reunion.courses
              .filter((c) => filtreFamille === 'all' || (c.famille || 'plat') === filtreFamille)
              .map((c) => (
              <button
                key={c.numOrdre}
                onClick={() => ouvrirCourse(c)}
                className={`rounded-xl border p-3 text-left transition hover:border-green ${
                  analyse?.course === c.numOrdre ? 'border-green bg-green-soft/40' : 'border-line bg-surface'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold">{FAMILY_ICON[c.famille] || '🏇'} C{c.numOrdre}</span>
                  <Badge className="bg-green-soft text-green">{c.badge}</Badge>
                </div>
                <div className="mt-1 truncate text-sm">{c.libelle}</div>
                <div className="mt-1 text-xs text-muted">
                  {c.distance} m · {c.partants} partants
                  {c.analysee && <span className="ml-2 font-semibold text-green">✓ analysée</span>}
                </div>
              </button>
            ))}
          </div>
        </Section>
      )}

      {/* Course non analysée */}
      {analyse && analyse.exists === false && (
        <Section title={`C${analyse.numOrdre} — ${analyse.libelle}`}>
          <EmptyState
            icon="🤖"
            title="Pas encore analysée"
            hint="L'analyse (synthèse IA) tourne en local et prend 1 à 3 min par course."
          />
          <div className="text-center">
            <button onClick={() => analyserCourse(analyse.numOrdre, false)} disabled={!!progress}
              className="chip bg-green text-white hover:bg-green-deep disabled:opacity-40">Analyser cette course</button>
          </div>
        </Section>
      )}

      {/* Analyse de la course */}
      {analyse && analyse.partants && (
        <CourseTable analyse={analyse} onReanalyser={() => analyserCourse(analyse.course, true)} busy={!!progress} onOpenEtalon={ouvrirEtalon} />
      )}
    </div>
  )
}

// Chips de filtre par discipline au-dessus des courses d'une réunion. Seules les
// familles réellement présentes dans la réunion sont proposées ; masqué quand la
// réunion ne contient qu'une seule famille (rien à filtrer).
function DisciplineFilter({ courses, value, onChange }) {
  const counts = { plat: 0, trot: 0, obstacle: 0 }
  for (const c of courses) counts[c.famille || 'plat']++
  const present = FAMILIES.filter((f) => counts[f] > 0)
  if (present.length <= 1) return null
  const Chip = ({ id, label }) => (
    <button
      onClick={() => onChange(id)}
      className={`chip border text-sm ${value === id ? 'bg-green text-white border-green' : 'border-line text-muted hover:border-green'}`}
    >
      {label}
    </button>
  )
  return (
    <div className="mb-3 flex flex-wrap gap-2">
      <Chip id="all" label={`Toutes (${courses.length})`} />
      {present.map((f) => (
        <Chip key={f} id={f} label={`${FAMILY_ICON[f]} ${FAMILY_LABEL[f]} (${counts[f]})`} />
      ))}
    </div>
  )
}

// === Tableau d'analyse d'une course =========================================
function CourseTable({ analyse, onReanalyser, busy, onOpenEtalon }) {
  const { openHorse } = useApp()
  const [sel, setSel] = useState(null)
  const [nick, setNick] = useState(null) // { pere, pereMere } du croisement ouvert
  const [dam, setDam] = useState(null) // nom de la poulinière dont la fiche est ouverte
  const critIds = Object.keys(analyse.poids || {})
  const labels = {}
  for (const p of analyse.partants) for (const [id, c] of Object.entries(p.criteres)) labels[id] = c.label
  const heure = analyse.heureDepart
    ? new Date(analyse.heureDepart).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
    : null

  return (
    <Section
      title={`${FAMILY_ICON[analyse.famille] || '🏇'} C${analyse.course} — ${analyse.libelle}`}
      right={
        <button onClick={onReanalyser} disabled={busy}
          className="chip border border-line text-muted hover:border-green disabled:opacity-40">Ré-analyser</button>
      }
    >
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        <Badge className="bg-green text-white">{analyse.badge}</Badge>
        <span className="text-muted">
          {analyse.hippodrome} · {analyse.distance} m{heure ? ` · ${heure}` : ''} · terrain : {analyse.terrain ? `${analyse.terrain} (${analyse.terrainSource})` : 'inconnu'}
        </span>
        <span className="text-xs text-muted/70">{ALGO_LABEL[analyse.algo]}</span>
      </div>

      {analyse.iaError && <div className="mb-3 chip bg-amber-100 text-amber-800">Scores OK — synthèse IA indisponible : {analyse.iaError}</div>}
      {!analyse.genyOk && <div className="mb-3 chip bg-amber-100 text-amber-800">Course non trouvée sur Geny : critères terrain / hippodrome / valeur limités.</div>}
      {analyse.ia?.avis && (
        <div className="mb-4 rounded-xl bg-green-soft/40 p-3 text-sm leading-relaxed">
          <span className="mr-1 font-semibold text-green-deep">Avis IA :</span>{analyse.ia.avis}
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr>
              <th className="th">N°</th>
              <th className="th">Cheval</th>
              <th className="th text-center">Score</th>
              {critIds.map((id) => (
                <th key={id} className="th text-center" title={labels[id]}>{(labels[id] || id).split(' ')[0]}</th>
              ))}
              <th className="th">Flags</th>
            </tr>
          </thead>
          <tbody>
            {analyse.partants.map((p) => (
              <tr key={p.numPmu}
                onClick={() => setSel(sel === p.numPmu ? null : p.numPmu)}
                className={`cursor-pointer hover:bg-green-soft/40 ${sel === p.numPmu ? 'bg-green-soft/40' : ''}`}>
                <td className="td"><span className="num-badge">{p.numPmu}</span></td>
                <td className="td">
                  <div className="font-semibold">{p.nom}</div>
                  <div className="text-xs text-muted">{p.jockey} · {p.entraineur}{p.poids ? ` · ${p.poids} kg` : ''}</div>
                </td>
                <td className="td text-center">
                  <span className={`inline-block min-w-[2.6rem] rounded-lg px-2 py-1 font-bold ${scoreCls(p.score)}`}>{p.score ?? '—'}</span>
                  {p.couverture != null && p.couverture < 100 && (
                    <div className="mt-0.5 text-[10px] text-muted" title="Part des critères évaluables">{p.couverture}% évalué</div>
                  )}
                </td>
                {critIds.map((id) => {
                  const c = p.criteres[id]
                  return (
                    <td key={id} className="td text-center" title={c?.detail || ''}>
                      <span className={`inline-block min-w-[2.2rem] rounded px-1.5 py-0.5 text-xs font-semibold ${scoreCls(c?.score)}`}>{c?.score ?? '·'}</span>
                    </td>
                  )
                })}
                <td className="td">
                  {p.flags.map((f) => <span key={f} className="mr-1 chip bg-green-soft text-green text-[11px]">{f}</span>)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {sel != null && (
        <HorseDetail
          partant={analyse.partants.find((p) => p.numPmu === sel)}
          ia={analyse.ia?.partants?.[sel]}
          onClose={() => setSel(null)}
          onOpenHorse={(nom) => openHorse(nom)}
          onOpenEtalon={onOpenEtalon}
          onOpenNick={(pere, pereMere) => setNick({ pere, pereMere })}
          onOpenDam={(nom) => setDam(nom)}
        />
      )}

      {nick && <NickFicheModal pere={nick.pere} pereMere={nick.pereMere} onClose={() => setNick(null)} />}
      {dam && <DamFicheModal nom={dam} onClose={() => setDam(null)} />}
    </Section>
  )
}

function HorseDetail({ partant: p, ia, onClose, onOpenHorse, onOpenEtalon, onOpenNick, onOpenDam }) {
  if (!p) return null
  const lignes = p.criteres.lignes?.confrontations || []
  const resumeTerrain = p.criteres.terrain?.resume
  return (
    <div className="mt-4 rounded-xl border border-line bg-page p-4">
      <div className="mb-2 flex items-start justify-between gap-3">
        <div>
          <h4 className="text-base font-bold">
            <button className="hover:text-green hover:underline" onClick={() => onOpenHorse(p.nom)}>N°{p.numPmu} {p.nom}</button>
            <span className={`ml-2 inline-block rounded-lg px-2 py-0.5 text-sm font-bold ${scoreCls(p.score)}`}>{p.score ?? '—'}/100</span>
          </h4>
          <div className="mt-0.5 text-xs text-muted">
            {p.jockey} · {p.entraineur}{p.proprietaire ? ` · prop. ${p.proprietaire}` : ''}{p.handicapValeur != null ? ` · valeur ${p.handicapValeur}` : ''}
          </div>
          {(p.pere || p.pereMere) && (
            <div className="mt-0.5 text-xs text-muted">
              par{' '}
              {p.pere
                ? <button className="font-semibold text-green hover:underline" onClick={() => onOpenEtalon?.(p.pere)} title="Voir le classement de rentabilité de cet étalon">{p.pere}</button>
                : <b>?</b>}
              {' '}et{' '}
              {p.mere
                ? <button className="font-semibold text-green hover:underline" onClick={() => onOpenDam?.(p.mere)} title="Fiche poulinière : souche maternelle + produits réels déjà courus">{p.mere}</button>
                : <b>?</b>}
              {' '}(par <b>{p.pereMere || '?'}</b>)
              {p.pere && p.pereMere && (
                <button
                  className="ml-2 chip bg-green-soft text-green text-[11px] hover:bg-green hover:text-white"
                  onClick={() => onOpenNick?.(p.pere, p.pereMere)}
                  title="Fiche du croisement : note + produits réels déjà courus">
                  🧬 croisement
                </button>
              )}
            </div>
          )}
          {/* Signaux génétiques : consanguinité (line-breeding) + souche black-type */}
          {(inbreedingLabel(p.consanguinite) || p.souche?.label) && (
            <div className="mt-1 flex flex-wrap gap-1.5">
              {inbreedingLabel(p.consanguinite) && (
                <span className="chip bg-rose-50 text-rose-700 text-[11px]" title={p.consanguinite?.resume || 'Ancêtre dupliqué père × mère'}>
                  🩸 {inbreedingLabel(p.consanguinite)}
                </span>
              )}
              {p.souche?.label && (
                <span className="chip bg-gold-soft text-gold-deep text-[11px]" title={`Black-type ${p.souche.note}/5 — souche maternelle d'élite`}>
                  ⭐ {p.souche.label}
                </span>
              )}
            </div>
          )}
        </div>
        <button onClick={onClose} className="rounded-lg px-2 py-1 text-muted hover:bg-line/40">✕</button>
      </div>

      {ia?.synthese && <p className="mb-2 text-sm leading-relaxed">{ia.synthese}</p>}
      {ia?.presse && (
        <p className="mb-3 rounded-lg bg-surface p-2.5 text-sm italic text-muted">
          <span className="mr-1 font-semibold not-italic text-green-deep">Presse :</span>{ia.presse}
        </p>
      )}

      <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
        {Object.entries(p.criteres).map(([id, c]) => (
          <div key={id} className="rounded-lg bg-surface p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-muted">
                {c.label}
                {c.parLignee && <span className="ml-1 rounded bg-gold-soft px-1 py-0.5 text-[9px] font-bold text-gold-deep normal-case" title="Estimé par le pedigree faute d'aptitude prouvée sur ce terrain">🧬 lignée</span>}
              </span>
              <span className={`rounded px-1.5 py-0.5 text-xs font-bold ${scoreCls(c.score)}`}>{c.score ?? 'n/c'}</span>
            </div>
            <div className="mt-1 text-xs leading-relaxed text-muted">{c.detail}</div>
            {id === 'terrain' && resumeTerrain && (
              <div className="mt-1.5 flex flex-wrap gap-2 text-[11px] text-muted">
                {Object.entries(resumeTerrain).map(([b, r]) => (
                  <span key={b} className="rounded bg-page px-1.5 py-0.5">{b} : {r.top3}/{r.courses} top-3</span>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      {lignes.length > 0 && (
        <div className="mt-3">
          <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Confrontations directes avec les partants du jour</div>
          <table className="w-full text-xs">
            <tbody>
              {lignes.map((l, i) => (
                <tr key={i} className="border-b border-line">
                  <td className="py-1 pr-2">{l.date}</td>
                  <td className="py-1 pr-2">{l.course || l.hippodrome}</td>
                  <td className="py-1 pr-2">{l.maPlace}e contre <b>{l.adversaire}</b> ({l.saPlace}e)</td>
                  <td className={`py-1 font-semibold ${l.battu ? 'text-green' : 'text-rose-600'}`}>{l.battu ? 'battu ✓' : 'battu par ✗'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

// === Panneau « Test des résultats » (backtest 5 € / pari) ===================
// `optimise` bascule sur la logique optimisée : réservoir top OPT_POOL du
// pronostic IA + paris qui nous arrangent (Simple Gagnant toujours, Couplés
// seulement quand 2 chevaux IA sont vraiment à l'arrivée).
function BacktestPanel({ optimise = false }) {
  const lines = optimise ? OPT_BET_LINES : BET_LINES
  const run = optimise ? runBacktestOptimise : runBacktest

  const [running, setRunning] = useState(false)
  const [prog, setProg] = useState(null)
  const [res, setRes] = useState(null)
  const [err, setErr] = useState(null)
  const [reunions, setReunions] = useState(null) // liste des réunions analysées
  const [choix, setChoix] = useState('ALL')      // 'ALL' ou clé date#reunion
  const [opts, setOpts] = useState({ hippodromes: [], months: [] }) // valeurs de filtre
  const [hippo, setHippo] = useState('')   // '' = tous
  const [mois, setMois] = useState('')     // '' = tous ('YYYY-MM' sinon)
  const [bande, setBande] = useState('')   // '' = toutes cotes, sinon clé COTE_BANDS

  useEffect(() => {
    listReunions().then(setReunions).catch(() => setReunions([]))
    listBacktestFilters().then(setOpts).catch(() => setOpts({ hippodromes: [], months: [] }))
  }, [])

  async function lancer() {
    setRunning(true); setRes(null); setErr(null); setProg({ done: 0, total: 0 })
    try {
      // Combine le filtre réunion (existant) + hippodrome / mois / bande de cote.
      const filter = {}
      if (choix !== 'ALL') {
        const r = reunions.find((x) => x.key === choix)
        if (r) { filter.date = r.date; filter.reunion = r.reunion }
      }
      if (hippo) filter.hippodrome = hippo
      if (mois) filter.month = mois
      if (bande) {
        const b = COTE_BANDS.find((x) => x.key === bande)
        if (b) { filter.coteMin = b.min; filter.coteMax = b.max }
      }
      setRes(await run({ onProgress: setProg, filter: Object.keys(filter).length ? filter : undefined }))
    } catch (e) {
      setErr(e.message)
    }
    setRunning(false)
  }

  const frMonth = (m) => {
    const [y, mo] = m.split('-')
    return new Date(+y, +mo - 1, 1).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })
  }

  const netCls = (n) => (n > 0 ? 'text-green' : n < 0 ? 'text-rose-600' : 'text-muted')

  return (
    <Section title={optimise
      ? '✨ Test des résultats optimisé — paris qui nous arrangent'
      : '🧪 Test des résultats — aurais-je gagné en suivant l\'IA ?'}>
      {optimise ? (
        <p className="mb-3 text-xs text-muted">
          Mise de <b>{STAKE} €</b> par pari, à partir des <b>{OPT_POOL} chevaux du pronostic IA</b> (top score) :
          <b> Simple Gagnant</b> toujours joué (gagnant si un cheval IA gagne) ; <b>Couplé Gagnant</b> & <b>Couplé Placé</b> comptés
          uniquement quand 2 chevaux IA sont <b>vraiment à l'arrivée</b>, à la combinaison la mieux payée. Réglé sur
          les arrivées et rapports PMU <b>réels</b>. Seules les courses analysées <b>déjà arrivées</b> sont comptées.
        </p>
      ) : (
        <p className="mb-3 text-xs text-muted">
          Mise de <b>{STAKE} €</b> par pari sur la sélection de l'IA (top score), réglée sur les arrivées et
          rapports PMU <b>réels</b> : Simple Gagnant (1er choix), Couplé Gagnant & Placé (2 premiers), Trio (3 premiers).
          Seules les courses analysées <b>déjà arrivées</b> sont comptées.
        </p>
      )}

      {/* Choix de la réunion + lancement explicite */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <label className="text-sm text-muted">Réunion à tester :</label>
        <select
          value={choix}
          onChange={(e) => setChoix(e.target.value)}
          disabled={running || !reunions}
          className="rounded-lg border border-line bg-surface px-2 py-1.5 text-sm max-w-full"
        >
          <option value="ALL">Toutes les réunions analysées{reunions ? ` (${reunions.length})` : ''}</option>
          {(reunions || []).map((r) => (
            <option key={r.key} value={r.key}>
              {frShort(r.date)} · R{r.reunion} {r.hippodrome} ({r.courses} course{r.courses > 1 ? 's' : ''})
            </option>
          ))}
        </select>
        <button onClick={lancer} disabled={running || !reunions}
          className="chip bg-gold text-ink font-semibold hover:bg-gold-deep disabled:opacity-40">
          {running ? 'Calcul…' : '▶ Lancer le test'}
        </button>
      </div>

      {/* Filtres avancés : hippodrome · mois · bande de cote du 1er choix IA */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <label className="text-sm text-muted">Filtres :</label>
        <select value={hippo} onChange={(e) => setHippo(e.target.value)} disabled={running}
          className="rounded-lg border border-line bg-surface px-2 py-1.5 text-sm">
          <option value="">Tous les hippodromes</option>
          {opts.hippodromes.map((h) => <option key={h} value={h}>{h}</option>)}
        </select>
        <select value={mois} onChange={(e) => setMois(e.target.value)} disabled={running}
          className="rounded-lg border border-line bg-surface px-2 py-1.5 text-sm">
          <option value="">Tous les mois</option>
          {opts.months.map((m) => <option key={m} value={m}>{frMonth(m)}</option>)}
        </select>
        <div className="flex items-center gap-1">
          <button onClick={() => setBande('')} disabled={running}
            className={`chip text-xs ${bande === '' ? 'bg-green text-white' : 'border border-line text-muted hover:bg-page'}`}>Toutes cotes</button>
          {COTE_BANDS.map((b) => (
            <button key={b.key} onClick={() => setBande(b.key)} disabled={running}
              className={`chip text-xs ${bande === b.key ? 'bg-green text-white' : 'border border-line text-muted hover:bg-page'}`}>{b.label}</button>
          ))}
        </div>
      </div>

      {reunions && !reunions.length && (
        <EmptyState icon="📭" title="Aucune analyse en cache" hint="Analyse au moins une réunion avant de lancer le test." />
      )}

      {running && prog && (
        <div className="mb-3">
          <div className="mb-1 flex justify-between text-xs text-muted">
            <span>Règlement sur les rapports PMU…</span>
            <span>{prog.done}/{prog.total}</span>
          </div>
          <div className="h-2 overflow-hidden rounded bg-line/40">
            <div className="h-full bg-gold transition-all" style={{ width: `${(prog.done / Math.max(1, prog.total)) * 100}%` }} />
          </div>
        </div>
      )}

      {err && <ErrorBanner message={err} />}
      {!running && !res && !err && reunions?.length > 0 && (
        <EmptyState icon="🎯" title="Backtest des sélections IA" hint="Choisis une réunion puis clique « Lancer le test » pour la confronter au résultat réel." />
      )}

      {res && (
        <div className="space-y-4">
          {res.settled === 0 ? (
            <EmptyState icon="🕓" title="Aucune course exploitable" hint={`${res.total} analyse(s) en cache, mais aucune n'a encore d'arrivée définitive PMU.`} />
          ) : (
            <>
              {/* Bilan global */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <Stat label="Courses jouées" value={res.settled} />
                <Stat label="Total misé" value={eur(res.mise)} />
                <Stat label="Total gains" value={eur(res.gain)} />
                <Stat label="Bilan net" value={eur(res.net)} cls={netCls(res.net)} sub={res.roi != null ? `ROI ${pct(res.roi)}` : null} />
              </div>

              {/* Détail par type de pari */}
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr>
                      <th className="th">Type de pari</th>
                      <th className="th text-center">Paris</th>
                      <th className="th text-center">Gagnés</th>
                      <th className="th text-center">Réussite</th>
                      <th className="th text-right">Misé</th>
                      <th className="th text-right">Gains</th>
                      <th className="th text-right">Net</th>
                      <th className="th text-right">ROI</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((def) => {
                      const t = res.perType[def.key]
                      return (
                        <tr key={def.key} className="hover:bg-green-soft/40">
                          <td className="td font-semibold">{t.label}</td>
                          <td className="td text-center">{t.n}</td>
                          <td className="td text-center">{t.won}</td>
                          <td className="td text-center">{t.winRate != null ? pct(t.winRate) : '—'}</td>
                          <td className="td text-right">{eur(t.mise)}</td>
                          <td className="td text-right">{eur(t.gain)}</td>
                          <td className={`td text-right font-semibold ${netCls(t.net)}`}>{eur(t.net)}</td>
                          <td className={`td text-right ${netCls(t.net)}`}>{t.roi != null ? pct(t.roi) : '—'}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              {/* Détail course par course */}
              <details className="rounded-xl border border-line bg-page p-3">
                <summary className="cursor-pointer text-sm font-semibold text-green-deep">Détail course par course ({res.results.length})</summary>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr>
                        <th className="th">Course</th>
                        <th className="th">Sélection IA</th>
                        <th className="th">Arrivée</th>
                        {lines.map((d) => <th key={d.key} className="th text-center">{d.label.split(' ').slice(-1)[0] === 'Placé' ? 'C.Placé' : d.label.split(' ')[0]}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {res.results.map((r) => (
                        <tr key={`${r.date}-${r.reunion}-${r.course}`} className="hover:bg-green-soft/40">
                          <td className="td whitespace-nowrap">
                            <div className="font-semibold">{frShort(r.date)} R{r.reunion}C{r.course}</div>
                            <div className="text-muted">{r.hippodrome}</div>
                          </td>
                          <td className="td">{r.picks.map((p) => p.num).join(' · ')}</td>
                          <td className="td">{r.top3.join(' · ')}</td>
                          {lines.map((d) => {
                            const l = r.lines[d.key]
                            return (
                              <td key={d.key} className="td text-center">
                                {!l?.played ? <span className="text-muted">—</span>
                                  : l.won ? <span className="text-green font-semibold" title={l.dividende ? `cote ${l.dividende}` : ''}>+{eur(l.gain)}</span>
                                  : <span className="text-rose-600">−{eur(l.mise)}</span>}
                              </td>
                            )
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>

              <p className="text-[11px] text-muted">
                ⚠️ Backtest indicatif sur l'échantillon d'analyses en cache. Gains réglés au dividende PMU réel
                (repli sur la cote du gagnant si le rapport manque). Le jeu comporte des risques.
              </p>
            </>
          )}
        </div>
      )}
    </Section>
  )
}

// Regroupe les résultats course par course (res.results) en un bilan PAR RÉUNION :
// une entrée { date, reunion, hippodrome, courses, mise, gain, net, roi }, la plus
// récente d'abord. Le misé/gagné cumule toutes les lignes de pari réellement jouées.
function groupByReunion(results) {
  const map = new Map()
  for (const r of results) {
    const key = `${r.date}#${r.reunion}`
    let e = map.get(key)
    if (!e) {
      e = { key, date: r.date, reunion: r.reunion, hippodrome: r.hippodrome, courses: 0, mise: 0, gain: 0 }
      map.set(key, e)
    }
    e.courses++
    for (const def of BET_LINES) {
      const l = r.lines[def.key]
      if (l?.played) { e.mise += l.mise; e.gain += l.gain }
    }
  }
  return [...map.values()]
    .map((e) => ({ ...e, net: e.gain - e.mise, roi: e.mise ? (e.gain - e.mise) / e.mise : null }))
    .sort((x, y) =>
      `${y.date}${String(y.reunion).padStart(2, '0')}`.localeCompare(`${x.date}${String(x.reunion).padStart(2, '0')}`)
    )
}

// === Panneau « Récapitulatif des tests de résultats » =======================
// Lance AUTOMATIQUEMENT le backtest strict sur TOUTES les réunions analysées en
// cache (dès l'ouverture), puis présente un bilan par réunion — une ligne par
// réunion (misé / gains / net / ROI) + total global. 100 % données réelles.
function RecapPanel() {
  const [running, setRunning] = useState(false)
  const [prog, setProg] = useState(null)
  const [res, setRes] = useState(null)
  const [err, setErr] = useState(null)

  useEffect(() => {
    let annule = false
    setRunning(true); setRes(null); setErr(null); setProg({ done: 0, total: 0 })
    runBacktest({ onProgress: (p) => { if (!annule) setProg(p) } })
      .then((r) => { if (!annule) setRes(r) })
      .catch((e) => { if (!annule) setErr(e.message) })
      .finally(() => { if (!annule) setRunning(false) })
    return () => { annule = true }
  }, [])

  const netCls = (n) => (n > 0 ? 'text-green' : n < 0 ? 'text-rose-600' : 'text-muted')
  const parReunion = res ? groupByReunion(res.results) : []

  return (
    <Section title="📊 Récapitulatif des tests de résultats — toutes les réunions analysées">
      <p className="mb-3 text-xs text-muted">
        Rejoue automatiquement la sélection de l'IA (top score, mise de <b>{STAKE} €</b> par pari) sur
        <b> toutes les réunions analysées</b> en cache, réglée sur les arrivées et rapports PMU <b>réels</b>.
        Une ligne par réunion ; seules les courses analysées <b>déjà arrivées</b> sont comptées.
      </p>

      {running && prog && (
        <div className="mb-3">
          <div className="mb-1 flex justify-between text-xs text-muted">
            <span>Test de toutes les réunions analysées…</span>
            <span>{prog.done}/{prog.total}</span>
          </div>
          <div className="h-2 overflow-hidden rounded bg-line/40">
            <div className="h-full bg-gold transition-all" style={{ width: `${(prog.done / Math.max(1, prog.total)) * 100}%` }} />
          </div>
        </div>
      )}

      {err && <ErrorBanner message={err} />}

      {res && (
        res.settled === 0 ? (
          <EmptyState icon="🕓" title="Aucune course exploitable" hint={`${res.total} analyse(s) en cache, mais aucune n'a encore d'arrivée définitive PMU.`} />
        ) : (
          <div className="space-y-4">
            {/* Bilan global */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <Stat label="Réunions testées" value={parReunion.length} />
              <Stat label="Courses jouées" value={res.settled} />
              <Stat label="Total misé" value={eur(res.mise)} />
              <Stat label="Bilan net" value={eur(res.net)} cls={netCls(res.net)} sub={res.roi != null ? `ROI ${pct(res.roi)}` : null} />
            </div>

            {/* Tableau récapitulatif : une ligne par réunion */}
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr>
                    <th className="th">Date</th>
                    <th className="th">Réunion</th>
                    <th className="th text-center">Courses</th>
                    <th className="th text-right">Misé</th>
                    <th className="th text-right">Gains</th>
                    <th className="th text-right">Net</th>
                    <th className="th text-right">ROI</th>
                  </tr>
                </thead>
                <tbody>
                  {parReunion.map((g) => (
                    <tr key={g.key} className="hover:bg-green-soft/40">
                      <td className="td whitespace-nowrap">{frShort(g.date)}</td>
                      <td className="td"><span className="font-semibold">R{g.reunion}</span> {g.hippodrome}</td>
                      <td className="td text-center">{g.courses}</td>
                      <td className="td text-right">{eur(g.mise)}</td>
                      <td className="td text-right">{eur(g.gain)}</td>
                      <td className={`td text-right font-semibold ${netCls(g.net)}`}>{eur(g.net)}</td>
                      <td className={`td text-right ${netCls(g.net)}`}>{g.roi != null ? pct(g.roi) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-line font-semibold">
                    <td className="td" colSpan={2}>Total</td>
                    <td className="td text-center">{res.settled}</td>
                    <td className="td text-right">{eur(res.mise)}</td>
                    <td className="td text-right">{eur(res.gain)}</td>
                    <td className={`td text-right ${netCls(res.net)}`}>{eur(res.net)}</td>
                    <td className={`td text-right ${netCls(res.net)}`}>{res.roi != null ? pct(res.roi) : '—'}</td>
                  </tr>
                </tfoot>
              </table>
            </div>

            <p className="text-[11px] text-muted">
              ⚠️ Récapitulatif indicatif sur l'échantillon d'analyses en cache. Gains réglés au dividende PMU réel
              (repli sur la cote du gagnant si le rapport manque). Le jeu comporte des risques.
            </p>
          </div>
        )
      )}
    </Section>
  )
}

// === Panneau « Bilan algo » =================================================
// Réussite top-1 / top-3 PAR ALGO, ROI des value bets et courbe de calibration,
// le tout calculé serveur sur les arrivées PMU réelles archivées. 100 % réel.
const ALGO_SHORT = { inedits: 'Inédits', handicap: 'Handicaps', conditions: 'Conditions', trot: 'Trot', obstacle: 'Obstacle' }

function BilanPanel() {
  const [bilan, setBilan] = useState(null)
  const [err, setErr] = useState(null)

  useEffect(() => {
    setBilan(null); setErr(null)
    getBilan().then(setBilan).catch((e) => setErr(e.message))
  }, [])

  const netCls = (n) => (n > 0 ? 'text-green' : n < 0 ? 'text-rose-600' : 'text-muted')

  return (
    <Section title="📈 Bilan algo — performance réelle par discipline">
      <p className="mb-3 text-xs text-muted">
        Confronte les <b>sélections produites avant la course</b> aux arrivées PMU <b>réelles</b> archivées :
        taux de réussite du 1er choix (top-1) et du placé top-3 <b>par algo</b>, rentabilité (ROI) des
        <b> value bets</b> (1 € sur le gagnant, réglé au rapport réel) et <b>calibration</b> du modèle.
        Lance d'abord le backfill des résultats en local (<code>node server/platia/results-cron.mjs</code>).
      </p>

      {err && <ErrorBanner message={err} />}
      {!bilan && !err && <Spinner label="Calcul du bilan…" />}

      {bilan && (bilan.settled === 0 ? (
        <EmptyState icon="🕓" title="Aucune course jugée" hint={`${bilan.analysees || 0} analyse(s) en cache, mais aucun résultat PMU archivé. Lance le backfill des résultats.`} />
      ) : (
        <div className="space-y-5">
          {/* Synthèse globale */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Stat label="Courses jugées" value={bilan.settled} />
            <Stat label="Réussite top-1" value={bilan.global.top1Rate != null ? pct(bilan.global.top1Rate) : '—'} sub={`${bilan.global.top1}/${bilan.global.courses}`} />
            <Stat label="Réussite top-3" value={bilan.global.top3Rate != null ? pct(bilan.global.top3Rate) : '—'} sub={`${bilan.global.top3}/${bilan.global.courses}`} />
            <Stat label="ROI value bets" value={bilan.value.global.roi != null ? pct(bilan.value.global.roi) : '—'}
              cls={netCls(bilan.value.global.net)} sub={`${bilan.value.global.n} pari(s) · net ${eur(bilan.value.global.net)}`} />
          </div>

          {/* Réussite par algo */}
          <div>
            <h4 className="mb-2 text-sm font-semibold text-green-deep">Réussite par algorithme</h4>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr>
                    <th className="th">Algo</th>
                    <th className="th text-center">Courses</th>
                    <th className="th text-center">Top-1 gagné</th>
                    <th className="th text-center">Réussite top-1</th>
                    <th className="th text-center">Réussite top-3</th>
                  </tr>
                </thead>
                <tbody>
                  {bilan.algos.map((a) => (
                    <tr key={a.algo} className="hover:bg-green-soft/40">
                      <td className="td font-semibold">{ALGO_SHORT[a.algo] || a.algo}</td>
                      <td className="td text-center">{a.courses}</td>
                      <td className="td text-center">{a.top1}</td>
                      <td className="td text-center font-semibold">{pct(a.top1Rate)}</td>
                      <td className="td text-center">{pct(a.top3Rate)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Ventilations : où l'algo brille / s'effondre (hippodrome · distance · terrain) */}
          <DimBreakdown title="Réussite par hippodrome" rows={bilan.parHippodrome} colLabel="Hippodrome" max={12} />
          <DimBreakdown title="Réussite par distance" rows={bilan.parDistance} colLabel="Distance" />
          <DimBreakdown title="Réussite par terrain" rows={bilan.parTerrain} colLabel="Terrain" />

          {/* ROI des value bets par algo */}
          {bilan.value.parAlgo.length > 0 && (
            <div>
              <h4 className="mb-2 text-sm font-semibold text-green-deep">ROI des value bets (1 € gagnant, rapport PMU réel)</h4>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr>
                      <th className="th">Algo</th>
                      <th className="th text-center">Paris</th>
                      <th className="th text-center">Gagnés</th>
                      <th className="th text-right">Net</th>
                      <th className="th text-right">ROI</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bilan.value.parAlgo.map((v) => (
                      <tr key={v.algo} className="hover:bg-green-soft/40">
                        <td className="td font-semibold">{ALGO_SHORT[v.algo] || v.algo}</td>
                        <td className="td text-center">{v.n}</td>
                        <td className="td text-center">{v.won}</td>
                        <td className={`td text-right font-semibold ${netCls(v.net)}`}>{eur(v.net)}</td>
                        <td className={`td text-right ${netCls(v.net)}`}>{v.roi != null ? pct(v.roi) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Pertinence du nicking : l'indice de croisement tient-il ses promesses ? */}
          <NickingBreakdown nicking={bilan.nicking} />

          {/* Black-type tracker : les chevaux signalés ⭐ souche d'élite tiennent-ils en piste ? */}
          <BlackTypeBreakdown blacktype={bilan.blacktype} />

          {/* Ce que l'algo a raté : les top-3 manqués + raison probable */}
          <ManquesBreakdown manques={bilan.manques} />

          {/* Courbe de calibration */}
          <CalibrationChart calibration={bilan.calibration} />

          <p className="text-[11px] text-muted">
            ⚠️ Bilan indicatif sur l'échantillon d'analyses dont l'arrivée PMU est connue. Le jeu comporte des risques.
          </p>
        </div>
      ))}
    </Section>
  )
}

// « Ce que l'algo a raté » : les courses jugées où le 1er choix a manqué le top-3,
// avec une raison probable DÉDUITE des seules données archivées (cote du choix,
// cote réelle du vainqueur, type d'algo). Diagnostic plutôt que score brut : on
// voit où et POURQUOI l'algo se trompe, pas seulement combien de fois.
const RAISON_LABEL = {
  'vainqueur-surprise': { txt: 'Vainqueur surprise (gros outsider)', cls: 'bg-purple-100 text-purple-700' },
  'faux-favori': { txt: '1er choix très attendu, pourtant battu', cls: 'bg-rose-100 text-rose-700' },
  inedits: { txt: 'Inédits (peu de repères)', cls: 'bg-amber-100 text-amber-800' },
  'choix-peu-soutenu': { txt: '1er choix peu soutenu au marché', cls: 'bg-sky-100 text-sky-700' },
  'course-ouverte': { txt: 'Course ouverte / indécise', cls: 'bg-line/50 text-muted' },
}

function ManquesBreakdown({ manques }) {
  if (!manques) return null
  const { n, juges, liste, parRaison } = manques
  return (
    <div>
      <h4 className="mb-2 text-sm font-semibold text-green-deep">🔍 Ce que l'algo a raté</h4>
      <p className="mb-3 text-xs text-muted">
        Les courses jugées où le <b>1er choix de l'algo a manqué le top-3</b> ({n} sur {juges} jugées), avec une
        <b> raison probable</b> déduite des données réelles. Diagnostic, pas reproche : le repérage des schémas d'échec
        guide les réglages.
      </p>

      {n === 0 ? (
        <p className="text-xs text-muted">Aucun raté sur l'échantillon jugé — ou pas encore assez de courses archivées.</p>
      ) : (
        <>
          {parRaison.length > 0 && (
            <div className="mb-3 flex flex-wrap gap-1.5">
              {parRaison.map((r) => (
                <span key={r.raison} className={`chip text-[11px] ${RAISON_LABEL[r.raison]?.cls || 'bg-line/50 text-muted'}`}>
                  {RAISON_LABEL[r.raison]?.txt || r.raison} · {r.n}
                </span>
              ))}
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className="th">Date</th>
                  <th className="th">Course</th>
                  <th className="th">1er choix battu</th>
                  <th className="th">Vainqueur</th>
                  <th className="th">Raison probable</th>
                </tr>
              </thead>
              <tbody>
                {liste.map((m, i) => (
                  <tr key={`${m.date}-${m.reunion}-${m.course}-${i}`} className="hover:bg-green-soft/40">
                    <td className="td whitespace-nowrap text-muted">{frShort(m.date)}</td>
                    <td className="td text-xs text-muted">{m.hippodrome || '?'} · R{m.reunion}C{m.course}</td>
                    <td className="td">
                      <span className="font-semibold">{m.pick.nom}</span>
                      {m.pick.cote != null && <span className="ml-1 text-xs text-muted">@ {m.pick.cote}</span>}
                    </td>
                    <td className="td">
                      <span className="text-ink">{m.winner.nom || `N°${m.winner.numPmu}`}</span>
                      {m.winner.cote != null && <span className="ml-1 text-xs text-muted">@ {m.winner.cote}</span>}
                    </td>
                    <td className="td">
                      <span className={`chip text-[11px] ${RAISON_LABEL[m.raison]?.cls || 'bg-line/50 text-muted'}`}>
                        {RAISON_LABEL[m.raison]?.txt || m.raison}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  )
}

// Courbe de calibration : pour chaque bande de probabilité annoncée par le modèle,
// compare la proba moyenne prédite au taux de victoire réellement observé. Un
// modèle bien calibré aligne les deux (barres de hauteur proche).
function CalibrationChart({ calibration }) {
  const bins = (calibration || []).filter((b) => b.n > 0)
  if (!bins.length) return null
  return (
    <div>
      <h4 className="mb-2 text-sm font-semibold text-green-deep">Calibration du modèle</h4>
      <p className="mb-3 text-xs text-muted">
        Pour chaque bande de probabilité de victoire annoncée par le modèle : <span className="text-green-deep font-semibold">prédit</span> vs
        <span className="text-gold-deep font-semibold"> réel</span>. Bien calibré = barres de hauteur voisine.
      </p>
      <div className="flex items-end gap-2 overflow-x-auto rounded-xl border border-line bg-page p-3" style={{ height: 160 }}>
        {bins.map((b) => (
          <div key={b.bande} className="flex min-w-[42px] flex-1 flex-col items-center justify-end gap-1" style={{ height: '100%' }}>
            <div className="flex h-full w-full items-end justify-center gap-0.5">
              <div className="w-2.5 rounded-t bg-green" style={{ height: `${Math.round((b.predit || 0) * 100)}%` }} title={`prédit ${pct(b.predit)}`} />
              <div className="w-2.5 rounded-t bg-gold" style={{ height: `${Math.round((b.reel || 0) * 100)}%` }} title={`réel ${pct(b.reel)} (n=${b.n})`} />
            </div>
            <div className="text-[9px] text-muted">{b.bande}</div>
            <div className="text-[9px] text-muted/70">n={b.n}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

// === Panneau « Étalons du moment » ==========================================
// Classement des géniteurs (pères) les plus RENTABLES sur les analyses archivées :
// volume de produits, % victoire / top-3 et ROI d'1 € gagnant réglé au rapport PMU
// réel. Ouvrable seul, ou ciblé sur un étalon depuis une fiche partant (`focus`).
const normEtalon = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim()

function EtalonsPanel({ focus }) {
  const [min, setMin] = useState(4)
  const [data, setData] = useState(null)
  const [err, setErr] = useState(null)
  const focusRef = useRef(null)

  useEffect(() => {
    setData(null); setErr(null)
    getEtalons(min).then(setData).catch((e) => setErr(e.message))
  }, [min])

  // Défile vers l'étalon ciblé une fois le classement chargé.
  useEffect(() => {
    if (data && focus && focusRef.current) focusRef.current.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [data, focus])

  const netCls = (n) => (n > 0 ? 'text-green' : n < 0 ? 'text-rose-600' : 'text-muted')
  const focusAbsent = focus && data && !data.sires.some((s) => normEtalon(s.nom) === normEtalon(focus))

  return (
    <Section title="🐎 Étalons du moment — géniteurs les plus rentables">
      <p className="mb-3 text-xs text-muted">
        Agrège tous les partants des <b>analyses archivées</b> par père et les confronte aux arrivées PMU <b>réelles</b> :
        volume de produits, taux de victoire / top-3 et <b>ROI</b> d'une mise d'1 € sur le gagnant à chaque produit
        (réglée au rapport PMU réel). Les lignées les plus rentables d'abord.
      </p>

      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        <label className="text-muted">Produits minimum par étalon :</label>
        <select value={min} onChange={(e) => setMin(Number(e.target.value))}
          className="rounded-lg border border-line bg-surface px-2 py-1.5 text-sm">
          {[1, 2, 3, 4, 6, 8, 10].map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </div>

      {err && <ErrorBanner message={err} />}
      {!data && !err && <Spinner label="Calcul du classement…" />}

      {data && (data.n === 0 ? (
        <EmptyState icon="🐎" title="Aucun étalon classé" hint={`Pas assez de produits par étalon (seuil ${min}) sur les analyses archivées. Baisse le seuil ou analyse plus de courses.`} />
      ) : (
        <div className="space-y-3">
          {focusAbsent && (
            <div className="rounded-xl border border-gold/40 bg-gold-soft/40 p-2.5 text-sm text-ink">
              <b>{focus}</b> n'apparaît pas avec moins de <b>{min}</b> produit(s) analysé(s) — abaisse le seuil pour le voir.
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className="th">#</th>
                  <th className="th">Étalon</th>
                  <th className="th text-center">Produits</th>
                  <th className="th text-center">Victoires</th>
                  <th className="th text-center">% V</th>
                  <th className="th text-center">% Top-3</th>
                  <th className="th text-right">Net (1 €/produit)</th>
                  <th className="th text-right">ROI</th>
                </tr>
              </thead>
              <tbody>
                {data.sires.map((s, i) => {
                  const cible = normEtalon(s.nom) === normEtalon(focus)
                  return (
                    <tr key={s.nom} ref={cible ? focusRef : null}
                      className={`hover:bg-green-soft/40 ${cible ? 'bg-gold-soft/60 ring-2 ring-gold' : ''}`}>
                      <td className="td text-muted">{i + 1}</td>
                      <td className="td font-semibold">{s.nom}</td>
                      <td className="td text-center">{s.partants}</td>
                      <td className="td text-center">{s.gagnants}</td>
                      <td className="td text-center">{pct(s.winRate)}</td>
                      <td className="td text-center">{pct(s.top3Rate)}</td>
                      <td className={`td text-right font-semibold ${netCls(s.net)}`}>{eur(s.net)}</td>
                      <td className={`td text-right ${netCls(s.net)}`}>{s.roi != null ? pct(s.roi) : '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] text-muted">
            ⚠️ Classement indicatif sur l'échantillon d'analyses dont l'arrivée PMU est connue ({data.partantsTotal} partants).
            Un fort ROI sur peu de produits est fragile : croise-le avec le volume. Le jeu comporte des risques.
          </p>
        </div>
      ))}
    </Section>
  )
}

// Ventilation de la réussite top-1 / top-3 sur un axe (hippodrome, distance,
// terrain) : même lecture que le tableau par algo, autres clés. On masque les
// lignes à une seule course (bruit) et on limite l'affichage aux plus fournies.
function DimBreakdown({ title, rows, colLabel, min = 2, max = Infinity }) {
  const shown = (rows || []).filter((r) => r.courses >= min).slice(0, max)
  if (!shown.length) return null
  const masquees = (rows || []).length - shown.length
  // Surligne en vert/rouge les écarts nets de réussite top-1 par rapport au hasard.
  const rateCls = (r) => (r == null ? 'text-muted' : r >= 0.34 ? 'text-green font-semibold' : r <= 0.12 ? 'text-rose-600' : 'text-ink')
  return (
    <div>
      <h4 className="mb-2 text-sm font-semibold text-green-deep">{title}</h4>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr>
              <th className="th">{colLabel}</th>
              <th className="th text-center">Courses</th>
              <th className="th text-center">Top-1</th>
              <th className="th text-center">Réussite top-1</th>
              <th className="th text-center">Réussite top-3</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.cle} className="hover:bg-green-soft/40">
                <td className="td font-semibold">{r.cle}</td>
                <td className="td text-center">{r.courses}</td>
                <td className="td text-center">{r.top1}</td>
                <td className={`td text-center ${rateCls(r.top1Rate)}`}>{pct(r.top1Rate)}</td>
                <td className="td text-center">{pct(r.top3Rate)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {masquees > 0 && (
        <p className="mt-1 text-[11px] text-muted">
          + {masquees} ligne(s) masquée(s){Number.isFinite(max) ? ` (faible volume ou au-delà des ${max} premières)` : ' (faible volume)'}.
        </p>
      )}
    </div>
  )
}

// Black-type tracker : suit les chevaux signalés ⭐ (souche maternelle d'élite) et
// confronte leur palmarès RÉEL sur les analyses archivées. « Black-type confirmé »
// = a gagné/placé une course à conditions (où il se gagne). Valide après coup le
// signal génétique : une souche d'élite produit-elle vraiment des chevaux de course ?
function BlackTypeBreakdown({ blacktype }) {
  if (!blacktype) return null
  const { n, juges, top3, top3Rate, confirmes, chevaux } = blacktype
  if (!n) {
    return (
      <div>
        <h4 className="mb-2 text-sm font-semibold text-green-deep">⭐ Black-type tracker (souche maternelle d'élite)</h4>
        <p className="text-xs text-muted">
          Aucun cheval signalé ⭐ souche black-type parmi les analyses archivées. Cette validation s'alimentera
          à mesure que des courses d'inédits au pedigree maternel d'élite seront analysées et leurs arrivées archivées.
        </p>
      </div>
    )
  }
  const rangCls = (h) =>
    h.blackTypeGagne ? 'bg-gold text-ink' : h.meilleurRang != null && h.meilleurRang <= 3 ? 'bg-green-soft text-green' : 'bg-line/40 text-muted'
  return (
    <div>
      <h4 className="mb-2 text-sm font-semibold text-green-deep">⭐ Black-type tracker (souche maternelle d'élite)</h4>
      <p className="mb-3 text-xs text-muted">
        Suit les chevaux signalés <b>⭐ souche black-type</b> (lignée maternelle d'élite) et confronte leur
        palmarès <b>réel</b>. « Confirmé » = le cheval a gagné ou placé une <b>course à conditions</b>, là où se
        gagne le black-type. Valide après coup le signal génétique.
      </p>

      <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat label="Chevaux suivis" value={n} sub={`${juges} sortie(s) jugée(s)`} />
        <Stat label="Black-type confirmés" value={confirmes} cls={confirmes ? 'text-green' : 'text-muted'} sub="gagné/placé en conditions" />
        <Stat label="Réussite top-3" value={top3Rate != null ? pct(top3Rate) : '—'} sub={`${top3} placé(s) au total`} />
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr>
              <th className="th">Cheval</th>
              <th className="th">Souche (mère)</th>
              <th className="th text-center">Note</th>
              <th className="th text-center">Sorties jugées</th>
              <th className="th text-center">Meilleur rang</th>
              <th className="th text-center">Black-type</th>
            </tr>
          </thead>
          <tbody>
            {chevaux.map((h) => (
              <tr key={h.nom} className="hover:bg-green-soft/40">
                <td className="td font-semibold">{h.nom}</td>
                <td className="td text-xs text-muted">{h.mere || '?'}</td>
                <td className="td text-center">{h.note != null ? `${h.note}/5` : '—'}</td>
                <td className="td text-center">{h.juges}{h.juges ? ` (${h.gagnants}V / ${h.top3}top-3)` : ''}</td>
                <td className="td text-center">{h.meilleurRang != null ? `${h.meilleurRang}e` : '—'}</td>
                <td className="td text-center">
                  <span className={`inline-block rounded px-1.5 py-0.5 text-xs font-bold ${rangCls(h)}`}>
                    {h.blackTypeGagne ? '✓ confirmé' : '—'}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// Pertinence du nicking : confronte la note de croisement (père × père de mère)
// au résultat réel. Répond à « le signal est-il réel ou cosmétique ? » via la
// corrélation note ↔ victoire + l'écart de réussite nick fort (≥4) vs faible (≤2).
// On ne tranche le verdict qu'au-delà d'un échantillon minimal (sinon « trop tôt »).
const NICK_MIN = 20

function NickingBreakdown({ nicking }) {
  if (!nicking) return null
  const { n, bins, correlation, fort, faible } = nicking
  // Encore aucun croisement évalué parmi les courses jugées : on garde la section
  // visible (le bilan du nicking est attendu) en expliquant pourquoi elle est vide.
  if (!n) {
    return (
      <div>
        <h4 className="mb-2 text-sm font-semibold text-green-deep">🧬 Pertinence du nicking (croisement père × père de mère)</h4>
        <p className="text-xs text-muted">
          Aucun croisement encore évalué parmi les courses jugées. Cette validation s'alimentera à mesure que des
          courses d'inédits au croisement noté seront analysées et leurs arrivées archivées.
        </p>
      </div>
    )
  }
  const verdict =
    n < NICK_MIN || correlation == null
      ? { txt: `Échantillon encore trop maigre (${n} partants notés) pour conclure.`, cls: 'text-muted' }
      : correlation >= 0.15
        ? { txt: 'Signal réel : un croisement bien noté va de pair avec la performance.', cls: 'text-green' }
        : correlation <= -0.05
          ? { txt: 'Signal à revoir : la note de croisement va à rebours du résultat.', cls: 'text-rose-600' }
          : { txt: 'Signal pour l’instant cosmétique : peu ou pas de lien avec le résultat.', cls: 'text-amber-700' }
  const ecart = fort.winRate != null && faible.winRate != null ? fort.winRate - faible.winRate : null
  return (
    <div>
      <h4 className="mb-2 text-sm font-semibold text-green-deep">🧬 Pertinence du nicking (croisement père × père de mère)</h4>
      <p className="mb-3 text-xs text-muted">
        Confronte la <b>note du croisement</b> attribuée avant la course au <b>résultat réel</b> de chaque partant
        d'inédits dont le nick a été évalué. Corrélation positive = le signal porte ; proche de 0 = cosmétique.
      </p>

      <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat label="Corrélation note ↔ victoire" value={correlation != null ? correlation.toFixed(2) : '—'}
          cls={verdict.cls} sub={`${n} partant(s) noté(s)`} />
        <Stat label="Réussite nick fort (≥4)" value={fort.winRate != null ? pct(fort.winRate) : '—'} sub={`${fort.gagnants}/${fort.n} gagnant(s)`} />
        <Stat label="Réussite nick faible (≤2)" value={faible.winRate != null ? pct(faible.winRate) : '—'} sub={`${faible.gagnants}/${faible.n} gagnant(s)`} />
      </div>
      <p className={`mb-3 text-sm font-semibold ${verdict.cls}`}>
        {verdict.txt}
        {ecart != null && n >= NICK_MIN && <span className="ml-1 font-normal text-muted">(écart fort − faible : {pct(ecart)})</span>}
      </p>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr>
              <th className="th">Note de nick</th>
              <th className="th text-center">Partants</th>
              <th className="th text-center">Gagnants</th>
              <th className="th text-center">% victoire</th>
              <th className="th text-center">% top-3</th>
              <th className="th text-center">Rang moyen</th>
            </tr>
          </thead>
          <tbody>
            {bins.map((b) => (
              <tr key={b.note} className="hover:bg-green-soft/40">
                <td className="td font-semibold">{b.note}/5</td>
                <td className="td text-center">{b.n}</td>
                <td className="td text-center">{b.gagnants}</td>
                <td className="td text-center">{pct(b.winRate)}</td>
                <td className="td text-center">{pct(b.top3Rate)}</td>
                <td className="td text-center">{b.rangMoyen ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// Fiche d'un croisement (« nicking ») en modale : la note Claude mise en cache +
// la liste des PRODUITS RÉELS de ce couple père × père de mère déjà passés dans
// les analyses, avec leur rang d'arrivée. Boucle le signal génétique au résultat.
const TERRAIN_LABEL = { bon: 'Bon', souple: 'Souple', lourd: 'Lourd', psf: 'PSF' }

function NickFicheModal({ pere, pereMere, onClose }) {
  const [fiche, setFiche] = useState(null)
  const [err, setErr] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    setLoading(true); setErr(null); setFiche(null)
    getNickFiche(pere, pereMere)
      .then(setFiche)
      .catch((e) => setErr(e.message === 'HTTP 404' ? null : e.message))
      .finally(() => setLoading(false))
  }, [pere, pereMere])

  const rangCls = (p) =>
    !p.juge ? 'bg-line/40 text-muted' : p.won ? 'bg-gold text-ink' : p.top3 ? 'bg-green-soft text-green' : 'bg-rose-100 text-rose-700'

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-ink/40 p-4" onClick={onClose}>
      <div className="mt-10 w-full max-w-2xl rounded-2xl border border-line bg-surface p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-start justify-between gap-3">
          <h3 className="text-base font-bold text-green-deep">
            🧬 Croisement <span className="text-ink">{pere}</span> × <span className="text-ink">{pereMere}</span>
            <div className="text-xs font-normal text-muted">père × père de mère</div>
          </h3>
          <button onClick={onClose} className="rounded-lg px-2 py-1 text-muted hover:bg-line/40">✕</button>
        </div>

        {loading && <Spinner label="Chargement de la fiche…" />}
        {err && <ErrorBanner message={err} />}
        {!loading && !err && !fiche && (
          <EmptyState icon="🧬" title="Croisement encore vierge"
            hint="Ce couple n'a pas encore été noté et aucun de ses produits n'est passé dans une analyse archivée. La fiche s'alimentera dès qu'une course d'inédits le fera apparaître." />
        )}

        {fiche && (
          <div className="space-y-4">
            {/* Note Claude mise en cache (ou absence assumée) */}
            {fiche.rating ? (
              <div className="rounded-xl border border-line bg-page p-3">
                <div className="mb-1 flex flex-wrap items-center gap-2">
                  <span className={`inline-block rounded-lg px-2 py-0.5 text-sm font-bold ${scoreCls((fiche.rating.note ?? 0) * 20)}`}>
                    Note {fiche.rating.note ?? '—'}/5
                  </span>
                  {fiche.rating.confiance != null && <span className="text-xs text-muted">confiance {fiche.rating.confiance}/5</span>}
                  {fiche.rating.distance && <span className="chip bg-green-soft text-green text-[11px]">{fiche.rating.distance}</span>}
                </div>
                {fiche.rating.resume && <p className="text-sm leading-relaxed">{fiche.rating.resume}</p>}
                {fiche.rating.terrain && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {Object.entries(TERRAIN_LABEL).map(([k, lbl]) =>
                      fiche.rating.terrain[k] != null ? (
                        <span key={k} className="rounded bg-surface px-1.5 py-0.5 text-[11px] text-muted">
                          {lbl} <b className="text-ink">{fiche.rating.terrain[k]}/5</b>
                        </span>
                      ) : null
                    )}
                  </div>
                )}
                {fiche.rating.evalueLe && <div className="mt-1 text-[10px] text-muted/70">évalué le {fiche.rating.evalueLe}</div>}
              </div>
            ) : (
              <p className="rounded-xl bg-amber-50 p-2.5 text-xs text-amber-800">
                Croisement pas encore noté par l'IA — seuls ses produits déjà courus sont listés ci-dessous.
              </p>
            )}

            {/* Produits réels + bilan piste */}
            {fiche.juges > 0 && (
              <div className="grid grid-cols-3 gap-2">
                <Stat label="Produits jugés" value={fiche.juges} />
                <Stat label="% victoire" value={fiche.winRate != null ? pct(fiche.winRate) : '—'} sub={`${fiche.gagnants} gagnant(s)`} />
                <Stat label="% top-3" value={fiche.top3Rate != null ? pct(fiche.top3Rate) : '—'} sub={`${fiche.top3} placé(s)`} />
              </div>
            )}

            {fiche.n === 0 ? (
              <p className="text-xs text-muted">Aucun produit de ce croisement n'est encore passé dans une analyse archivée.</p>
            ) : (
              <div>
                <h4 className="mb-2 text-sm font-semibold text-green-deep">Produits passés en analyse ({fiche.n})</h4>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr>
                        <th className="th">Date</th>
                        <th className="th">Produit</th>
                        <th className="th">Course</th>
                        <th className="th text-center">Cote</th>
                        <th className="th text-center">Arrivée</th>
                      </tr>
                    </thead>
                    <tbody>
                      {fiche.produits.map((p, i) => (
                        <tr key={`${p.date}-${p.reunion}-${p.course}-${p.numPmu}-${i}`} className="hover:bg-green-soft/40">
                          <td className="td whitespace-nowrap text-muted">{frShort(p.date)}</td>
                          <td className="td font-semibold">{p.nom}</td>
                          <td className="td text-xs text-muted">{p.hippodrome || '?'}{p.libelle ? ` · ${p.libelle}` : ''}</td>
                          <td className="td text-center">{p.cote != null ? p.cote : '—'}</td>
                          <td className="td text-center">
                            <span className={`inline-block min-w-[2.2rem] rounded px-1.5 py-0.5 text-xs font-bold ${rangCls(p)}`}>
                              {p.juge ? `${p.rang}e` : 'à venir'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

// Fiche d'une poulinière (mère) en modale, pendant MATERNEL de la fiche croisement :
// la note Claude mise en cache (aptitude terrain/distance transmise, précocité,
// black-type de la souche) + la liste de ses produits réels déjà courus avec leur
// rang. Boucle le signal de souche maternelle au résultat réel en piste.
function DamFicheModal({ nom, onClose }) {
  const [fiche, setFiche] = useState(null)
  const [err, setErr] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    setLoading(true); setErr(null); setFiche(null)
    getDamFiche(nom)
      .then(setFiche)
      .catch((e) => setErr(e.message === 'HTTP 404' ? null : e.message))
      .finally(() => setLoading(false))
  }, [nom])

  const rangCls = (p) =>
    !p.juge ? 'bg-line/40 text-muted' : p.won ? 'bg-gold text-ink' : p.top3 ? 'bg-green-soft text-green' : 'bg-rose-100 text-rose-700'

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-ink/40 p-4" onClick={onClose}>
      <div className="mt-10 w-full max-w-2xl rounded-2xl border border-line bg-surface p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-start justify-between gap-3">
          <h3 className="text-base font-bold text-green-deep">
            🐎 Poulinière <span className="text-ink">{fiche?.nom || nom}</span>
            <div className="text-xs font-normal text-muted">souche maternelle</div>
          </h3>
          <button onClick={onClose} className="rounded-lg px-2 py-1 text-muted hover:bg-line/40">✕</button>
        </div>

        {loading && <Spinner label="Chargement de la fiche…" />}
        {err && <ErrorBanner message={err} />}
        {!loading && !err && !fiche && (
          <EmptyState icon="🐎" title="Poulinière encore inconnue"
            hint="Cette mère n'a pas encore été notée et aucun de ses produits n'est passé dans une analyse archivée. La fiche s'alimentera dès qu'une course d'inédits la fera apparaître." />
        )}

        {fiche && (
          <div className="space-y-4">
            {/* Note Claude mise en cache (ou absence assumée) */}
            {fiche.rating ? (
              <div className="rounded-xl border border-line bg-page p-3">
                <div className="mb-1 flex flex-wrap items-center gap-2">
                  {fiche.rating.blackType != null && (
                    <span className={`inline-block rounded-lg px-2 py-0.5 text-sm font-bold ${scoreCls((fiche.rating.blackType ?? 0) * 20)}`}>
                      ⭐ Black-type {fiche.rating.blackType}/5
                    </span>
                  )}
                  {fiche.rating.precocite != null && <span className="chip bg-green-soft text-green text-[11px]">précocité {fiche.rating.precocite}/5</span>}
                  {fiche.rating.distance && <span className="chip bg-green-soft text-green text-[11px]">{fiche.rating.distance}</span>}
                  {fiche.rating.confiance != null && <span className="text-xs text-muted">confiance {fiche.rating.confiance}/5</span>}
                </div>
                {fiche.rating.resume && <p className="text-sm leading-relaxed">{fiche.rating.resume}</p>}
                {fiche.rating.terrain && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {Object.entries(TERRAIN_LABEL).map(([k, lbl]) =>
                      fiche.rating.terrain[k] != null ? (
                        <span key={k} className="rounded bg-surface px-1.5 py-0.5 text-[11px] text-muted">
                          {lbl} <b className="text-ink">{fiche.rating.terrain[k]}/5</b>
                        </span>
                      ) : null
                    )}
                  </div>
                )}
                {fiche.rating.evalueLe && <div className="mt-1 text-[10px] text-muted/70">évalué le {fiche.rating.evalueLe}</div>}
              </div>
            ) : (
              <p className="rounded-xl bg-amber-50 p-2.5 text-xs text-amber-800">
                Poulinière pas encore notée par l'IA — seuls ses produits déjà courus sont listés ci-dessous.
              </p>
            )}

            {/* Produits réels + bilan piste */}
            {fiche.juges > 0 && (
              <div className="grid grid-cols-3 gap-2">
                <Stat label="Produits jugés" value={fiche.juges} />
                <Stat label="% victoire" value={fiche.winRate != null ? pct(fiche.winRate) : '—'} sub={`${fiche.gagnants} gagnant(s)`} />
                <Stat label="% top-3" value={fiche.top3Rate != null ? pct(fiche.top3Rate) : '—'} sub={`${fiche.top3} placé(s)`} />
              </div>
            )}

            {fiche.n === 0 ? (
              <p className="text-xs text-muted">Aucun produit de cette poulinière n'est encore passé dans une analyse archivée.</p>
            ) : (
              <div>
                <h4 className="mb-2 text-sm font-semibold text-green-deep">Produits passés en analyse ({fiche.n})</h4>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr>
                        <th className="th">Date</th>
                        <th className="th">Produit</th>
                        <th className="th">Course</th>
                        <th className="th text-center">Cote</th>
                        <th className="th text-center">Arrivée</th>
                      </tr>
                    </thead>
                    <tbody>
                      {fiche.produits.map((p, i) => (
                        <tr key={`${p.date}-${p.reunion}-${p.course}-${p.numPmu}-${i}`} className="hover:bg-green-soft/40">
                          <td className="td whitespace-nowrap text-muted">{frShort(p.date)}</td>
                          <td className="td font-semibold">{p.nom}{p.pere ? <span className="ml-1 text-[11px] font-normal text-muted">par {p.pere}</span> : null}</td>
                          <td className="td text-xs text-muted">{p.hippodrome || '?'}{p.libelle ? ` · ${p.libelle}` : ''}</td>
                          <td className="td text-center">{p.cote != null ? p.cote : '—'}</td>
                          <td className="td text-center">
                            <span className={`inline-block min-w-[2.2rem] rounded px-1.5 py-0.5 text-xs font-bold ${rangCls(p)}`}>
                              {p.juge ? `${p.rang}e` : 'à venir'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Fratrie utérine : a priori direct sur les frères et sœurs de même mère */}
            <FratrieTable produits={fiche.produits} />
          </div>
        )}
      </div>
    </div>
  )
}

// Tableau comparatif de la FRATRIE UTÉRINE (frères et sœurs de même mère) : pour
// chaque produit de la poulinière, on va chercher sa carrière réelle dans l'index
// PMU (deepHistory) et on la condense (careerSummary) en meilleure perf, distance
// et terrain de prédilection — un a priori immédiat pour situer un jeune cheval
// dans sa famille. Les produits « à venir » (jamais courus) sont listés à part.
function FratrieTable({ produits }) {
  const { openHorse } = useApp()
  const [rows, setRows] = useState(null)

  // Noms uniques des produits (une mère peut avoir plusieurs produits, chacun
  // apparu plusieurs fois en analyse) ; on garde le père connu du 1er passage.
  const siblings = useMemo(() => {
    const m = new Map()
    for (const p of produits || []) {
      const k = (p.nom || '').toUpperCase().trim()
      if (!k || m.has(k)) continue
      m.set(k, { nom: p.nom, pere: p.pere || null })
    }
    return [...m.values()]
  }, [produits])

  useEffect(() => {
    if (!historyConfigured() || siblings.length < 2) { setRows(null); return }
    let dead = false
    setRows(null)
    // Concurrence limitée : quelques produits par mère, une requête index chacun.
    ;(async () => {
      const out = []
      const queue = [...siblings]
      const worker = async () => {
        while (queue.length) {
          const s = queue.shift()
          try {
            const res = await deepHistory('cheval', s.nom, { galop: true })
            out.push({ ...s, career: res.available ? careerSummary(res.perfs) : null })
          } catch { out.push({ ...s, career: null }) }
        }
      }
      await Promise.all([worker(), worker(), worker()])
      if (!dead) {
        // Les meilleurs d'abord (meilleur rang obtenu), les inédits/jamais courus à la fin.
        out.sort((a, b) => (a.career?.best?.rang ?? 99) - (b.career?.best?.rang ?? 99) || (b.career?.podiums ?? 0) - (a.career?.podiums ?? 0))
        setRows(out)
      }
    })()
    return () => { dead = true }
  }, [siblings])

  if (!historyConfigured() || siblings.length < 2) return null

  const rangCls = (r) => (r == null ? 'text-muted' : r === 1 ? 'text-gold font-bold' : r <= 3 ? 'text-green font-semibold' : 'text-ink')
  return (
    <div>
      <h4 className="mb-1 text-sm font-semibold text-green-deep">🧬 Fratrie utérine ({siblings.length})</h4>
      <p className="mb-2 text-[11px] text-muted">
        Frères et sœurs de même mère, carrière réelle reconstruite depuis l'index PMU — meilleure perf, distance et
        terrain de prédilection (là où chacun place le plus). Un a priori direct pour situer un jeune cheval.
      </p>
      {!rows && <Spinner label="Reconstitution des carrières…" />}
      {rows && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="th">Produit</th>
                <th className="th text-center">Courses</th>
                <th className="th text-center">Meilleure perf</th>
                <th className="th">Distance préf.</th>
                <th className="th">Terrain préf.</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const c = r.career
                const courues = c && c.courses > 0
                return (
                  <tr key={`${r.nom}-${i}`} className="hover:bg-green-soft/40">
                    <td className="td">
                      <button className="font-semibold text-green hover:underline" onClick={() => openHorse?.(r.nom)}>{r.nom}</button>
                      {r.pere && <span className="ml-1 text-[11px] font-normal text-muted">par {r.pere}</span>}
                    </td>
                    <td className="td text-center text-muted">
                      {courues ? <>{c.courses}<span className="text-[11px]"> · {c.wins}v / {c.podiums}p</span></> : '—'}
                    </td>
                    <td className="td text-center">
                      {courues && c.best
                        ? <span className={rangCls(c.best.rang)}>{c.best.rang === 1 ? '1er' : `${c.best.rang}e`}{c.best.distance ? <span className="text-[11px] text-muted"> · {c.best.distance}m</span> : null}</span>
                        : <span className="chip bg-page text-muted text-[11px]">inédit</span>}
                    </td>
                    <td className="td text-xs">{c?.distance ? `${c.distance.key}` : <span className="text-muted">—</span>}</td>
                    <td className="td text-xs">{c?.terrain ? c.terrain.key : <span className="text-muted">—</span>}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function Stat({ label, value, sub, cls = 'text-ink' }) {
  return (
    <div className="rounded-xl border border-line bg-surface p-3">
      <div className="text-xs text-muted">{label}</div>
      <div className={`text-lg font-bold ${cls}`}>{value}</div>
      {sub && <div className={`text-xs ${cls}`}>{sub}</div>}
    </div>
  )
}

const frShort = (iso) => { const [, m, d] = iso.split('-'); return `${d}/${m}` }

// Libellé court du schéma de consanguinité le plus marquant (« Sadler's Wells 4×3 »),
// ou null si aucun ancêtre dupliqué notable. Miroir front de inbreedingBadge().
function inbreedingLabel(rating) {
  const c = rating?.consanguinites?.[0]
  if (!c?.ancetre) return null
  return c.motif ? `${c.ancetre} ${c.motif}` : c.ancetre
}
