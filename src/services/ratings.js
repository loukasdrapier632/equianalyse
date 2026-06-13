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

export function ratingsCsv() {
  const rows = [['Date', 'Réunion', 'Course', 'Hippodrome', 'Étoiles', 'Qualité', 'Terrain adapté', 'Favoris respectés', 'Commentaire']]
  for (const r of allRatings()) {
    rows.push([r.pmuDate, `R${r.R}`, `C${r.C}`, r.hippodrome || '', r.stars || '', r.qualite || '', r.terrainAdapte ? 'oui' : 'non', r.favorisRespectes ? 'oui' : 'non', r.comment || ''])
  }
  return rows
}
