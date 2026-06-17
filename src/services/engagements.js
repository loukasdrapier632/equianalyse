// Engagements à venir des chevaux suivis : interroge l'index serveur
// /api/engagements/:date (scan PMU throttlé + caché). À la demande (c'est lourd la
// 1re fois côté serveur). Cache client 3h pour survivre à l'endormissement de Render.
import { cacheGet, cacheSet } from './cache.js'
import { toPmuDate } from '../utils/dates.js'

const DAY = 864e5
const K = (n) => (n || '').toUpperCase().trim()

// Petit hash stable pour la clé de cache (dépend de la liste de noms demandée).
function hash(s) {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return (h >>> 0).toString(36)
}

async function fetchDay(date, names) {
  const key = `engag:v2:${date}:${hash([...names].sort().join('|'))}`
  const hit = cacheGet(key)
  if (hit) return hit
  try {
    const res = await fetch(`/api/engagements/${date}?names=${encodeURIComponent(names.join(','))}`)
    if (!res.ok) return { index: {} }
    const data = await res.json()
    cacheSet(key, data, 3 * 3600e3)
    return data
  } catch {
    return { index: {} }
  }
}

// Cherche, sur `days` jours (aujourd'hui inclus), les engagements des `names`.
// onProgress(jour, total) pour l'UI. Renvoie
// { NOM: [{date, R, C, hippodrome, heure, discipline, libelle, partants, statut, num, jockey, entraineur, casaque}] }
// trié chronologiquement. Toutes les courses du jour sont incluses (y compris déjà
// courues) : le panneau « suivis » affiche aussi les arrivées + un bouton Résultats.
export async function findUpcomingEngagements(names, days = 3, onProgress) {
  const want = [...new Set((names || []).map(K).filter(Boolean))]
  if (!want.size) return {}
  const result = {}
  const now = Date.now()
  for (let off = 0; off < days; off++) {
    const date = toPmuDate(new Date(now + off * DAY))
    onProgress?.(off + 1, days)
    const { index = {} } = await fetchDay(date, want)
    for (const nom of Object.keys(index)) {
      for (const e of index[nom]) {
        ;(result[nom] ||= []).push({ ...e, date })
      }
    }
  }
  return result
}

// Engagements à venir DÉCLARÉS d'un cheval, depuis France Galop (galop uniquement).
// 1 seule requête (la fiche cheval FG embarque le tableau) → léger, auto-chargeable.
// annee (naissance) / sexe servent à désambiguïser les homonymes. Cache client 3 h.
// Renvoie { available, found, fgNom, engagements:[{date, hippodrome, prix, prixUrl,
// statut, clotSuiv1, clotSuiv2, dateClot, monte}] } ou { available:false } si KO.
export async function fgHorseEngagements(nom, { annee, sexe } = {}) {
  const clean = (nom || '').trim()
  if (clean.length < 2) return { available: false }
  const key = `fgeng:${clean.toUpperCase()}:${annee || ''}:${sexe || ''}`
  const hit = cacheGet(key)
  if (hit) return hit
  try {
    const qs = new URLSearchParams({ nom: clean })
    if (annee) qs.set('annee', annee)
    if (sexe) qs.set('sexe', sexe)
    const res = await fetch(`/api/fg/engagements?${qs.toString()}`)
    if (!res.ok) return { available: false }
    const data = await res.json()
    if (data.available) cacheSet(key, data, 3 * 3600e3)
    return data
  } catch {
    return { available: false }
  }
}
