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

// Normalise un nom pour comparaison robuste (sans accents, casse, ponctuation).
function normName(s) {
  return String(s || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z\s&-]/g, ' ').replace(/\s+/g, ' ').trim()
}

// Décompose un nom PMU (« G.MOSSE (S) », « C.SOUMILLON », « MLLE A. DUPONT »,
// « F.-H. Graffard », « CLEMENT & HERMANS (S) ») en { initial, lastname, full }.
// On retire les suffixes entre parenthèses (ex. « (S) ») et les civilités.
export function parsePmuName(pmuName) {
  const s = String(pmuName || '')
    .replace(/\([^)]*\)/g, ' ')              // (S), (P)…
    .replace(/\b(MME|MLLE|MR)\b\.?/gi, ' ')  // civilités (M. = initiale, pas Monsieur)
    .replace(/\s+/g, ' ').trim()
  const initialMatch = s.match(/^([A-Za-zÀ-Ü])\./)
  const initial = initialMatch ? initialMatch[1] : null
  // Retire les initiales en tête (X. , X.- , X. Y.) ; le reste = prénom?/nom.
  const rest = s.replace(/^([A-Za-zÀ-Ü]\.[-\s]*)+/, '').trim() || s
  const tokens = rest.split(/\s+/).filter((t) => t && t !== '&')
  const lastname = tokens.length ? tokens[tokens.length - 1] : rest
  return { initial, lastname, full: rest }
}

// Résout un nom PMU en LISTE de candidats Geny, classés. On exige une
// correspondance EXACTE du nom de famille (la recherche Geny est phonétique et
// renvoie des quasi-homonymes : Mottier→Rottier/Cottier/Mortier…), l'initiale
// concordante passant en tête. En l'absence de candidat du bon métier, on tente
// l'autre métier (Geny réutilise le même id pour jockey et entraîneur).
export async function resolveCandidates(kind, pmuName) {
  const { initial, lastname, full } = parsePmuName(pmuName)
  const queries = [...new Set([lastname, full].filter((q) => q && q.length >= 2))]
  const targetLast = normName(lastname)
  const targetInit = initial ? normName(initial) : null
  const seen = new Set()
  const sameKind = []
  const otherKind = []
  for (const q of queries) {
    const res = await genySearch(q)
    if (!res?.available) continue
    for (const r of res.results || []) {
      const dedupe = `${r.kind}:${r.id}`
      if (seen.has(dedupe)) continue
      seen.add(dedupe)
      const tokens = normName(r.nom).split(' ')
      if (tokens[tokens.length - 1] !== targetLast) continue // refuse les approximations
      const initOk = !!targetInit && normName(r.nom)[0] === targetInit
      ;(r.kind === kind ? sameKind : otherKind).push({ id: r.id, nom: r.nom, kind: r.kind, initOk })
    }
  }
  const rank = (arr) => arr.sort((a, b) => (b.initOk ? 1 : 0) - (a.initOk ? 1 : 0))
  return [...rank(sameKind), ...rank(otherKind)]
}

export async function resolvePerson(kind, pmuName) {
  return (await resolveCandidates(kind, pmuName))[0] || null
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
  annee: (p) => (p.date ? String(p.date).slice(0, 4) : null),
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
  // Hippodromes : tri par volume ; années : plus récentes d'abord ;
  // tranches numériques : tri par borne basse.
  if (dimension === 'hippodrome') return rows.sort((a, b) => b.courses - a.courses)
  if (dimension === 'annee') return rows.sort((a, b) => b.label.localeCompare(a.label))
  return rows.sort((a, b) => parseFloat(a.label.replace('<', '')) - parseFloat(b.label.replace('<', '')))
}

// Tableau croisé hippodrome × année (façon tableaux de réussite Turfomania).
// Réservé à l'historique profond (index PMU) où la date couvre plusieurs saisons.
// Renvoie { years:[asc], rows:[{hippodrome, byYear:{annee:{courses,victoires,places3,pctV,pctP}}}],
//           totals:{annee:{...}} }. Hippodromes triés alphabétiquement (FR).
export function perfPivot(perfs) {
  const pct = (n, d) => (d ? Math.round((n / d) * 100) : 0)
  const blank = () => ({ courses: 0, victoires: 0, places3: 0 })
  const bump = (e, p) => { e.courses++; if (p.rang === 1) e.victoires++; if (p.rang <= 3) e.places3++ }
  const withPct = (e) => ({ ...e, pctV: pct(e.victoires, e.courses), pctP: pct(e.places3, e.courses) })

  const years = new Set()
  const byHippo = new Map() // hippodrome -> Map(annee -> agg)
  const totals = new Map()  // annee -> agg (tous hippodromes)
  for (const p of (perfs || []).filter(ran)) {
    const hippo = p.hippodrome
    const year = p.date ? String(p.date).slice(0, 4) : null
    if (!hippo || !year) continue
    years.add(year)
    let row = byHippo.get(hippo)
    if (!row) { row = new Map(); byHippo.set(hippo, row) }
    const cell = row.get(year) || blank(); bump(cell, p); row.set(year, cell)
    const tot = totals.get(year) || blank(); bump(tot, p); totals.set(year, tot)
  }
  const rows = [...byHippo.entries()]
    .map(([hippodrome, row]) => ({
      hippodrome,
      byYear: Object.fromEntries([...row.entries()].map(([y, e]) => [y, withPct(e)])),
    }))
    .sort((a, b) => a.hippodrome.localeCompare(b.hippodrome, 'fr'))
  return {
    years: [...years].sort(),
    rows,
    totals: Object.fromEntries([...totals.entries()].map(([y, e]) => [y, withPct(e)])),
  }
}

// Écart courant : nombre de courses courues depuis la dernière victoire et le
// dernier podium. `perfs` peut être dans n'importe quel ordre, on trie par date
// décroissante. Renvoie null si jamais gagné/placé (ou aucune course).
export function currentGaps(perfs) {
  const ran_ = (perfs || []).filter(ran).sort((a, b) => (b.date || '').localeCompare(a.date || ''))
  if (!ran_.length) return null
  const idxWin = ran_.findIndex((p) => p.rang === 1)
  const idxPod = ran_.findIndex((p) => p.rang <= 3)
  return {
    sinceWin: idxWin < 0 ? null : idxWin,
    sincePodium: idxPod < 0 ? null : idxPod,
  }
}

// Période réellement couverte par les participations courues (affichage honnête).
export function perfWindow(perfs) {
  const dates = (perfs || []).filter(ran).map((p) => p.date).filter(Boolean).sort()
  if (!dates.length) return null
  return { from: dates[0], to: dates[dates.length - 1], n: dates.length }
}
