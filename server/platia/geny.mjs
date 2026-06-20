// Accès Geny.com : programme du jour, partants (ids chevaux), fiches cheval et
// fiches personnes. Tout passe par fetchExt (throttle + cache disque).
import { fetchExt } from './fetchext.mjs'
import {
  parseGenyDay,
  parseGenyPartants,
  parseGenyCheval,
  parseGenySearch,
  parseGenyFichePersonne,
  normName,
} from './parsers.mjs'

const BASE = 'https://www.geny.com'

export async function dayCourses(dateISO) {
  const html = await fetchExt(`${BASE}/reunions-courses-pmu?date=${dateISO}`, {
    json: false, ttlMs: 1800e3, ns: 'geny',
  })
  return parseGenyDay(html)
}

// Slug Geny d'un libellé : « PRIX DES HAMADRYADES » → « prix-des-hamadryades ».
export function slugify(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

// Retrouve la page partants Geny d'une course PMU (hippodrome + nom du prix).
export function matchCourse(genyCourses, hippodromeLibelle, nomPrix) {
  const hippo = slugify(hippodromeLibelle)
  const prix = slugify(nomPrix)
  const inHippo = genyCourses.filter(
    (c) => c.hippoSlug === hippo || hippo.includes(c.hippoSlug) || c.hippoSlug.includes(hippo)
  )
  return (
    inHippo.find((c) => c.prixSlug === prix) ||
    inHippo.find((c) => prix.includes(c.prixSlug) || c.prixSlug.includes(prix)) ||
    null
  )
}

export async function coursePartants(url) {
  const html = await fetchExt(`${BASE}${url}`, { json: false, ttlMs: 1800e3, ns: 'geny' })
  return parseGenyPartants(html)
}

export async function ficheCheval(genyChevalId, genyCourseId) {
  const html = await fetchExt(`${BASE}/fr/cheval/${genyChevalId}/course/${genyCourseId}`, {
    json: false, ttlMs: 6 * 3600e3, ns: 'geny',
  })
  return parseGenyCheval(html, genyCourseId)
}

// --- Personnes -------------------------------------------------------------------
// Noms PMU « C. LECOEUVRE » / « F.-H. GRAFFARD » / « A.JUNK (S) » → candidats
// de recherche Geny. Les suffixes parenthésés (société…) sont ignorés.
export function nameCandidates(pmuName) {
  const clean = String(pmuName || '').replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim()
  if (!clean) return []
  const noInitials = clean
    .replace(/\b(M|MME|MLLE)\.?\s+/i, '')
    .replace(/\b[A-ZÀ-Ü]{1,2}\.[\s-]*/g, '')
    .trim()
  const lastWord = noInitials.split(' ').pop()
  return [...new Set([clean, noInitials, lastWord].filter((s) => s && s.length >= 2))]
}

// Initiale du prénom dans le nom PMU (après civilité) : « S.MORINEAU » → S.
export function prenomInitiale(pmuName) {
  const sansCivilite = String(pmuName || '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\b(M|MME|MLLE)\.?\s+/i, '')
    .trim()
  const m = sansCivilite.match(/^([A-ZÀ-Ü])[.\s-]/)
  return m ? normName(m[1]) : null
}

export async function resolvePersonne(kind, pmuName) {
  const candidates = nameCandidates(pmuName)
  if (!candidates.length) return null
  // Le nom de famille doit figurer mot à mot dans le résultat : la recherche
  // Geny matche parfois sur « MME » ou une initiale et renvoie des homonymes.
  // Quand le nom PMU porte une initiale de prénom, elle départage les homonymes
  // (S.MORINEAU → Sébastien, pas Cyril).
  const famille = normName(candidates[candidates.length - 1]).split(' ').pop()
  const initiale = prenomInitiale(pmuName)
  const famHits = []
  for (const q of candidates) {
    let results
    try {
      const html = await fetchExt(`${BASE}/recherche?q=${encodeURIComponent(q)}`, {
        json: false, ttlMs: 7 * 24 * 3600e3, ns: 'geny',
      })
      results = parseGenySearch(html)
    } catch {
      continue
    }
    for (const r of results) {
      if (r.kind !== kind) continue
      if (!normName(r.nom).split(' ').includes(famille)) continue
      if (initiale && normName(r.nom).startsWith(initiale)) return r
      famHits.push(r)
    }
  }
  // Pas de correspondance d'initiale : on prend le premier porteur du nom.
  return famHits[0] || null
}

export async function fichePersonne(kind, id) {
  const html = await fetchExt(`${BASE}/fr/${kind}/${id}`, { json: false, ttlMs: 6 * 3600e3, ns: 'geny' })
  return parseGenyFichePersonne(html)
}

// Résolution + fiche en une étape, tolérante aux échecs (renvoie null).
export async function statsPersonne(kind, pmuName) {
  try {
    const hit = await resolvePersonne(kind, pmuName)
    if (!hit) return null
    const fiche = await fichePersonne(kind, hit.id)
    return { genyId: hit.id, nomGeny: hit.nom, ...fiche }
  } catch {
    return null
  }
}
