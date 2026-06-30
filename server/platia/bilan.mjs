// Tableau de bord « Bilan » : confronte les analyses produites AVANT la course
// (scores déterministes + sélection) aux arrivées PMU réelles archivées par
// results.mjs, et en tire trois mesures qui rendent l'algo mesurable :
//   1. Réussite top-1 / top-3 VENTILÉE PAR ALGO (inédits | handicap | conditions
//      | trot | obstacle) — pour savoir quel algo marche vraiment.
//   2. ROI des value bets (1 € sur le gagnant, réglé au rapport PMU réel).
//   3. Courbe de calibration : quand le modèle annonce X % de chances de gagner,
//      le cheval gagne-t-il ~X % du temps ?
// Tout est PUR & testable (computeBilan) ; buildBilan lit seulement le disque,
// aucun appel réseau (les résultats ont été archivés au préalable).
import fs from 'node:fs'
import path from 'node:path'
import { DATA_DIR, docGet } from './cache.mjs'
import { getResult } from './results.mjs'
import { valueBets } from './value.mjs'
import { nickKey } from './nicks.mjs'
import { normName } from './parsers.mjs'

const VALUE_STAKE = 1 // mise fictive par value bet (€), réglée au gagnant
const ALGOS = ['inedits', 'handicap', 'conditions', 'trot', 'obstacle']

// Probabilité modèle de chaque partant : score normalisé sur le champ (même
// définition que value.mjs, sans l'overround du marché).
function probasModele(partants) {
  const ok = partants.filter((p) => p.score != null)
  const sum = ok.reduce((s, p) => s + Math.max(1, p.score), 0) || 1
  const m = new Map()
  for (const p of ok) m.set(p.numPmu, Math.max(1, p.score) / sum)
  return m
}

const emptyHit = () => ({ courses: 0, top1: 0, top3: 0 })
const rate = (n, d) => (d ? n / d : null)

// Bande de distance d'une course (bornes neutres, toutes disciplines confondues) :
// sert à ventiler la réussite « par distance » sans étiquette de discipline (un
// 2400 m de plat et un 2400 m de trot tombent dans la même bande, c'est voulu —
// on mesure la distance, pas le type de course). null si la distance est absente.
export function distanceBucket(m) {
  if (!Number.isFinite(m)) return null
  if (m < 1400) return '< 1400 m'
  if (m < 1800) return '1400–1800 m'
  if (m < 2200) return '1800–2200 m'
  if (m < 2800) return '2200–2800 m'
  if (m < 3500) return '2800–3500 m'
  return '≥ 3500 m'
}

// Ventile une Map(clé -> {courses, top1, top3}) en tableau trié par volume.
function formatDim(m) {
  return [...m.entries()]
    .map(([cle, h]) => ({
      cle, courses: h.courses,
      top1: h.top1, top1Rate: rate(h.top1, h.courses),
      top3: h.top3, top3Rate: rate(h.top3, h.courses),
    }))
    .sort((a, b) => b.courses - a.courses)
}

// Cœur PUR : `analyses` = objets analyse complets, `resultOf(a)` -> résultat
// archivé (ou null si non encore arrivé). Renvoie le bilan agrégé.
export function computeBilan(analyses, resultOf) {
  const parAlgo = {}
  const valueParAlgo = {}
  for (const k of ALGOS) {
    parAlgo[k] = emptyHit()
    valueParAlgo[k] = { n: 0, won: 0, mise: 0, gain: 0 }
  }
  const calibBins = Array.from({ length: 10 }, () => ({ predits: 0, reels: 0, n: 0 }))
  // Ventilations « même mécanique que par algo, autres clés » : on accumule la
  // réussite top-1/top-3 du 1er choix par hippodrome, par bande de distance et par
  // état du terrain — pour repérer où l'algo brille et où il s'effondre.
  const dims = { hippodrome: new Map(), distance: new Map(), terrain: new Map() }
  const bumpDim = (name, key, ok1, ok3) => {
    if (key == null) return
    const m = dims[name]
    let h = m.get(key)
    if (!h) { h = emptyHit(); m.set(key, h) }
    h.courses++
    if (ok1) h.top1++
    if (ok3) h.top3++
  }
  let settled = 0

  for (const a of analyses) {
    const res = resultOf(a)
    if (!res?.arrivee?.length) continue
    const algo = a.algo
    if (!parAlgo[algo]) { parAlgo[algo] = emptyHit(); valueParAlgo[algo] = { n: 0, won: 0, mise: 0, gain: 0 } }
    settled++

    const winner = res.arrivee[0]
    const top3 = res.arrivee.slice(0, 3)
    const picks = (a.partants || []).filter((p) => p.score != null)
    const best = picks[0]

    // --- Réussite top-1 / top-3 du meilleur score -------------------------------
    if (best) {
      const ok1 = best.numPmu === winner
      const ok3 = top3.includes(best.numPmu)
      const ag = parAlgo[algo]
      ag.courses++
      if (ok1) ag.top1++
      if (ok3) ag.top3++
      // Mêmes succès, ventilés sur trois autres axes.
      bumpDim('hippodrome', a.hippodrome || '?', ok1, ok3)
      bumpDim('distance', distanceBucket(a.distance), ok1, ok3)
      bumpDim('terrain', a.terrain || 'non renseigné', ok1, ok3)
    }

    // --- Calibration : chaque partant noté, proba modèle vs victoire réelle ------
    const probas = probasModele(a.partants || [])
    for (const p of picks) {
      const pm = probas.get(p.numPmu)
      if (pm == null) continue
      const bin = Math.min(9, Math.floor(pm * 10))
      calibBins[bin].n++
      calibBins[bin].predits += pm
      if (p.numPmu === winner) calibBins[bin].reels++
    }

    // --- ROI des value bets : 1 € gagnant, réglé au rapport PMU réel -------------
    for (const v of valueBets(a)) {
      const vg = valueParAlgo[algo]
      vg.n++
      vg.mise += VALUE_STAKE
      if (v.num === winner) {
        vg.won++
        const div = res.gagnant?.[winner] ?? v.cote // repli sur la cote relevée
        vg.gain += Math.round(VALUE_STAKE * div * 100) / 100
      }
    }
  }

  // Mise en forme par algo (taux + libellés), uniquement les algos rencontrés.
  const algos = Object.keys(parAlgo)
    .filter((k) => parAlgo[k].courses > 0)
    .map((k) => ({
      algo: k,
      courses: parAlgo[k].courses,
      top1: parAlgo[k].top1,
      top1Rate: rate(parAlgo[k].top1, parAlgo[k].courses),
      top3: parAlgo[k].top3,
      top3Rate: rate(parAlgo[k].top3, parAlgo[k].courses),
    }))
    .sort((a, b) => b.courses - a.courses)

  const gTop1 = algos.reduce((s, a) => s + a.top1, 0)
  const gTop3 = algos.reduce((s, a) => s + a.top3, 0)
  const gCourses = algos.reduce((s, a) => s + a.courses, 0)

  // Value bets : par algo (uniquement ceux avec ≥1 value bet) + global.
  const value = Object.keys(valueParAlgo)
    .filter((k) => valueParAlgo[k].n > 0)
    .map((k) => {
      const v = valueParAlgo[k]
      return {
        algo: k, n: v.n, won: v.won, mise: v.mise, gain: round2(v.gain),
        net: round2(v.gain - v.mise), roi: v.mise ? (v.gain - v.mise) / v.mise : null,
      }
    })
    .sort((a, b) => b.n - a.n)
  const vMise = value.reduce((s, v) => s + v.mise, 0)
  const vGain = value.reduce((s, v) => s + v.gain, 0)
  const vN = value.reduce((s, v) => s + v.n, 0)
  const vWon = value.reduce((s, v) => s + v.won, 0)

  const calibration = calibBins.map((b, i) => ({
    bande: `${i * 10}–${i * 10 + 10}%`,
    n: b.n,
    predit: b.n ? b.predits / b.n : null,
    reel: b.n ? b.reels / b.n : null,
  }))

  return {
    settled,
    algos,
    global: { courses: gCourses, top1: gTop1, top3: gTop3, top1Rate: rate(gTop1, gCourses), top3Rate: rate(gTop3, gCourses) },
    parHippodrome: formatDim(dims.hippodrome),
    parDistance: formatDim(dims.distance),
    parTerrain: formatDim(dims.terrain),
    value: {
      parAlgo: value,
      global: { n: vN, won: vWon, mise: round2(vMise), gain: round2(vGain), net: round2(vGain - vMise), roi: vMise ? (vGain - vMise) / vMise : null },
    },
    calibration,
    genereLe: new Date().toISOString(),
  }
}

// === Pertinence du nicking ==================================================
// L'indice de croisement (note 0-5 du couple père × père de mère) prédit-il
// vraiment la performance, ou n'est-il que cosmétique ? Pour chaque partant d'une
// course jugée dont le croisement a été noté, on confronte la note du nick à son
// résultat réel (gagnant / top-3 / rang d'arrivée), puis on mesure la corrélation
// note ↔ victoire. `nickOf(pere, pereMere)` → note 0-5 (ou null si non évalué).
// FONCTION PURE.
export function computeNicking(analyses, resultOf, nickOf) {
  const byNote = new Map() // note -> { note, n, gagnants, top3, rangSum, rangN }
  // Accumulateurs pour la corrélation de Pearson note (0-5) ↔ victoire (0/1).
  let n = 0, sN = 0, sW = 0, sNN = 0, sWW = 0, sNW = 0
  for (const a of analyses) {
    const res = resultOf(a)
    if (!res?.arrivee?.length) continue
    const winner = res.arrivee[0]
    const top3 = res.arrivee.slice(0, 3)
    for (const p of a.partants || []) {
      const note = nickOf(p.pere, p.pereMere)
      if (note == null) continue
      const won = p.numPmu === winner ? 1 : 0
      const place = top3.includes(p.numPmu) ? 1 : 0
      let b = byNote.get(note)
      if (!b) { b = { note, n: 0, gagnants: 0, top3: 0, rangSum: 0, rangN: 0 }; byNote.set(note, b) }
      b.n++; b.gagnants += won; b.top3 += place
      const rang = res.arrivee.indexOf(p.numPmu)
      if (rang >= 0) { b.rangSum += rang + 1; b.rangN++ }
      n++; sN += note; sW += won; sNN += note * note; sWW += won * won; sNW += note * won
    }
  }
  const bins = [...byNote.values()]
    .map((b) => ({
      note: b.note, n: b.n,
      gagnants: b.gagnants, winRate: rate(b.gagnants, b.n),
      top3: b.top3, top3Rate: rate(b.top3, b.n),
      rangMoyen: b.rangN ? Math.round((b.rangSum / b.rangN) * 10) / 10 : null,
    }))
    .sort((a, b) => a.note - b.note)

  // Pearson r ∈ [-1, 1] : > 0 = un nick élevé va de pair avec la victoire.
  // null si la variance d'un des deux axes est nulle (tous mêmes notes / 0 gagnant).
  let correlation = null
  const den = Math.sqrt((n * sNN - sN * sN) * (n * sWW - sW * sW))
  if (den > 0) correlation = Math.round(((n * sNW - sN * sW) / den) * 1000) / 1000

  // Résumé « nick fort (≥4) vs faible (≤2) » : l'écart de réussite est l'info clé.
  const agg = (pred) => {
    const sel = bins.filter((x) => pred(x.note))
    const N = sel.reduce((s, x) => s + x.n, 0)
    const W = sel.reduce((s, x) => s + x.gagnants, 0)
    const T = sel.reduce((s, x) => s + x.top3, 0)
    return { n: N, gagnants: W, winRate: rate(W, N), top3Rate: rate(T, N) }
  }
  return { n, bins, correlation, fort: agg((v) => v >= 4), faible: agg((v) => v <= 2) }
}

// Construit le résolveur de note de nick à partir du cache permanent nicks.json :
// (père, père de mère) -> note 0-5 du croisement, ou null si jamais évalué.
export function buildNickOf() {
  const store = docGet('nicks.json', {})
  return (pere, pereMere) => {
    const k = nickKey(pere, pereMere)
    const r = k ? store[k] : null
    return r && typeof r.note === 'number' ? r.note : null
  }
}

// === Fiche d'un croisement (« nicking ») ====================================
// Boucle le nicking avec le bilan : pour un couple père × père de mère donné,
// liste tous ses PRODUITS RÉELS déjà passés dans les analyses archivées avec
// leur performance (rang d'arrivée), pour confronter la note du croisement à ce
// qu'il a vraiment donné en piste. FONCTION PURE : `key` = clé nickKey(); chaque
// partant des analyses est rattaché à ce couple via sa propre clé.
export function computeNickProduits(analyses, resultOf, key) {
  const produits = []
  for (const a of analyses) {
    const res = resultOf(a)
    const arrivee = res?.arrivee || []
    for (const p of a.partants || []) {
      if (nickKey(p.pere, p.pereMere) !== key) continue
      // Rang d'arrivée (1-based) si la course est jugée ; null sinon (à venir).
      const idx = arrivee.indexOf(p.numPmu)
      const rang = idx >= 0 ? idx + 1 : null
      produits.push({
        date: a.date, reunion: a.reunion, course: a.course,
        hippodrome: a.hippodrome || null, libelle: a.libelle || null,
        numPmu: p.numPmu, nom: p.nom, mere: p.mere || null, cote: p.cote ?? null,
        score: p.score ?? null,
        rang, won: rang === 1, top3: rang != null && rang <= 3, juge: rang != null,
      })
    }
  }
  // Plus récents d'abord (date puis réunion/course).
  produits.sort((x, y) =>
    (y.date + String(y.reunion).padStart(2, '0') + String(y.course).padStart(2, '0'))
      .localeCompare(x.date + String(x.reunion).padStart(2, '0') + String(x.course).padStart(2, '0'))
  )
  const juges = produits.filter((p) => p.juge)
  const gagnants = juges.filter((p) => p.won).length
  const top3 = juges.filter((p) => p.top3).length
  return {
    produits,
    n: produits.length,
    juges: juges.length,
    gagnants, top3,
    winRate: rate(gagnants, juges.length),
    top3Rate: rate(top3, juges.length),
  }
}

// Fiche complète d'un croisement à partir du disque : note Claude mise en cache
// (nicks.json) + produits réels archivés. Renvoie null si le couple n'a NI note
// NI produit connu (rien à montrer). Aucun réseau.
export function buildNickFiche(key) {
  if (!key) return null
  const store = docGet('nicks.json', {})
  const rating = store[key] || null
  const analyses = readAllAnalyses()
  const resultOf = (a) => getResult(a.date, a.reunion, a.course)
  const stats = computeNickProduits(analyses, resultOf, key)
  if (!rating && stats.n === 0) return null
  // Libellés d'affichage : la note Claude conserve la casse d'origine ; à défaut
  // on retombe sur les noms d'un produit, puis sur la clé normalisée.
  const [kSire, kDam] = key.split('|')
  const ex = stats.produits[0]
  return {
    key,
    pere: rating?.pere || ex?.pere || kSire || null,
    pereMere: rating?.pereMere || ex?.pereMere || kDam || null,
    rating: rating
      ? {
          note: rating.note ?? null, terrain: rating.terrain || null,
          distance: rating.distance || null, confiance: rating.confiance ?? null,
          resume: rating.resume || null, evalueLe: rating.evalueLe || null,
        }
      : null,
    ...stats,
  }
}

// === Fiche poulinière (mère) ================================================
// Pendant MATERNEL de la fiche croisement : pour une poulinière donnée, liste tous
// ses PRODUITS RÉELS déjà passés dans les analyses archivées avec leur rang
// d'arrivée — pour confronter la souche maternelle (et sa note black-type) à ce
// qu'elle a vraiment donné en piste. FONCTION PURE : `key` = normName(mère) ; chaque
// partant des analyses est rattaché à cette mère via normName(p.mere).
export function computeDamProduits(analyses, resultOf, key) {
  const produits = []
  for (const a of analyses) {
    const res = resultOf(a)
    const arrivee = res?.arrivee || []
    for (const p of a.partants || []) {
      if (normName(p.mere) !== key) continue
      const idx = arrivee.indexOf(p.numPmu)
      const rang = idx >= 0 ? idx + 1 : null
      produits.push({
        date: a.date, reunion: a.reunion, course: a.course,
        hippodrome: a.hippodrome || null, libelle: a.libelle || null,
        numPmu: p.numPmu, nom: p.nom, pere: p.pere || null, pereMere: p.pereMere || null,
        cote: p.cote ?? null, score: p.score ?? null,
        rang, won: rang === 1, top3: rang != null && rang <= 3, juge: rang != null,
      })
    }
  }
  // Plus récents d'abord (date puis réunion/course).
  produits.sort((x, y) =>
    (y.date + String(y.reunion).padStart(2, '0') + String(y.course).padStart(2, '0'))
      .localeCompare(x.date + String(x.reunion).padStart(2, '0') + String(x.course).padStart(2, '0'))
  )
  const juges = produits.filter((p) => p.juge)
  const gagnants = juges.filter((p) => p.won).length
  const top3 = juges.filter((p) => p.top3).length
  return {
    produits,
    n: produits.length,
    juges: juges.length,
    gagnants, top3,
    winRate: rate(gagnants, juges.length),
    top3Rate: rate(top3, juges.length),
  }
}

// Fiche complète d'une poulinière à partir du disque : sa note Claude mise en cache
// (dams.json : aptitude terrain/distance transmise, précocité, black-type de la
// souche) + ses produits réels archivés. Renvoie null si la mère n'a NI note NI
// produit connu (rien à montrer). Aucun réseau.
export function buildDamFiche(nom) {
  const key = normName(nom)
  if (!key) return null
  const store = docGet('dams.json', {})
  const rating = store[key] || null
  const analyses = readAllAnalyses()
  const resultOf = (a) => getResult(a.date, a.reunion, a.course)
  const stats = computeDamProduits(analyses, resultOf, key)
  if (!rating && stats.n === 0) return null
  return {
    key,
    nom: rating?.nom || nom || null,
    rating: rating
      ? {
          terrain: rating.terrain || null, distance: rating.distance || null,
          precocite: rating.precocite ?? null, blackType: rating.blackType ?? null,
          confiance: rating.confiance ?? null, resume: rating.resume || null,
          evalueLe: rating.evalueLe || null,
        }
      : null,
    ...stats,
  }
}

// === Black-type tracker =====================================================
// Valide APRÈS COUP le signal génétique « souche black-type » : on suit les chevaux
// qu'on a signalés ⭐ (souche maternelle d'élite, label posé par lineageBadge) et on
// confronte leur palmarès RÉEL sur l'ensemble des analyses archivées. Un cheval est
// « black-type confirmé » lorsqu'il a gagné ou placé (top-3) une course à CONDITIONS
// (la catégorie où se gagne le black-type, par opposition aux handicaps / inédits).
// Répond à : mes signaux génétiques produisent-ils vraiment des chevaux de course ?
// FONCTION PURE. `limit` borne la liste (confirmés d'abord, puis meilleur rang).
export function computeBlackType(analyses, resultOf, { limit = 60 } = {}) {
  const horses = new Map() // normName(cheval) -> agrégat de ses sorties archivées
  for (const a of analyses) {
    const res = resultOf(a)
    const arrivee = res?.arrivee || []
    for (const p of a.partants || []) {
      const k = normName(p.nom)
      if (!k) continue
      let h = horses.get(k)
      if (!h) { h = { nom: p.nom, mere: p.mere || null, pere: p.pere || null, note: null, signale: false, sorties: [] }; horses.set(k, h) }
      if (p.souche?.label) h.signale = true
      const note = typeof p.souche?.note === 'number' ? p.souche.note : null
      if (note != null && (h.note == null || note > h.note)) h.note = note
      if (!h.mere && p.mere) h.mere = p.mere
      if (!h.pere && p.pere) h.pere = p.pere
      const idx = arrivee.indexOf(p.numPmu)
      const rang = idx >= 0 ? idx + 1 : null
      h.sorties.push({
        date: a.date, reunion: a.reunion, course: a.course,
        hippodrome: a.hippodrome || null, libelle: a.libelle || null, algo: a.algo,
        rang, won: rang === 1, top3: rang != null && rang <= 3, juge: rang != null,
        cote: p.cote ?? null,
      })
    }
  }
  // On ne suit que les chevaux effectivement signalés ⭐ souche black-type.
  const flagged = [...horses.values()].filter((h) => h.signale)
  let juges = 0, gagnants = 0, top3 = 0
  for (const h of flagged) {
    const sj = h.sorties.filter((s) => s.juge)
    h.juges = sj.length
    h.gagnants = sj.filter((s) => s.won).length
    h.top3 = sj.filter((s) => s.top3).length
    // Black-type confirmé : gagné ou placé une course à conditions.
    h.blackTypeGagne = sj.some((s) => s.algo === 'conditions' && s.top3)
    h.meilleurRang = sj.reduce((m, s) => (s.rang != null && (m == null || s.rang < m) ? s.rang : m), null)
    juges += sj.length; gagnants += h.gagnants; top3 += h.top3
    h.sorties.sort((x, y) =>
      (y.date + String(y.reunion).padStart(2, '0') + String(y.course).padStart(2, '0'))
        .localeCompare(x.date + String(x.reunion).padStart(2, '0') + String(x.course).padStart(2, '0'))
    )
  }
  // Confirmés en black-type d'abord, puis meilleur rang obtenu, puis note de souche.
  flagged.sort((x, y) =>
    (y.blackTypeGagne === x.blackTypeGagne ? 0 : y.blackTypeGagne ? 1 : -1) ||
    ((x.meilleurRang ?? 99) - (y.meilleurRang ?? 99)) ||
    ((y.note ?? 0) - (x.note ?? 0))
  )
  return {
    n: flagged.length,
    juges, gagnants, top3,
    winRate: rate(gagnants, juges), top3Rate: rate(top3, juges),
    confirmes: flagged.filter((h) => h.blackTypeGagne).length,
    chevaux: flagged.slice(0, limit),
  }
}

// === « Ce que l'algo a raté » ===============================================
// Diagnostic : la liste des courses jugées où le 1er choix de l'algo a MANQUÉ le
// top-3, assortie d'une raison probable DÉDUITE DES SEULES DONNÉES ARCHIVÉES
// (jamais inventée) — cote du choix, cote réelle du vainqueur, type d'algo.
// FONCTION PURE. `limit` borne la liste retournée (les plus récents d'abord).
const RAISONS = ['vainqueur-surprise', 'faux-favori', 'inedits', 'choix-peu-soutenu', 'course-ouverte']

// Raison primaire d'un raté (un seul motif, par ordre de priorité explicatif).
function raisonManque({ algo, pickCote, winnerCote }) {
  if (winnerCote != null && winnerCote >= 10) return 'vainqueur-surprise'
  if (pickCote != null && pickCote <= 3) return 'faux-favori'
  if (algo === 'inedits') return 'inedits'
  if (pickCote != null && pickCote >= 8) return 'choix-peu-soutenu'
  return 'course-ouverte'
}

export function computeManques(analyses, resultOf, { limit = 50 } = {}) {
  const liste = []
  const parRaison = new Map(RAISONS.map((r) => [r, 0]))
  let juges = 0
  for (const a of analyses) {
    const res = resultOf(a)
    if (!res?.arrivee?.length) continue
    const picks = (a.partants || []).filter((p) => p.score != null)
    const best = picks[0]
    if (!best) continue
    juges++
    const top3 = res.arrivee.slice(0, 3)
    if (top3.includes(best.numPmu)) continue // le 1er choix a placé : pas un raté
    const winner = res.arrivee[0]
    const winnerPart = (a.partants || []).find((p) => p.numPmu === winner)
    const winnerCote = res.gagnant?.[winner] ?? winnerPart?.cote ?? null
    const raison = raisonManque({ algo: a.algo, pickCote: best.cote ?? null, winnerCote })
    parRaison.set(raison, parRaison.get(raison) + 1)
    liste.push({
      date: a.date, reunion: a.reunion, course: a.course,
      hippodrome: a.hippodrome || null, libelle: a.libelle || null, algo: a.algo,
      pick: { numPmu: best.numPmu, nom: best.nom, cote: best.cote ?? null, score: best.score ?? null },
      winner: { numPmu: winner, nom: winnerPart?.nom || null, cote: winnerCote },
      arrivee: top3, raison,
    })
  }
  liste.sort((x, y) =>
    (y.date + String(y.reunion).padStart(2, '0') + String(y.course).padStart(2, '0'))
      .localeCompare(x.date + String(x.reunion).padStart(2, '0') + String(x.course).padStart(2, '0'))
  )
  return {
    n: liste.length,
    juges,
    liste: liste.slice(0, limit),
    parRaison: RAISONS.map((r) => ({ raison: r, n: parRaison.get(r) })).filter((x) => x.n > 0),
  }
}

const round2 = (x) => Math.round(x * 100) / 100

// Lit toutes les analyses en cache sur disque (objets complets).
export function readAllAnalyses() {
  const dir = path.join(DATA_DIR, 'analyses')
  let files = []
  try {
    files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'))
  } catch {
    return []
  }
  const out = []
  for (const f of files) {
    try {
      const { val } = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))
      if (val?.partants?.length) out.push(val)
    } catch { /* fichier illisible : ignoré */ }
  }
  return out
}

// Bilan complet à partir du disque (analyses + résultats archivés). Aucun réseau.
export function buildBilan() {
  const analyses = readAllAnalyses()
  const resultOf = (a) => getResult(a.date, a.reunion, a.course)
  return {
    ...computeBilan(analyses, resultOf),
    nicking: computeNicking(analyses, resultOf, buildNickOf()),
    blacktype: computeBlackType(analyses, resultOf),
    manques: computeManques(analyses, resultOf),
    analysees: analyses.length,
  }
}

const ALGO_FR = {
  inedits: 'inédits', handicap: 'handicaps', conditions: 'conditions',
  trot: 'trot', obstacle: 'obstacle',
}

// Résumé textuel court de la performance HISTORIQUE d'un algo, à injecter dans le
// prompt Claude (boucle d'apprentissage : que Claude calibre sa confiance sur le
// vrai taux de réussite passé). Renvoie null si l'échantillon est trop maigre
// (< 8 courses réglées) pour être informatif. Best-effort, ne jette jamais.
export function bilanResume(algo, minCourses = 8) {
  try {
    const b = buildBilan()
    const a = (b.algos || []).find((x) => x.algo === algo)
    if (!a || a.courses < minCourses) return null
    const t1 = Math.round((a.top1Rate || 0) * 100)
    const t3 = Math.round((a.top3Rate || 0) * 100)
    return `Sur ${a.courses} courses « ${ALGO_FR[algo] || algo} » déjà jugées, le 1er choix de l'algo a gagné ${t1} % du temps et terminé dans les 3 premiers ${t3} % du temps.`
  } catch {
    return null
  }
}
