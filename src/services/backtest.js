// Backtest de fiabilité du Score EquiAnalyse — mesure, sur des courses PASSÉES à
// arrivée DÉFINITIVE, si le favori-Score gagne/se place davantage que le favori-cote
// et le favori-ELO, et si le score est bien calibré (« quand on annonce 30 %, ça
// arrive ~30 % du temps »). 100 % données réelles : aucune course sans arrivée
// définitive n'est comptée, rien n'est inventé.
import { getProgramme, flattenProgramme, getOrdreArrivee, parseArrivee } from './pmu.js'
import { buildCourseModel } from './courseModel.js'
import { toPmuDate } from '../utils/dates.js'

// === Fonctions PURES (testées) ===============================================

// Sélectionne le partant favori selon chaque stratégie (ou null si donnée absente).
// score : score de confiance max ; cote : cote la plus basse ; elo : ELO BZH max.
export function picks(rows) {
  const scored = rows.filter((r) => r.score != null)
  const coted = rows.filter((r) => r.cote != null)
  const eloed = rows.filter((r) => r.elo != null)
  return {
    score: scored.length ? scored.reduce((a, b) => (b.score > a.score ? b : a)) : null,
    cote: coted.length ? coted.reduce((a, b) => (b.cote < a.cote ? b : a)) : null,
    elo: eloed.length ? eloed.reduce((a, b) => (b.elo > a.elo ? b : a)) : null,
  }
}

// Probabilité de victoire implicite du Score, normalisée DANS la course (somme = 1).
// Le Score (0..100) n'est pas une proba ; on le ramène à une distribution par course
// pour pouvoir juger la calibration. Renvoie [{ num, p }].
export function scoreProbabilities(rows) {
  const scored = rows.filter((r) => r.score != null && r.score > 0)
  const sum = scored.reduce((s, r) => s + r.score, 0)
  if (!sum) return []
  return scored.map((r) => ({ num: r.num, p: r.score / sum }))
}

// Évalue une course : rows du modèle + ordre d'arrivée (objet num -> position).
// Renvoie { field, strat:{score,cote,elo}, probs } ; strat.X = { win, top3 } | null.
export function evaluateModel(rows, order) {
  const winnerNum = Number(Object.keys(order).find((num) => order[num] === 1))
  const top3 = new Set(Object.keys(order).filter((num) => order[num] <= 3).map(Number))
  const result = (r) => (r ? { win: r.num === winnerNum, top3: top3.has(r.num) } : null)
  const pk = picks(rows)
  const probs = scoreProbabilities(rows).map((x) => ({ p: x.p, won: x.num === winnerNum ? 1 : 0 }))
  return {
    field: rows.length,
    strat: { score: result(pk.score), cote: result(pk.cote), elo: result(pk.elo) },
    probs,
  }
}

// Regroupe les observations (proba prédite, gagné 0/1) en n tranches de proba.
// Renvoie les tranches non vides : { lo, hi, count, predicted (moy), observed (taux) }.
export function calibrationBins(obs, n = 10) {
  const bins = Array.from({ length: n }, (_, i) => ({ lo: i / n, hi: (i + 1) / n, sumP: 0, wins: 0, count: 0 }))
  for (const o of obs) {
    const idx = Math.min(n - 1, Math.max(0, Math.floor(o.p * n)))
    const b = bins[idx]
    b.sumP += o.p; b.wins += o.won; b.count++
  }
  return bins.filter((b) => b.count > 0).map((b) => ({
    lo: b.lo, hi: b.hi, count: b.count,
    predicted: b.sumP / b.count, observed: b.wins / b.count,
  }))
}

// Agrège toutes les évaluations de course en statistiques globales.
export function aggregate(evals) {
  const strat = (key) => {
    const xs = evals.map((e) => e.strat[key]).filter(Boolean)
    const n = xs.length
    const wins = xs.filter((x) => x.win).length
    const top3 = xs.filter((x) => x.top3).length
    return { n, wins, top3, winRate: n ? wins / n : null, top3Rate: n ? top3 / n : null }
  }
  const obs = evals.flatMap((e) => e.probs)
  const avgField = evals.length ? evals.reduce((s, e) => s + e.field, 0) / evals.length : null
  const brier = obs.length ? obs.reduce((s, o) => s + (o.p - o.won) ** 2, 0) / obs.length : null
  return {
    courses: evals.length,
    avgField,
    baselineWin: avgField ? 1 / avgField : null, // référence « hasard » (1/peloton)
    score: strat('score'), cote: strat('cote'), elo: strat('elo'),
    calibration: calibrationBins(obs, 10),
    brier,
    sampleRunners: obs.length,
  }
}

// Construit la liste des dates PMU (JJMMAAAA) de `days` jours se terminant à endIso.
export function pmuRange(endIso, days) {
  const end = new Date(endIso + 'T12:00:00')
  const out = []
  for (let k = 0; k < days; k++) {
    const d = new Date(end)
    d.setDate(end.getDate() - k)
    out.push(toPmuDate(d))
  }
  return out
}

// === Orchestration RÉSEAU (impure) ===========================================

// Évalue une course réelle : modèle + arrivée définitive. Renvoie null si la course
// n'a pas d'arrivée DÉFINITIVE (pas encore courue / résultat provisoire) ou si le
// modèle est vide — ces courses ne doivent JAMAIS compter dans les stats.
export async function evaluateCourse(pmuDate, course) {
  const [model, arr] = await Promise.all([
    buildCourseModel(pmuDate, course),
    getOrdreArrivee(pmuDate, course.R, course.C),
  ])
  if (!arr?.ordreArrivee?.length || !arr.isArriveeDefinitive) return null
  if (!model?.rows?.length) return null
  const order = {}
  parseArrivee(arr).forEach((a) => { if (a.num != null) order[a.num] = a.position })
  if (!order[Object.keys(order).find((num) => order[num] === 1)]) return null // pas de vainqueur lisible
  return evaluateModel(model.rows, order)
}

// Lance le backtest sur une liste de dates PMU. Traite les courses avec une petite
// concurrence (le serveur throttle déjà 1 req/s par hôte). `onProgress({done,total})`
// suit l'avancement ; `shouldStop()` permet d'annuler. Renvoie l'agrégat + compteurs.
export async function runBacktest(pmuDates, { onProgress, shouldStop } = {}) {
  const all = []
  for (const d of pmuDates) {
    if (shouldStop?.()) break
    try {
      const prog = await getProgramme(d)
      for (const c of flattenProgramme(prog).courses) all.push({ pmuDate: d, course: c })
    } catch { /* date sans programme : ignorée */ }
  }
  const total = all.length
  const evals = []
  let done = 0
  let i = 0
  onProgress?.({ done: 0, total })

  async function worker() {
    while (i < all.length) {
      if (shouldStop?.()) return
      const { pmuDate, course } = all[i++]
      try {
        const ev = await evaluateCourse(pmuDate, course)
        if (ev) evals.push(ev)
      } catch { /* course indisponible : ignorée */ }
      done++
      onProgress?.({ done, total })
    }
  }

  const CONC = 3
  await Promise.all(Array.from({ length: Math.min(CONC, total || 1) }, worker))
  return { ...aggregate(evals), total, scanned: done, stopped: !!shouldStop?.() }
}
