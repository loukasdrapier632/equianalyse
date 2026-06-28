// Règlement des résultats : récupère l'arrivée officielle PMU + le rapport
// « Simple Gagnant » d'une course analysée, et l'archive sur disque (cache
// permanent, ns « results ») à côté de l'analyse. 100 % données réelles : on
// n'archive QUE les arrivées DÉFINITIVES, jamais un classement provisoire.
//
// C'est la brique de base du tableau de bord « Bilan » (bilan.mjs) : une fois les
// résultats archivés, l'agrégation (réussite par algo, ROI value bets,
// calibration) se fait sans aucun nouvel appel réseau.
import { diskGet, diskSet } from './cache.mjs'
import { getCourseDetail, getRapportsDefinitifs } from './pmu.mjs'

const keyOf = (d, R, C) => `${d}_r${R}c${C}`

// Ordre d'arrivée PMU ([[1],[5],…] ou [{numPmu}…] ou [1,5,…]) -> [num, …].
// FONCTION PURE (testée).
export function parseArrivee(detail) {
  const arr = detail?.ordreArrivee || []
  return arr
    .map((cell) => (Array.isArray(cell) ? cell[0] : cell?.numPmu ?? cell))
    .filter((n) => n != null && n !== '' && Number.isFinite(Number(n)))
    .map(Number)
}

// Rapports « Simple Gagnant » -> { num: dividendePour1€ }. FONCTION PURE (testée).
// dividendePourUnEuro est en centimes côté PMU (÷100). On accepte aussi le repli
// E_GAGNANT au cas où la famille serait nommée sans le préfixe SIMPLE.
export function gagnantRapports(rapData) {
  const all = Array.isArray(rapData) ? rapData : []
  const fam =
    all.find((r) => (r.typePari || '') === 'E_SIMPLE_GAGNANT') ||
    all.find((r) => /GAGNANT/.test(r.typePari || '') && !/COUPLE|ZE|MULTI/.test(r.typePari || ''))
  if (!fam) return {}
  const out = {}
  for (const rap of fam.rapports || []) {
    const num = Number((rap.combinaison || '').match(/\d+/)?.[0])
    const div = rap.dividendePourUnEuro != null ? rap.dividendePourUnEuro / 100 : null
    if (Number.isFinite(num) && div != null) out[num] = div
  }
  return out
}

// Construit l'objet résultat d'une course à partir des données brutes PMU.
// FONCTION PURE (testée) : renvoie null si l'arrivée n'est pas définitive.
export function buildResult(dateISO, R, C, detail, rapData) {
  if (!detail?.ordreArrivee?.length || !detail.isArriveeDefinitive) return null
  const arrivee = parseArrivee(detail)
  if (!arrivee.length) return null
  return {
    date: dateISO,
    reunion: Number(R),
    course: Number(C),
    definitive: true,
    arrivee,
    gagnant: gagnantRapports(rapData),
    regleLe: new Date().toISOString(),
  }
}

export function getResult(dateISO, R, C) {
  return diskGet('results', keyOf(dateISO, R, C))
}

// Règle une course : renvoie le résultat archivé (sans réseau) si déjà connu,
// sinon va chercher l'arrivée + le rapport gagnant PMU et l'archive si définitif.
// Renvoie null tant que l'arrivée n'est pas définitive (course à venir / en cours).
export async function settleResult(dateISO, R, C, { force = false } = {}) {
  if (!force) {
    const hit = getResult(dateISO, R, C)
    if (hit) return hit
  }
  let detail
  try {
    detail = await getCourseDetail(dateISO, R, C)
  } catch {
    return null // détail indisponible : course pas encore ouverte / réseau
  }
  if (!detail?.ordreArrivee?.length || !detail.isArriveeDefinitive) return null
  const rapData = await getRapportsDefinitifs(dateISO, R, C)
  const result = buildResult(dateISO, R, C, detail, rapData)
  if (result) diskSet('results', keyOf(dateISO, R, C), result)
  return result
}
