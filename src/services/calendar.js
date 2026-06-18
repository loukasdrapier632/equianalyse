// Agenda des « grosses courses » à venir : Quinté+ et courses de Groupe / Listed,
// scannés sur les prochains jours du programme PMU. Une requête programme par jour
// (déjà cachée par getProgramme) → léger. PMU ne publie le programme que quelques
// jours à l'avance : l'horizon réellement couvert dépend de ce qui est déclaré, on
// le renvoie (`covered`) pour l'afficher honnêtement. 100 % données réelles.
import { getProgramme, flattenProgramme, isQuinteCourse } from './pmu.js'
import { cacheGet, cacheSet } from './cache.js'
import { toPmuDate, pmuToIso } from '../utils/dates.js'

const DAY = 864e5

// Catégories « black-type » et leur prestige (tri décroissant). LISTED < Groupe III.
const TIER = { GROUPE_I: { label: 'Groupe I', rank: 5 }, GROUPE_II: { label: 'Groupe II', rank: 4 }, GROUPE_III: { label: 'Groupe III', rank: 3 }, LISTED: { label: 'Listed', rank: 2 } }

export function raceTier(cat) {
  return TIER[cat] ? { kind: cat, ...TIER[cat] } : null
}

// Scanne `days` jours (aujourd'hui inclus) et renvoie les grosses courses trouvées,
// triées chronologiquement. onProgress(jourCourant, total) pour l'UI. Résultat agrégé
// caché 30 min (les courses « black-type » ne changent pas dans la journée).
export async function findBigRaces(days = 8, onProgress) {
  const key = `bigraces:v1:${toPmuDate()}:${days}`
  const hit = cacheGet(key)
  if (hit) { onProgress?.(days, days); return hit }

  const races = []
  const now = Date.now()
  let covered = 0
  for (let off = 0; off < days; off++) {
    const pmuDate = toPmuDate(new Date(now + off * DAY))
    onProgress?.(off + 1, days)
    let prog = null
    try { prog = await getProgramme(pmuDate) } catch { /* programme indisponible ce jour */ }
    if (!prog?.programme?.reunions?.length) continue
    covered++
    for (const c of flattenProgramme(prog).courses) {
      const quinte = isQuinteCourse(c)
      const tier = raceTier(c.categorieParticularite)
      if (!quinte && !tier) continue
      races.push({
        pmuDate,
        iso: pmuToIso(pmuDate),
        R: c.R, C: c.C, id: c.id,
        hippodrome: c.hippodrome,
        pays: c.pays || '',
        heureDepart: c.heureDepart || null,
        libelle: c.libelle || '',
        discipline: c.disciplineLabel,
        distance: c.distance || null,
        partants: c.nombreDeclaresPartants || null,
        allocation: c.montantPrix || c.montantTotalOffert || null,
        isQuinte: quinte,
        tier, // null si « simple » Quinté+ sans statut Groupe/Listed
        course: c, // course brute pour openCourse()
      })
    }
  }
  races.sort((a, b) => a.iso.localeCompare(b.iso) || (a.heureDepart || 0) - (b.heureDepart || 0))
  const out = { races, covered, days }
  cacheSet(key, out, 30 * 60e3)
  return out
}

// Regroupe les courses par jour (clé iso), en conservant l'ordre chronologique.
export function groupByDay(races) {
  const map = new Map()
  for (const r of races || []) {
    if (!map.has(r.iso)) map.set(r.iso, { iso: r.iso, pmuDate: r.pmuDate, races: [] })
    map.get(r.iso).races.push(r)
  }
  return [...map.values()]
}
