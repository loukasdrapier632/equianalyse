// « Papier » : feuille de pronostics personnelle, par course. L'utilisateur y note
// sa sélection (ordre des chevaux) et PRÉVOIT son pari (type + mise + confiance +
// commentaire) AVANT la course. Complémentaire des notations (qualité de course)
// et du Journal (paris fictifs réglés sur les rapports réels). Stockage perso via
// l'adapter storage.js (localStorage + Supabase). Aucune donnée inventée.
import { loadUser, saveUser } from './storage.js'

let papers = loadUser('papier', {}) // { "10062026-R1C3": { picks:[...], betType, stake, ... } }
const listeners = new Set()

function persist() {
  saveUser('papier', papers)
  listeners.forEach((fn) => fn())
}

export function onPapierChange(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

// Recharge depuis localStorage (après une sync Supabase) et notifie les abonnés.
export function reloadPapier() {
  papers = loadUser('papier', {})
  listeners.forEach((fn) => fn())
}

const key = (pmuDate, R, C) => `${pmuDate}-R${R}C${C}`

export function getPaper(pmuDate, R, C) {
  return papers[key(pmuDate, R, C)] || null
}

export function setPaper(pmuDate, R, C, patch) {
  const k = key(pmuDate, R, C)
  papers[k] = { picks: [], ...(papers[k] || {}), ...patch, pmuDate, R, C, updatedAt: new Date().toISOString() }
  persist()
}

export function deletePaper(pmuDate, R, C) {
  delete papers[key(pmuDate, R, C)]
  persist()
}

// Pronos d'une date donnée (pour le récap du jour).
export function papersForDate(pmuDate) {
  return Object.values(papers).filter((p) => p.pmuDate === pmuDate)
}

// Tous les pronos, du plus récemment modifié au plus ancien.
export function allPapers() {
  return Object.values(papers).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))
}

// Un prono est « renseigné » dès qu'il y a une sélection ou un pari prévu.
export function paperFilled(p) {
  return !!p && ((p.picks && p.picks.length > 0) || !!p.betType || (p.stake || 0) > 0 || !!p.comment)
}
