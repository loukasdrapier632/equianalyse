// Clients des sources statistiques externes (via scrapers du serveur).
// Contrat : { available: boolean, ... }. Si available=false, l'UI MASQUE la
// section avec un message — on n'invente jamais de données.
import { cacheGet, cacheSet, TTL } from './cache.js'

async function getJson(path, cacheKey, ttl) {
  const hit = cacheGet(cacheKey)
  if (hit) return hit
  try {
    const res = await fetch(path)
    if (!res.ok) throw new Error('HTTP ' + res.status)
    const data = await res.json()
    // Ne mettre en cache que les réponses utiles ; les échecs se retentent.
    if (data.available) cacheSet(cacheKey, data, ttl)
    return data
  } catch (e) {
    return { available: false, reason: String(e.message || e) }
  }
}

// Données Turf BZH (ELO + IA) pour une course précise.
export const bzhCourse = (pmuDate, R, C) =>
  getJson(`/api/bzh/course/${pmuDate}/R${R}C${C}`, `bzh1:${pmuDate}:R${R}C${C}`, TTL.BZH)

// Toutes les entrées BZH déjà en cache (pour le classement ELO du jour).
export function bzhCached(pmuDate) {
  const out = []
  for (const key of Object.keys(localStorage)) {
    if (!key.startsWith(`ea2:bzh1:${pmuDate}:`)) continue
    try {
      const { v } = JSON.parse(localStorage.getItem(key))
      if (v?.available) out.push({ rc: key.split(':').pop(), ...v })
    } catch { /* entrée corrompue, ignorée */ }
  }
  return out
}

export const turfoStats = (kind, name) =>
  getJson(`/api/turfostats/${kind}/${encodeURIComponent(name)}`, `tos:${kind}:${name}`, TTL.TURFOSTATS)

// TurfData (api.turfdata.fr) : liste des hippodromes + stats de corde.
export const turfdataHippodromes = () =>
  getJson('/api/turfdata/hippodromes', 'td2:hippodromes', TTL.TURFDATA)

export const turfdataCordes = (path) =>
  getJson(`/api/turfdata/cordes/${encodeURIComponent(path)}`, `td2:cordes:${path}`, TTL.TURFDATA)

// Geny.com : recherche de personnes + fiche jockey/entraîneur.
export const genySearch = (q) =>
  getJson(`/api/geny/search?q=${encodeURIComponent(q)}`, `geny:search:${q.toLowerCase()}`, TTL.GENY)

export const genyFiche = (kind, id) =>
  getJson(`/api/geny/fiche/${kind}/${id}`, `geny:fiche:${kind}:${id}`, TTL.GENY)

export const genyJockeyListes = (id) =>
  getJson(`/api/geny/jockey/${id}/listes`, `geny:listes:${id}`, TTL.GENY)

// Média : actualités & pronostics presse (Equidia).
export const mediaEquidia = () =>
  getJson('/api/media/equidia', 'media:equidia', TTL.MEDIA)
