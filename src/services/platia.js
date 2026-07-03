// Couche service « Plat IA » : parle au routeur /api/platia (3 algos plat
// déterministes + synthèse Claude locale) et règle le backtest « test des
// résultats » sur les arrivées et rapports PMU RÉELS — jamais de mock.
import { getOrdreArrivee, getRapports, parseArrivee } from './pmu.js'
import { betWon, findRapport, betDef } from './journal.js'
import { toPmuDate } from '../utils/dates.js'

async function call(path, options) {
  const res = await fetch(path, options)
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`)
  return data
}

export const getProgramme = (date) => call(`/api/platia/programme/${date}`)
export const getReunion = (date, r) => call(`/api/platia/reunion/${date}/${r}`)
export const getAnalyse = (date, r, c) => call(`/api/platia/analyse/${date}/${r}/${c}`)
export const getSante = () => call('/api/platia/sante')
export const listAnalyses = () => call('/api/platia/analyses').then((d) => d.analyses || [])
export const getDigest = (date) => call(`/api/platia/digest/${date}`)
// Tableau de bord « Bilan » : réussite par algo, ROI value bets, calibration —
// calculé serveur sur les arrivées PMU archivées (aucun règlement côté client).
export const getBilan = () => call('/api/platia/bilan')
// Classement « étalon du moment » : géniteurs les plus rentables sur les analyses
// archivées (ROI 1 € gagnant au rapport PMU réel). `min` = produits min. par étalon.
export const getEtalons = (min) => call(`/api/platia/etalons${min ? `?min=${min}` : ''}`)

// Radar « Débuts à fort potentiel » d'une date (ISO) : les inédits classés par
// potentiel génétique (lignée + nicking + souche + étalon du moment).
export const getDebuts = (date) => call(`/api/platia/debuts/${date}`)

// Fiche d'un croisement (« nicking ») : note Claude en cache + produits réels de
// ce couple père × père de mère déjà passés dans les analyses, avec leur perf.
export const getNickFiche = (sire, damsire) =>
  call(`/api/platia/nick?sire=${encodeURIComponent(sire)}&damsire=${encodeURIComponent(damsire)}`)

// Fiche d'une poulinière (mère) : note Claude en cache (aptitude transmise +
// black-type de la souche) + produits réels de cette mère déjà passés en analyse.
export const getDamFiche = (nom) =>
  call(`/api/platia/dam?nom=${encodeURIComponent(nom)}`)

// « Nicking inversé » : notes de croisement (père × père de mère) DÉJÀ évaluées
// pour une liste de couples { sire, damsire } — sert à repérer en amont, dans les
// engagements, les chevaux au croisement favorable. Lecture cache-only (pas de Claude).
export const lookupNicks = (pairs) =>
  call('/api/platia/nicks/lookup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pairs }),
  })

export const postAnalyse = (date, r, c, body = {}) =>
  call(`/api/platia/analyse/${date}/${r}/${c}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })

// === Backtest : « aurais-je gagné en suivant l'IA ? » ========================
// Mise fixe de 5 € par pari, sur la sélection de l'IA (top score) :
//   • Simple Gagnant   : 1er choix         — gagne si vainqueur
//   • Couplé Gagnant   : 2 premiers choix  — gagne si tous deux dans les 2 premiers
//   • Couplé Placé     : 2 premiers choix  — gagne si tous deux placés
//   • Trio             : 3 premiers choix  — gagne si tous trois dans les 3 premiers
// Gains réglés sur les rapports définitifs PMU (dividende pour 1 €) ; repli sur la
// cote réelle du gagnant si le rapport est absent (cohérent avec le Journal).
export const STAKE = 5

export const BET_LINES = [
  { key: 'gagnant', label: 'Simple Gagnant', type: 'Gagnant', picks: 1 },
  { key: 'couple', label: 'Couplé Gagnant', type: 'Couplé', picks: 2 },
  { key: 'couplePlace', label: 'Couplé Placé', type: 'Couplé Placé', picks: 2 },
  { key: 'trio', label: 'Trio', type: 'Trio', picks: 3 },
]

// Réservoir de chevaux IA pris en compte par le backtest « optimisé » (top N par
// score, fourni par le serveur).
export const OPT_POOL = 4

// Lignes jouées par le backtest « optimisé » (cf. settleAnalysisOptimise).
export const OPT_BET_LINES = [
  { key: 'gagnant', label: 'Simple Gagnant', type: 'Gagnant', picks: 1 },
  { key: 'couple', label: 'Couplé Gagnant', type: 'Couplé', picks: 2 },
  { key: 'couplePlace', label: 'Couplé Placé', type: 'Couplé Placé', picks: 2 },
]

// Convertit un PMU date (JJMMAAAA) déduit de l'ISO de l'analyse.
const isoToPmu = (iso) => toPmuDate(new Date(iso + 'T12:00:00'))

// La famille de rapports du pari est-elle RÉELLEMENT proposée sur cette course ?
// PMU ne propose Couplé Gagnant/Placé et Trio (désordre) qu'au-delà d'un certain
// nombre de partants ; sur les petits champs seuls Couplé Ordre / Trio Ordre
// existent. On exige donc le code de famille EXACT (pas de repli « includes » qui
// confondrait E_TRIO avec E_TRIO_ORDRE) : un pari non proposé n'est pas compté.
function pariPropose(rapData, type) {
  const fam = betDef(type)?.family
  if (!fam || !Array.isArray(rapData)) return false
  return rapData.some((r) => (r.typePari || '') === fam)
}

// Règle les 4 lignes pour une course analysée. Renvoie null si l'arrivée n'est
// pas DÉFINITIVE (course non courue / provisoire) ou vainqueur illisible.
export async function settleAnalysis(a) {
  const pmuDate = isoToPmu(a.date)
  const arrData = await getOrdreArrivee(pmuDate, a.reunion, a.course)
  if (!arrData?.ordreArrivee?.length || !arrData.isArriveeDefinitive) return null
  const arrivee = parseArrivee(arrData)
  if (!arrivee.length || arrivee[0]?.num == null) return null

  const order = arrivee.map((x) => x.num)
  const nums = a.picks.map((p) => p.num)
  if (nums.length < 1) return null

  const rapData = await getRapports(pmuDate, a.reunion, a.course).catch(() => null)
  const lines = {}
  for (const def of BET_LINES) {
    // Sélection trop courte OU pari non proposé par le PMU sur cette course.
    if (nums.length < def.picks || !pariPropose(rapData, def.type)) {
      lines[def.key] = { played: false }
      continue
    }
    const sel = nums.slice(0, def.picks)
    const won = betWon(def.type, sel, arrivee, a.nbPartants)
    let dividende = null
    let gain = 0
    if (won) {
      dividende = findRapport(rapData, def.type, sel)
      gain = dividende ? Math.round(STAKE * dividende * 100) / 100 : 0
    }
    lines[def.key] = { played: true, sel, won, dividende, mise: STAKE, gain }
  }

  return { ...a, pmuDate, winner: order[0], top3: order.slice(0, 3), lines }
}

// Nombre de chevaux payés au « placé » selon la taille du peloton (règle PMU).
const placesPayees = (nb) => ((nb || 8) >= 8 ? 3 : 2)

// Parmi des chevaux IA (`pool`) tous présents à l'arrivée pour ce pari, retient la
// PAIRE la mieux payée réellement proposée au rapport PMU (« le pari qui nous
// arrange »). Renvoie { sel, dividende } ou null si aucune paire n'a de rapport.
function meilleurePaire(rapData, type, pool) {
  let best = null
  for (let i = 0; i < pool.length; i++) {
    for (let j = i + 1; j < pool.length; j++) {
      const sel = [pool[i], pool[j]]
      const div = findRapport(rapData, type, sel)
      if (div && (!best || div > best.dividende)) best = { sel, dividende: div }
    }
  }
  return best
}

// Backtest « optimisé » : on part des chevaux du pronostic IA (top OPT_POOL) et on
// ne joue QUE les paris qui nous arrangent —
//   • Simple Gagnant : TOUJOURS joué (mise comptée), gagnant si l'un des chevaux IA
//     remporte la course (on règle au rapport du vrai vainqueur).
//   • Couplé Gagnant / Couplé Placé : joués UNIQUEMENT quand 2 chevaux IA sont
//     vraiment à l'arrivée (top 2 / placés), à la combinaison la mieux payée.
// Renvoie null si l'arrivée n'est pas DÉFINITIVE.
export async function settleAnalysisOptimise(a) {
  const pmuDate = isoToPmu(a.date)
  const arrData = await getOrdreArrivee(pmuDate, a.reunion, a.course)
  if (!arrData?.ordreArrivee?.length || !arrData.isArriveeDefinitive) return null
  const arrivee = parseArrivee(arrData)
  if (!arrivee.length || arrivee[0]?.num == null) return null

  const order = arrivee.map((x) => x.num)
  const pool = a.picks.map((p) => p.num).slice(0, OPT_POOL)
  if (!pool.length) return null

  const rapData = await getRapports(pmuDate, a.reunion, a.course).catch(() => null)
  const places = placesPayees(a.nbPartants)
  const lines = {}

  // Simple Gagnant — toujours joué, gagnant si un cheval IA gagne.
  const vainqueur = order[0]
  if (pool.includes(vainqueur)) {
    const dividende = findRapport(rapData, 'Gagnant', [vainqueur])
    lines.gagnant = {
      played: true, sel: [vainqueur], won: true, dividende,
      mise: STAKE, gain: dividende ? Math.round(STAKE * dividende * 100) / 100 : 0,
    }
  } else {
    lines.gagnant = { played: true, sel: [pool[0]], won: false, dividende: null, mise: STAKE, gain: 0 }
  }

  // Couplés — joués seulement si ≥ 2 chevaux IA sont réellement à l'arrivée.
  const dansTop2 = pool.filter((n) => order.slice(0, 2).includes(n))
  const places2 = pool.filter((n) => order.slice(0, places).includes(n))
  for (const [key, type, qualif] of [['couple', 'Couplé', dansTop2], ['couplePlace', 'Couplé Placé', places2]]) {
    const best = qualif.length >= 2 ? meilleurePaire(rapData, type, qualif) : null
    lines[key] = best
      ? { played: true, sel: best.sel, won: true, dividende: best.dividende, mise: STAKE, gain: Math.round(STAKE * best.dividende * 100) / 100 }
      : { played: false }
  }

  return { ...a, pmuDate, winner: order[0], top3: order.slice(0, 3), lines, optimise: true }
}

// Agrège les résultats course par course en totaux par type de pari + global.
// `lineDefs` = familles de paris à agréger (BET_LINES strict ou OPT_BET_LINES).
export function aggregate(results, lineDefs = BET_LINES) {
  const perType = {}
  for (const def of lineDefs) perType[def.key] = { label: def.label, n: 0, won: 0, mise: 0, gain: 0 }
  for (const r of results) {
    for (const def of lineDefs) {
      const l = r.lines[def.key]
      if (!l?.played) continue
      const t = perType[def.key]
      t.n++; t.mise += l.mise; t.gain += l.gain
      if (l.won) t.won++
    }
  }
  let mise = 0, gain = 0
  for (const def of lineDefs) {
    const t = perType[def.key]
    t.roi = t.mise ? (t.gain - t.mise) / t.mise : null
    t.winRate = t.n ? t.won / t.n : null
    t.net = t.gain - t.mise
    mise += t.mise; gain += t.gain
  }
  return {
    courses: results.length,
    perType,
    mise,
    gain,
    net: gain - mise,
    roi: mise ? (gain - mise) / mise : null,
  }
}

// Réunions distinctes présentes dans les analyses en cache (pour le sélecteur du
// backtest). Renvoie [{ key, date, reunion, hippodrome, courses }], plus récent
// d'abord. `key` = identifiant stable date#reunion.
export async function listReunions() {
  const analyses = await listAnalyses()
  const map = new Map()
  for (const a of analyses) {
    const key = `${a.date}#${a.reunion}`
    const e = map.get(key) || { key, date: a.date, reunion: a.reunion, hippodrome: a.hippodrome, courses: 0 }
    e.courses++
    map.set(key, e)
  }
  return [...map.values()].sort((x, y) =>
    `${y.date}${String(y.reunion).padStart(2, '0')}`.localeCompare(`${x.date}${String(x.reunion).padStart(2, '0')}`)
  )
}

// Normalise un nom d'hippodrome pour comparaison robuste (accents/casse/espaces).
const normHippo = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '')

// Bandes de cote du 1er choix IA (favoris vs outsiders), pour filtrer le backtest.
export const COTE_BANDS = [
  { key: 'fav', label: 'Favoris (≤ 3)', min: 0, max: 3 },
  { key: 'moyen', label: 'Moyenne cote (3–7)', min: 3, max: 7 },
  { key: 'outsider', label: 'Outsiders (> 7)', min: 7, max: Infinity },
]

// Filtre PUR (testable) d'une analyse selon les critères du backtest. `filter` peut
// contenir : { date, reunion } (réunion précise) · hippodrome · month ('YYYY-MM') ·
// coteMin / coteMax (sur la cote du 1er choix IA). Tout critère absent est ignoré.
export function matchFilter(a, filter) {
  if (!filter) return true
  if (filter.date != null && filter.reunion != null) {
    if (a.date !== filter.date || a.reunion !== filter.reunion) return false
  }
  if (filter.hippodrome && normHippo(a.hippodrome) !== normHippo(filter.hippodrome)) return false
  if (filter.month && (a.date || '').slice(0, 7) !== filter.month) return false
  if (filter.coteMin != null || filter.coteMax != null) {
    const c = a.picks?.[0]?.cote
    if (c == null) return false
    if (filter.coteMin != null && c < filter.coteMin) return false
    if (filter.coteMax != null && c >= filter.coteMax) return false
  }
  return true
}

// Valeurs distinctes disponibles pour les filtres du backtest, calculées sur les
// analyses en cache : hippodromes (triés alpha) et mois ('YYYY-MM', récent d'abord).
export async function listBacktestFilters() {
  const analyses = await listAnalyses()
  const hippos = new Map() // norm -> libellé d'origine
  const months = new Set()
  for (const a of analyses) {
    if (a.hippodrome) hippos.set(normHippo(a.hippodrome), a.hippodrome)
    if (a.date) months.add(a.date.slice(0, 7))
  }
  return {
    hippodromes: [...hippos.values()].sort((x, y) => x.localeCompare(y, 'fr')),
    months: [...months].sort((x, y) => y.localeCompare(x)),
  }
}

// Cœur du backtest : règle chaque analyse en cache via `settle`, agrège selon
// `lineDefs`. `filter` (optionnel) restreint l'échantillon (cf. matchFilter).
// Petite concurrence (le serveur throttle déjà PMU). `onProgress({done,total})`.
async function backtestCore(settle, lineDefs, { onProgress, filter } = {}) {
  let analyses = await listAnalyses()
  analyses = analyses.filter((a) => matchFilter(a, filter))
  const total = analyses.length
  onProgress?.({ done: 0, total })
  const results = []
  let done = 0
  let i = 0
  async function worker() {
    while (i < analyses.length) {
      const a = analyses[i++]
      try {
        const r = await settle(a)
        if (r) results.push(r)
      } catch { /* course indisponible : ignorée */ }
      done++
      onProgress?.({ done, total })
    }
  }
  const CONC = 3
  await Promise.all(Array.from({ length: Math.min(CONC, total || 1) }, worker))
  results.sort((x, y) => `${x.date}${x.reunion}${x.course}`.localeCompare(`${y.date}${y.reunion}${y.course}`))
  return { ...aggregate(results, lineDefs), results, total, settled: results.length }
}

// Backtest strict : sélection IA dans l'ordre du score, les 4 lignes de pari.
export const runBacktest = (opts) => backtestCore(settleAnalysis, BET_LINES, opts)

// Backtest optimisé : chevaux du pronostic IA + paris qui nous arrangent.
export const runBacktestOptimise = (opts) => backtestCore(settleAnalysisOptimise, OPT_BET_LINES, opts)
