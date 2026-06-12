// Suivi du mouvement des cotes (réelles PMU). On mémorise des instantanés
// par course pour afficher delta + flèche + "en mouvement" (< 10 min).
import { loadUser, saveUser } from './storage.js'

let snaps = loadUser('odds', {}) // { "date-R-C": { nums: { num: [{ts, cote}] } } }

const key = (d, R, C) => `${d}-R${R}C${C}`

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
