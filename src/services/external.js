// Clients des sources statistiques externes (via scrapers du serveur).
// Contrat : { available: boolean, ... }. Si available=false, l'UI MASQUE la
// section avec un message — on n'invente jamais de données.
import { cacheGet, cacheSet, TTL } from './cache.js'
import { pmuToIso } from '../utils/dates.js'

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

// Notes « Avant course » Equidia (analysis_horse par cheval) pour une course.
// Mapping R/C identique à PMU ; ne couvre que les courses éditorialisées.
export const equidiaNotes = (pmuDate, R, C) =>
  getJson(`/api/equidia/notes/${pmuToIso(pmuDate)}/${R}/${C}`, `eqnotes:${pmuDate}:R${R}C${C}`, TTL.MEDIA)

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

// TurfOStats — données de COURSE (galop) : Prono IA, indice Keyrace, cote estimée
// ePMU (= cote « juste » selon leur modèle). pmuDate au format JJMMAAAA.
export const turfostatsCourse = (pmuDate, hippodrome, C) => {
  const iso = `${pmuDate.slice(4, 8)}-${pmuDate.slice(2, 4)}-${pmuDate.slice(0, 2)}`
  const q = `date=${iso}&hippodrome=${encodeURIComponent(hippodrome)}&c=${C}`
  return getJson(`/api/turfostats/course?${q}`, `tos-c:${iso}:${hippodrome}:${C}`, TTL.TURFOSTATS_COURSE)
}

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

// Média : actualités & pronostics presse (plusieurs sources scrapées en réel).
export const mediaEquidia = () =>
  getJson('/api/media/equidia', 'media:equidia', TTL.MEDIA)

export const mediaParisTurf = () =>
  getJson('/api/media/paris-turf', 'media:paristurf', TTL.MEDIA)

export const mediaAttheraces = () =>
  getJson('/api/media/attheraces', 'media:attheraces', TTL.MEDIA)

// France Galop — classements « Hommes & Chevaux » (propriétaires, éleveurs,
// cravache d'or, étalons, chevaux). Authentifié côté serveur ; available:false
// si la session FG n'est pas configurée/valide -> section masquée proprement.
export const fgClassement = (type, annee) =>
  getJson(`/api/fg/classement/${type}${annee ? `?annee=${annee}` : ''}`, `fgclt:${type}:${annee || 'def'}`, TTL.FG_CLASSEMENT)

// Rapport de Tracking France Galop (sectionnels McLloyd, PDF) pour une course.
// code = codeHippodrome PMU (ex. CHA) ; c = n° de course. Disponible uniquement
// après la course et sur les hippodromes Premium équipés (sinon available=false).
export async function trackingReport(pmuDate, code, c) {
  if (!pmuDate || !code || c == null) return { available: false }
  const d = `${pmuDate.slice(4, 8)}${pmuDate.slice(2, 4)}${pmuDate.slice(0, 2)}` // JJMMAAAA -> AAAAMMJJ
  const q = `d=${d}&code=${encodeURIComponent(code)}&c=${c}`
  const res = await getJson(`/api/tracking?check=1&${q}`, `track:${d}:${code}:${c}`, TTL.BZH)
  return res.available ? { available: true, url: `/api/tracking?${q}` } : { available: false }
}

// Sectionnels McLloyd PARSÉS (vitesse de fin par cheval, flag « à racheter »).
// Renvoie { available, course, runners:[{num,cheval,jockey,rang,vitesseMax,
// derniers600m(Sec),finishSpeedRank,finishSpeedGain,closer,topSpeed,...}], closers }.
export async function trackingData(pmuDate, code, c) {
  if (!pmuDate || !code || c == null) return { available: false }
  const d = `${pmuDate.slice(4, 8)}${pmuDate.slice(2, 4)}${pmuDate.slice(0, 2)}` // JJMMAAAA -> AAAAMMJJ
  const q = `d=${d}&code=${encodeURIComponent(code)}&c=${c}`
  return getJson(`/api/tracking/data?${q}`, `trackdata:${d}:${code}:${c}`, TTL.BZH)
}
