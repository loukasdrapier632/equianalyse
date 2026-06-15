// Base mémorielle locale de tous les chevaux rencontrés (alimentée par les
// vraies données PMU au fil de la navigation). Jamais purgée pour les suivis.
import { loadUser, saveUser } from './storage.js'

let db = loadUser('horsesDB', {})
const listeners = new Set()

function persist() {
  saveUser('horsesDB', db)
  listeners.forEach((fn) => fn())
}

export function onDbChange(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

// Recharge depuis localStorage (après une sync Supabase) et notifie les abonnés.
export function reloadHorsesDB() {
  db = loadUser('horsesDB', {})
  listeners.forEach((fn) => fn())
}

export function getHorse(nom) {
  return db[(nom || '').toUpperCase().trim()] || null
}

export function allHorses() {
  return Object.values(db)
}

export function horseCount() {
  return Object.keys(db).length
}

// Fusionne des infos réelles dans la fiche mémoire d'un cheval.
export function upsertHorse(nom, patch) {
  const key = (nom || '').toUpperCase().trim()
  if (!key) return
  const prev = db[key] || { nom: nom.trim(), coursesConnues: [] }
  db[key] = { ...prev, ...patch, nom: prev.nom || nom.trim(), derniereVue: new Date().toISOString().slice(0, 10) }
  persist()
}

// Indexe tous les partants d'une course du jour.
export function indexParticipants(parts, ctx) {
  for (const p of parts) {
    const key = (p.nom || '').toUpperCase().trim()
    if (!key) continue
    const prev = db[key] || { nom: p.nom, coursesConnues: [] }
    db[key] = {
      ...prev,
      age: p.age ?? prev.age,
      sexe: p.sexe || prev.sexe,
      entraineur: p.entraineur !== '—' ? p.entraineur : prev.entraineur,
      jockey: p.jockey !== '—' ? p.jockey : prev.jockey,
      derniereVue: new Date().toISOString().slice(0, 10),
      prochaineCourse: ctx?.future ? { date: ctx.pmuDate, R: ctx.R, C: ctx.C, hippodrome: ctx.hippodrome, heure: ctx.heure } : prev.prochaineCourse,
      perfCtx: { pmuDate: ctx.pmuDate, R: ctx.R, C: ctx.C },
    }
  }
  persist()
}

// Indexe un résultat (ordreArrivee croisé avec les partants).
export function indexResult(parts, arrivee, ctx) {
  for (const a of arrivee) {
    const p = parts.find((x) => x.num === a.num)
    if (!p) continue
    const key = (p.nom || '').toUpperCase().trim()
    const prev = db[key] || { nom: p.nom, coursesConnues: [] }
    const cid = `${ctx.pmuDate}-R${ctx.R}C${ctx.C}`
    const courses = (prev.coursesConnues || []).filter((c) => c.id !== cid)
    courses.unshift({ id: cid, date: ctx.pmuDate, hippodrome: ctx.hippodrome, position: a.position })
    db[key] = {
      ...prev,
      dernierePosition: a.position,
      prochaineCourse: prev.prochaineCourse?.date === ctx.pmuDate && prev.prochaineCourse?.R === ctx.R && prev.prochaineCourse?.C === ctx.C ? null : prev.prochaineCourse,
      coursesConnues: courses.slice(0, 50),
    }
  }
  persist()
}

// Chevaux connus dont CE cheval est un parent (généalogie inversée), déduits des
// pedigrees réels PMU déjà indexés (mem.identity.pere / mere / pereMere).
export function getDescendants(nom) {
  const target = (nom || '').toUpperCase().trim()
  if (!target) return []
  const norm = (s) => (s || '').toUpperCase().trim()
  const out = []
  for (const e of Object.values(db)) {
    const id = e.identity
    if (!id) continue
    let relation = null
    if (norm(id.pere) === target) relation = 'père'
    else if (norm(id.mere) === target) relation = 'mère'
    else if (norm(id.pereMere) === target) relation = 'père de la mère'
    if (relation) out.push({ ...e, relation })
  }
  return out
}

// Recherche par préfixe/contenu pour l'autocomplétion.
export function searchHorses(q, limit = 12) {
  const needle = (q || '').toUpperCase().trim()
  if (needle.length < 2) return []
  const starts = []
  const contains = []
  for (const [key, h] of Object.entries(db)) {
    if (key.startsWith(needle)) starts.push(h)
    else if (key.includes(needle)) contains.push(h)
    if (starts.length >= limit) break
  }
  return [...starts, ...contains].slice(0, limit)
}
