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
