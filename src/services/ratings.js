// Notation des courses : étoiles 1-5, commentaire, indicateurs qualité.
import { loadUser, saveUser } from './storage.js'

let ratings = loadUser('ratings', {}) // { "10062026-R1C3": {...} }
const listeners = new Set()

function persist() {
  saveUser('ratings', ratings)
  listeners.forEach((fn) => fn())
}

export function onRatingsChange(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

// Recharge depuis localStorage (après une sync Supabase) et notifie les abonnés.
export function reloadRatings() {
  ratings = loadUser('ratings', {})
  listeners.forEach((fn) => fn())
}

export const raceKey = (pmuDate, R, C) => `${pmuDate}-R${R}C${C}`

export function getRating(pmuDate, R, C) {
  return ratings[raceKey(pmuDate, R, C)] || null
}

export function setRating(pmuDate, R, C, patch) {
  const k = raceKey(pmuDate, R, C)
  ratings[k] = { ...(ratings[k] || {}), ...patch, pmuDate, R, C, updatedAt: new Date().toISOString() }
  persist()
}

export function deleteRating(pmuDate, R, C) {
  delete ratings[raceKey(pmuDate, R, C)]
  persist()
}

export function allRatings() {
  return Object.values(ratings).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))
}

// Une note de course est-elle « renseignée » ? (étoiles, qualité ou commentaire)
export function ratingFilled(r) {
  return !!r && (!!r.stars || !!r.qualite || !!(r.comment && r.comment.trim()))
}

// Notes de course concernant un cheval donné, pour les afficher sur sa fiche.
// Lien établi de deux façons complémentaires : (1) les partants mémorisés dans la
// note au moment de la saisie (fiable, prospectif) ; (2) les ids de courses déjà
// connues du cheval (coursesConnues, même format de clé) pour couvrir les notes
// antérieures à cette fonctionnalité. Ne renvoie que les notes réellement remplies.
export function ratingsForHorse(nom, knownCourseIds = []) {
  const target = (nom || '').toUpperCase().trim()
  if (!target) return []
  const knownSet = new Set(knownCourseIds)
  return allRatings().filter((r) => {
    if (!ratingFilled(r)) return false
    const inPartants = Array.isArray(r.partants) && r.partants.some((p) => (p || '').toUpperCase().trim() === target)
    const inKnown = knownSet.has(raceKey(r.pmuDate, r.R, r.C))
    return inPartants || inKnown
  })
}

export function ratingsCsv() {
  const rows = [['Date', 'Réunion', 'Course', 'Hippodrome', 'Étoiles', 'Qualité', 'Terrain adapté', 'Favoris respectés', 'Commentaire']]
  for (const r of allRatings()) {
    rows.push([r.pmuDate, `R${r.R}`, `C${r.C}`, r.hippodrome || '', r.stars || '', r.qualite || '', r.terrainAdapte ? 'oui' : 'non', r.favorisRespectes ? 'oui' : 'non', r.comment || ''])
  }
  return rows
}
