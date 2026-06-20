// Couche service « courses & engagements France Galop » : interroge les routes
// /api/fg/* (programme à venir + chevaux engagés + courses de groupe). FG publie
// la semaine à venir AVANT le PMU : sert au repli « jours suivants » du programme
// Plat IA et à l'onglet « Engagements ». Cache client (cache.js) pour survivre à
// l'endormissement de Render et éviter de re-scraper FG à chaque navigation.
import { cacheGet, cacheSet } from './cache.js'

async function call(path) {
  const res = await fetch(path)
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`)
  return data
}

// Renvoie le résultat caché s'il existe, sinon appelle et met en cache `ttl` ms.
async function cached(key, ttl, fn) {
  const hit = cacheGet(key)
  if (hit) return hit
  const data = await fn()
  if (data?.available) cacheSet(key, data, ttl)
  return data
}

// Réunions de plat à venir d'un jour (ISO AAAA-MM-JJ).
export const fgJour = (date) => cached(`fg:jour:${date}`, 60 * 60e3, () => call(`/api/fg/jour/${date}`))

// Courses d'une réunion FG (path = /fr/courses/reunion/…).
export const fgReunion = (path) =>
  cached(`fg:reu:${path}`, 30 * 60e3, () => call(`/api/fg/reunion?path=${encodeURIComponent(path)}`))

// Chevaux engagés d'une course FG (path = /fr/course/detail/…).
export const fgCourse = (path) =>
  cached(`fg:crs:${path}`, 10 * 60e3, () => call(`/api/fg/course?path=${encodeURIComponent(path)}`))

// Courses de groupe & listed de plat (Pattern & Listed), toute la saison.
export const fgGroupes = () => cached('fg:groupes', 3 * 3600e3, () => call('/api/fg/groupes'))
