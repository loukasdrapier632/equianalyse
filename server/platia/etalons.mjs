// Classement « étalon du moment » : agrège les partants des analyses archivées
// par PÈRE et confronte chaque géniteur aux arrivées PMU réelles. Donne, pour
// chaque étalon, le volume de partants, le taux de victoire / de top-3 et surtout
// le ROI d'une mise de 1 € sur le gagnant à chacun de ses produits (réglée au
// rapport PMU réel) — pour repérer les lignées RENTABLES, pas seulement gagnantes.
// 100 % données réelles, aucun appel réseau (lit le cache disque, comme bilan.mjs).
import { readAllAnalyses } from './bilan.mjs'
import { getResult } from './results.mjs'
import { normName } from './parsers.mjs'

const rate = (n, d) => (d ? n / d : null)
const round2 = (x) => Math.round(x * 100) / 100

// Cœur PUR : `analyses` = objets analyse complets, `resultOf(a)` -> résultat
// archivé (ou null). Agrège par père ; ne garde que les étalons ayant assez de
// produits pour être informatifs (minRunners). Mise fictive de 1 € / produit sur
// le gagnant, réglée au dividende réel (repli sur la cote relevée du gagnant).
export function computeEtalons(analyses, resultOf, { minRunners = 4 } = {}) {
  const map = new Map() // père normalisé -> agrégat
  for (const a of analyses) {
    const res = resultOf(a)
    if (!res?.arrivee?.length) continue
    const winner = res.arrivee[0]
    const top3 = res.arrivee.slice(0, 3)
    for (const p of a.partants || []) {
      const sire = p.pere
      if (!sire) continue
      const k = normName(sire)
      if (!k) continue
      let e = map.get(k)
      if (!e) { e = { nom: sire, partants: 0, gagnants: 0, top3: 0, mise: 0, gain: 0 }; map.set(k, e) }
      e.partants++
      e.mise += 1
      if (top3.includes(p.numPmu)) e.top3++
      if (p.numPmu === winner) {
        e.gagnants++
        const div = res.gagnant?.[winner] ?? p.cote // repli sur la cote relevée
        e.gain += div || 0
      }
    }
  }
  const sires = [...map.values()]
    .filter((e) => e.partants >= minRunners)
    .map((e) => ({
      nom: e.nom,
      partants: e.partants,
      gagnants: e.gagnants, winRate: rate(e.gagnants, e.partants),
      top3: e.top3, top3Rate: rate(e.top3, e.partants),
      mise: e.mise, gain: round2(e.gain), net: round2(e.gain - e.mise),
      roi: e.mise ? round2((e.gain - e.mise) / e.mise) : null,
    }))
    // Les plus rentables d'abord ; à ROI égal, le plus gros volume prime.
    .sort((a, b) => (b.roi ?? -Infinity) - (a.roi ?? -Infinity) || b.partants - a.partants)
  return { sires, n: sires.length, partantsTotal: [...map.values()].reduce((s, e) => s + e.partants, 0) }
}

// Classement complet à partir du disque (analyses + résultats archivés). Aucun réseau.
export function buildEtalons(opts) {
  const analyses = readAllAnalyses()
  return computeEtalons(analyses, (a) => getResult(a.date, a.reunion, a.course), opts)
}
