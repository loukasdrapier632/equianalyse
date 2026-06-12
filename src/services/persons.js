// Fiches jockey / entraîneur : résolution de nom (PMU → id Geny) et
// ventilation des participations réelles Geny par hippodrome, distance,
// terrain et poids. Aucune extrapolation : on n'agrège que ce que Geny publie.
import { genySearch } from './external.js'

// Les noms PMU sont de la forme « C. LECOEUVRE » ou « MLLE A. DUPONT » :
// on recherche d'abord le nom complet, puis le nom de famille seul.
export function nameCandidates(pmuName) {
  const clean = String(pmuName || '').replace(/\s+/g, ' ').trim()
  if (!clean) return []
  // Les initiales peuvent être composées avec tiret : « F.-H. Graffard ».
  const noInitials = clean.replace(/\b(M|MME|MLLE)\.?\s+/i, '').replace(/\b[A-ZÀ-Ü]{1,2}\.[\s-]*/g, '').trim()
  const lastWord = noInitials.split(' ').pop()
  return [...new Set([clean, noInitials, lastWord].filter((s) => s && s.length >= 2))]
}

export async function resolvePerson(kind, pmuName) {
  for (const q of nameCandidates(pmuName)) {
    const res = await genySearch(q)
    if (!res.available) continue
    const hits = (res.results || []).filter((r) => r.kind === kind)
    if (hits.length) return hits[0]
  }
  return null
}

// Participation comptabilisable : courue (rang publié ≥ 1 — Geny publie les
// rangs exacts, y compris au-delà de la 9e place) et réellement partie.
const ran = (p) => p.etat === 'PARTANT' && typeof p.rang === 'number' && p.rang > 0

export const pastRides = (perfs) =>
  (perfs || []).filter(ran).sort((a, b) => (b.date || '').localeCompare(a.date || ''))

// --- Dimensions de ventilation --------------------------------------------------

const DIST_BUCKETS = [
  [0, 1000], [1000, 1200], [1200, 1500], [1500, 1800],
  [1800, 2100], [2100, 2400], [2400, 2800], [2800, 4000], [4000, Infinity],
]

function distLabel(d) {
  if (d == null) return null
  const b = DIST_BUCKETS.find(([lo, hi]) => d >= lo && d < hi)
  if (!b) return null
  return b[1] === Infinity ? '4000m+' : `${b[0]}-${b[1]}m`
}

const POIDS_BUCKETS = [[0, 52], [52, 54], [54, 56], [56, 58], [58, 60], [60, Infinity]]

function poidsLabel(p) {
  if (p == null || p <= 0) return null
  const b = POIDS_BUCKETS.find(([lo, hi]) => p >= lo && p < hi)
  return b[1] === Infinity ? '60 kg+' : b[0] === 0 ? '< 52 kg' : `${b[0]}-${b[1]} kg`
}

export function terrainLabel(t) {
  if (!t) return null
  return t.replaceAll('_', ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase())
}

const DIMENSIONS = {
  hippodrome: (p) => p.hippodrome || null,
  distance: (p) => distLabel(p.distance),
  terrain: (p) => terrainLabel(p.terrain),
  poids: (p) => poidsLabel(p.poids),
}

// Ventile les participations courues selon une dimension.
// Renvoie [{label, courses, victoires, places3, pctV, pctP}] trié par volume.
export function perfBreakdown(perfs, dimension) {
  const keyOf = DIMENSIONS[dimension]
  if (!keyOf) throw new Error(`dimension inconnue : ${dimension}`)
  const acc = new Map()
  for (const p of (perfs || []).filter(ran)) {
    const label = keyOf(p)
    if (label == null) continue
    const e = acc.get(label) || { label, courses: 0, victoires: 0, places3: 0 }
    e.courses++
    if (p.rang === 1) e.victoires++
    if (p.rang <= 3) e.places3++
    acc.set(label, e)
  }
  const rows = [...acc.values()].map((e) => ({
    ...e,
    pctV: Math.round((e.victoires / e.courses) * 100),
    pctP: Math.round((e.places3 / e.courses) * 100),
  }))
  // Hippodromes : tri par volume ; tranches numériques : tri par borne basse.
  if (dimension === 'hippodrome') return rows.sort((a, b) => b.courses - a.courses)
  return rows.sort((a, b) => parseFloat(a.label.replace('<', '')) - parseFloat(b.label.replace('<', '')))
}

// Période réellement couverte par les participations courues (affichage honnête).
export function perfWindow(perfs) {
  const dates = (perfs || []).filter(ran).map((p) => p.date).filter(Boolean).sort()
  if (!dates.length) return null
  return { from: dates[0], to: dates[dates.length - 1], n: dates.length }
}
