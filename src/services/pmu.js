// Couche service PMU Turfinfo — via notre serveur (/api/pmu), JAMAIS de mock.
// En cas d'échec réseau : on renvoie null/[] et l'UI affiche un message clair.
import { cacheGet, cacheSet, TTL } from './cache.js'

export const apiState = { online: true, lastError: null }

async function fetchJson(path, { allow404 = false } = {}) {
  try {
    const res = await fetch(`/api/pmu/${path}`, { headers: { Accept: 'application/json' } })
    if (res.status === 404) {
      if (allow404) return null
      throw new Error('404')
    }
    if (!res.ok) throw new Error('HTTP ' + res.status)
    apiState.online = true
    return await res.json()
  } catch (e) {
    if (String(e.message) !== '404') {
      apiState.online = false
      apiState.lastError = String(e.message || e)
    }
    throw e
  }
}

async function cached(key, ttl, fn) {
  const hit = cacheGet(key)
  if (hit) return hit
  const data = await fn()
  if (data) cacheSet(key, data, ttl)
  return data
}

// --- Endpoints ----------------------------------------------------------------

export function getProgramme(pmuDate, { fresh = false } = {}) {
  const key = `prog:${pmuDate}`
  if (fresh) return fetchJson(`offline/programme/${pmuDate}`).then((d) => (cacheSet(key, d, TTL.PROGRAMME), d))
  return cached(key, TTL.PROGRAMME, () => fetchJson(`offline/programme/${pmuDate}`))
}

export function getCourse(pmuDate, R, C) {
  return fetchJson(`offline/programme/${pmuDate}/R${R}/C${C}`, { allow404: true }).catch(() => null)
}

export function getParticipants(pmuDate, R, C, { fresh = false } = {}) {
  const key = `part:${pmuDate}:R${R}C${C}`
  if (fresh) {
    return fetchJson(`offline/programme/${pmuDate}/R${R}/C${C}/participants`)
      .then((d) => (cacheSet(key, d, TTL.PROGRAMME), d))
      .catch(() => cacheGet(key))
  }
  return cached(key, TTL.PROGRAMME, () =>
    fetchJson(`offline/programme/${pmuDate}/R${R}/C${C}/participants`)
  ).catch(() => null)
}

export function getPerformances(pmuDate, R, C) {
  return cached(`perf:${pmuDate}:R${R}C${C}`, TTL.RESULTS, () =>
    fetchJson(`online/programme/${pmuDate}/R${R}/C${C}/performances-detaillees/pretty`)
  ).catch(() => null)
}

// L'endpoint dédié /ordreArrivee renvoie 400 : l'arrivée officielle est
// embarquée dans le détail de course une fois celle-ci terminée.
export function getOrdreArrivee(pmuDate, R, C) {
  return cached(`arr:${pmuDate}:R${R}C${C}`, TTL.RESULTS, async () => {
    const c = await fetchJson(`offline/programme/${pmuDate}/R${R}/C${C}`, { allow404: true })
    if (!c?.ordreArrivee?.length) throw new Error('arrivée non publiée') // ne pas cacher le vide
    return { ordreArrivee: c.ordreArrivee, isArriveeDefinitive: c.isArriveeDefinitive }
  }).catch(() => null)
}

export function getRapports(pmuDate, R, C) {
  return cached(`rap:${pmuDate}:R${R}C${C}`, TTL.RESULTS, () =>
    fetchJson(`offline/programme/${pmuDate}/R${R}/C${C}/rapports-definitifs?specialisation=INTERNET`, { allow404: true })
  ).catch(() => null)
}

// --- Normalisation ------------------------------------------------------------
// Piège connu : l'API PMU renvoie hippodrome/robe/pays parfois en OBJET.

export function lbl(x) {
  if (x == null) return ''
  if (typeof x === 'string') return x
  return x.libelleCourt || x.libelle || x.libelleLong || x.code || ''
}

const DISCIPLINE_LABELS = {
  ATTELE: 'Trot attelé', MONTE: 'Trot monté', PLAT: 'Plat',
  HAIES: 'Haies', STEEPLE: 'Steeple-chase', STEEPLECHASE: 'Steeple-chase',
  CROSS: 'Cross', OBSTACLE: 'Obstacle',
}

export function disciplineLabel(d) {
  return DISCIPLINE_LABELS[(d || '').toUpperCase()] || d || '—'
}

export const isGalop = (d) =>
  ['PLAT', 'HAIES', 'STEEPLE', 'STEEPLECHASE', 'CROSS', 'OBSTACLE'].includes((d || '').toUpperCase())

// Aplatit le programme en réunions + liste de courses normalisées.
export function flattenProgramme(prog) {
  const reunions = prog?.programme?.reunions || []
  const courses = []
  for (const r of reunions) {
    const hippo = lbl(r.hippodrome) || '—'
    for (const c of r.courses || []) {
      courses.push({
        ...c,
        hippodrome: lbl(c.hippodrome) || hippo,
        disciplineLabel: disciplineLabel(c.discipline),
        R: r.numOfficiel,
        C: c.numOrdre,
        id: `R${r.numOfficiel}C${c.numOrdre}`,
        pays: lbl(r.pays),
      })
    }
  }
  return { reunions, courses }
}

// Normalise un partant (champs hétérogènes trot/galop).
export function normParticipant(p) {
  const direct = p.dernierRapportDirect?.rapport ?? null
  const ref = p.dernierRapportReference?.rapport ?? null
  return {
    num: p.numPmu ?? p.numero,
    nom: p.nom,
    age: p.age ?? null,
    sexe: p.sexe || '',
    jockey: p.driver || p.jockey || '—',
    entraineur: p.entraineur || '—',
    proprietaire: p.proprietaire || '—',
    poids: p.handicapPoids != null ? p.handicapPoids / 10 : (p.poidsConditionMonte != null ? p.poidsConditionMonte / 10 : null),
    corde: p.placeCorde ?? p.corde ?? null,
    cote: direct ?? ref,
    coteRef: ref,
    musique: p.musique || '',
    robe: lbl(p.robe),
    statut: p.statut || '',
    nonPartant: p.statut === 'NON_PARTANT',
  }
}

// Ordre d'arrivée PMU ([[1],[5],...] ou [{numPmu}…]) -> [{position, num}].
export function parseArrivee(data) {
  const arr = data?.ordreArrivee || []
  return arr.map((cell, idx) => {
    const num = Array.isArray(cell) ? cell[0] : (cell?.numPmu ?? cell)
    return { position: idx + 1, num }
  })
}

// Écart enum PMU -> libellé FR.
export function parseEcart(known) {
  if (!known) return ''
  const named = {
    DEAD_HEAT: 'Dead-heat', MEME_TEMPS: 'Même temps',
    NEZ: 'Nez', COURTE_TETE: 'Courte tête', TETE: 'Tête', ENCOLURE: 'Encolure',
    COURTE_ENCOLURE: 'Courte encolure',
    DEMI_LONGUEUR: '½ L', TROIS_QUARTS_DE_LONGUEUR: '¾ L',
    UNE_LONGUEUR: '1 L', CINQ_QUARTS_DE_LONGUEUR: '1 L ¼', TROIS_DEMI_LONGUEUR: '1 L ½',
    DISTANCE: 'Distance', LOINTAIN: 'Loin',
  }
  if (named[known]) return named[known]
  const mots = { UN: 1, DEUX: 2, TROIS: 3, QUATRE: 4, CINQ: 5, SIX: 6, SEPT: 7, HUIT: 8, NEUF: 9, DIX: 10, QUINZE: 15, VINGT: 20 }
  const m = String(known).match(/^([A-Z]+)_LONGUEURS?$/)
  if (m && mots[m[1]]) return `${mots[m[1]]} L`
  return String(known).replace(/_/g, ' ').toLowerCase()
}

// Fiche identité RÉELLE d'un cheval depuis l'endpoint participants.
export function extractIdentity(participantsData, nom) {
  const target = (nom || '').toUpperCase().trim()
  const p = (participantsData?.participants || []).find(
    (x) => (x.nom || '').toUpperCase().trim() === target
  )
  if (!p) return null
  const g = p.gainsParticipant || {}
  return {
    nom: p.nom,
    age: p.age ?? null,
    sexe: p.sexe || '',
    robe: lbl(p.robe),
    race: p.race || '',
    proprietaire: p.proprietaire || '',
    entraineur: p.entraineur || '',
    jockey: p.driver || p.jockey || '',
    eleveur: p.eleveur || '',
    pays: lbl(p.pays),
    paysEntrainement: p.paysEntrainement || '',
    pere: p.nomPere || '',
    mere: p.nomMere || '',
    pereMere: p.nomPereMere || '',
    gainsCarriere: g.gainsCarriere != null ? Math.round(g.gainsCarriere / 100) : null, // centimes -> €
    gainsAnnee: g.gainsAnneeEnCours != null ? Math.round(g.gainsAnneeEnCours / 100) : null,
    nombreCourses: p.nombreCourses ?? null,
    nombreVictoires: p.nombreVictoires ?? null,
    nombrePlaces: p.nombrePlaces ?? null,
    musique: p.musique || '',
  }
}

// Historique RÉEL d'un cheval depuis performances-detaillees.
export function extractHorseHistory(perfData, nom) {
  const target = (nom || '').toUpperCase().trim()
  const entry = (perfData?.participants || []).find(
    (p) => (p.nomCheval || p.nom || '').toUpperCase().trim() === target
  )
  const courses = entry?.coursesCourues || []
  return courses.map((c, i) => {
    const me = (c.participants || []).find((x) => x.itsHim) ||
      (c.participants || []).find((x) => (x.nomCheval || '').toUpperCase().trim() === target)
    const place = me?.place?.place ?? null
    const date = c.date ? new Date(c.date) : null
    return {
      id: `${target}-${c.date || i}`,
      date: date ? date.toLocaleDateString('fr-FR') : '—',
      iso: date ? date.toISOString().slice(0, 10) : '',
      hippodrome: lbl(c.hippodrome) || '—',
      discipline: c.discipline || '',
      type: disciplineLabel(c.discipline),
      distance: c.distance || null,
      terrain: c.etatTerrain ? c.etatTerrain.charAt(0).toUpperCase() + c.etatTerrain.slice(1).toLowerCase() : '—',
      nbPartants: c.nbParticipants || (c.participants || []).length || null,
      position: place,
      corde: me?.corde ?? null,
      jockey: me?.nomJockey || '—',
      ecart: place === 1 ? 'Vainqueur' : parseEcart(me?.distanceAvecPrecedent?.knownValue),
      nomPrix: c.nomPrix || '',
      allocation: c.allocation != null ? Math.round(c.allocation / 100) : null,
      // Arrivée complète réelle de cette course passée.
      field: (c.participants || [])
        .map((x) => ({
          place: x.place?.place ?? null,
          num: x.numPmu,
          nom: x.nomCheval,
          jockey: x.nomJockey || '',
          poids: x.poidsJockey != null ? x.poidsJockey / 10 : null,
          corde: x.corde ?? null,
          ecart: x.place?.place === 1 ? 'Vainqueur' : parseEcart(x.distanceAvecPrecedent?.knownValue),
          itsHim: !!x.itsHim,
        }))
        .sort((a, b) => (a.place ?? 99) - (b.place ?? 99)),
    }
  })
}
