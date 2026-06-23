// Suivi du mouvement des cotes (réelles PMU). On mémorise des instantanés
// par course pour afficher delta + flèche + "en mouvement" (< 10 min).
import { loadUser, saveUser } from './storage.js'

let snaps = loadUser('odds', {}) // { "date-R-C": { nums: { num: [{ts, cote}] } } }

const key = (d, R, C) => `${d}-R${R}C${C}`

// Recharge depuis localStorage (après une sync Supabase). Pas d'abonnés : les
// relevés sont relus à la volée par les vues au prochain rendu/polling.
export function reloadOdds() {
  snaps = loadUser('odds', {})
}

export function recordOdds(pmuDate, R, C, parts) {
  const k = key(pmuDate, R, C)
  const entry = snaps[k] || { nums: {} }
  const now = Date.now()
  for (const p of parts) {
    if (p.cote == null) continue
    const hist = entry.nums[p.num] || []
    const last = hist[hist.length - 1]
    if (!last || last.cote !== p.cote) hist.push({ ts: now, cote: p.cote })
    entry.nums[p.num] = hist.slice(-30)
  }
  snaps[k] = entry
  // Garder au plus 60 courses suivies.
  const keys = Object.keys(snaps)
  if (keys.length > 60) for (const old of keys.slice(0, keys.length - 60)) delete snaps[old]
  saveUser('odds', snaps)
}

// Série complète des relevés de cote observés pour un partant (depuis l'ouverture
// de l'app sur cette course) : [{ts, cote}]. Sert aux sparklines.
export function oddsHistory(pmuDate, R, C, num) {
  return snaps[key(pmuDate, R, C)]?.nums?.[num] || []
}

// Classe les partants par ampleur de mouvement de cote (baisse = argent qui arrive).
// Retourne au plus topN partants ayant bougé, triés par |delta| décroissant.
export function oddsMovers(pmuDate, R, C, parts, topN = 4) {
  const out = []
  for (const p of parts || []) {
    if (p.nonPartant) continue
    const mv = oddsMovement(pmuDate, R, C, p.num, p.cote)
    if (mv) out.push({ num: p.num, nom: p.nom, cote: p.cote, ...mv })
  }
  return out.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)).slice(0, topN)
}

export function oddsMovement(pmuDate, R, C, num, currentCote) {
  const hist = snaps[key(pmuDate, R, C)]?.nums?.[num] || []
  if (hist.length < 2 || currentCote == null) return null
  const first = hist[0].cote
  const delta = Math.round((currentCote - first) * 10) / 10
  if (delta === 0) return null
  const lastChange = hist[hist.length - 1].ts
  return {
    from: first,
    delta,
    direction: delta < 0 ? 'down' : 'up', // baisse = cheval joué
    moving: Date.now() - lastChange < 10 * 60e3,
  }
}

// Analyse fine d'un mouvement de cote : distingue le « steam » (baisse FORTE et
// RAPIDE = argent informé) de la dérive lente, et mesure la vitesse. Fonction
// PURE (testable) : `hist` = relevés chronologiques [{ts, cote}], `currentCote` =
// cote actuelle, `now` injectable pour les tests. Renvoie null si pas de mouvement.
export function classifyOddsTrend(hist, currentCote, now = Date.now()) {
  if (!hist || hist.length < 2 || currentCote == null) return null
  const first = hist[0].cote
  const delta = Math.round((currentCote - first) * 10) / 10
  if (delta === 0) return null
  const direction = delta < 0 ? 'down' : 'up' // baisse = cheval joué
  const pct = (currentCote - first) / first // < 0 = baisse
  const dropPct = direction === 'down' ? -pct : 0 // ampleur de baisse, > 0
  const lastChange = hist[hist.length - 1].ts
  const spanMin = (lastChange - hist[0].ts) / 60000
  // Plus forte baisse RELATIVE observée sur un seul pas court (≤ 8 min) : la
  // signature d'un steam (l'argent tombe d'un coup, pas en biberonnant).
  let steamStep = 0
  for (let i = 1; i < hist.length; i++) {
    const drop = (hist[i - 1].cote - hist[i].cote) / hist[i - 1].cote // > 0 = baisse
    const dtMin = Math.max(0.5, (hist[i].ts - hist[i - 1].ts) / 60000)
    if (drop > 0 && dtMin <= 8 && drop > steamStep) steamStep = drop
  }
  // Steam = un pas rapide ≥ 12 %, OU une baisse globale ≥ 20 % concentrée (≤ 20 min).
  const steam = direction === 'down' && (steamStep >= 0.12 || (dropPct >= 0.20 && spanMin > 0 && spanMin <= 20))
  return {
    from: first, delta, direction, pct, dropPct, steamStep, steam,
    spanMin: Math.round(spanMin * 10) / 10,
    moving: now - lastChange < 10 * 60e3,
  }
}

// Wrapper sur l'historique en cache pour une course/partant donné.
export function oddsTrend(pmuDate, R, C, num, currentCote) {
  return classifyOddsTrend(snaps[key(pmuDate, R, C)]?.nums?.[num] || [], currentCote)
}

// === Heatmap d'évolution des cotes (« le marché qui parle ») ==================
// Construit une grille temps-aligné à partir des séries de relevés : on prend
// l'union des instants observés (au plus `maxCols` récents), et pour chaque
// partant on reporte (forward-fill) sa cote connue à chaque instant. Chaque cellule
// porte la variation RELATIVE depuis le 1er relevé du partant (deltaPct < 0 =
// baisse = argent qui arrive). Les partants sont triés par baisse totale (le plus
// joué en haut). Fonction PURE : `series` = [{ num, nom, hist:[{ts,cote}] }].
export function buildHeatmap(series, { maxCols = 24 } = {}) {
  const valid = (series || []).filter((s) => (s.hist || []).length >= 1)
  if (valid.length < 2) return null
  let times = [...new Set(valid.flatMap((s) => s.hist.map((h) => h.ts)))].sort((a, b) => a - b)
  if (times.length < 2) return null
  if (times.length > maxCols) times = times.slice(times.length - maxCols)

  const rows = valid.map((s) => {
    const hist = s.hist
    const first = hist[0].cote
    let i = 0
    const cells = times.map((ts) => {
      while (i + 1 < hist.length && hist[i + 1].ts <= ts) i++
      // Avant le 1er relevé du partant : pas de donnée (cellule vide).
      const cote = hist[0].ts <= ts ? hist[i].cote : null
      if (cote == null || first == null) return { cote, deltaPct: null }
      return { cote, deltaPct: (cote - first) / first }
    })
    const last = cells[cells.length - 1]?.cote ?? first
    return { num: s.num, nom: s.nom, first, last, totalDelta: first ? (last - first) / first : 0, cells }
  })
  // Plus grosse baisse en haut (totalDelta le plus négatif).
  rows.sort((a, b) => a.totalDelta - b.totalDelta)
  return { times, rows }
}

// Wrapper : assemble la heatmap d'une course depuis le cache, pour la liste de
// partants donnée (exclut les non-partants). Renvoie null si pas assez de relevés.
export function oddsHeatmap(pmuDate, R, C, parts) {
  const series = (parts || [])
    .filter((p) => !p.nonPartant)
    .map((p) => ({ num: p.num, nom: p.nom, hist: oddsHistory(pmuDate, R, C, p.num) }))
  return buildHeatmap(series)
}
