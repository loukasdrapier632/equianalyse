// Suivi des chevaux favoris + notes personnelles horodatées.
import { loadUser, saveUser } from './storage.js'

let wl = loadUser('watchlist', {}) // { NOM: { addedAt, notes: [{id, ts, text}] } }
const listeners = new Set()

function persist() {
  saveUser('watchlist', wl)
  listeners.forEach((fn) => fn())
}

export function onWatchlistChange(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

// Recharge depuis localStorage (après une sync Supabase) et notifie les abonnés.
export function reloadWatchlist() {
  wl = loadUser('watchlist', {})
  listeners.forEach((fn) => fn())
}

const K = (nom) => (nom || '').toUpperCase().trim()

export function isFollowed(nom) {
  return !!wl[K(nom)]
}

export function toggleFollow(nom) {
  const k = K(nom)
  if (!k) return
  if (wl[k]) delete wl[k]
  else wl[k] = { nom: nom.trim(), addedAt: new Date().toISOString(), notes: [] }
  persist()
}

export function followedHorses() {
  return Object.values(wl)
}

export function getNotes(nom) {
  return wl[K(nom)]?.notes || []
}

export function addNote(nom, text) {
  const k = K(nom)
  if (!wl[k]) wl[k] = { nom: nom.trim(), addedAt: new Date().toISOString(), notes: [] }
  wl[k].notes.unshift({ id: crypto.randomUUID(), ts: new Date().toISOString(), text })
  persist()
}

export function editNote(nom, id, text) {
  const n = wl[K(nom)]?.notes.find((x) => x.id === id)
  if (n) { n.text = text; n.edited = new Date().toISOString(); persist() }
}

export function deleteNote(nom, id) {
  const e = wl[K(nom)]
  if (!e) return
  e.notes = e.notes.filter((x) => x.id !== id)
  persist()
}
