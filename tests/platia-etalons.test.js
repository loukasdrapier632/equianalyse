import { describe, it, expect } from 'vitest'
import { computeEtalons } from '../server/platia/etalons.mjs'

describe('computeEtalons', () => {
  // Galileo : 2 produits, dont 1 gagnant réglé à 4 € ; l'autre produit finit 2e.
  // Montjeu : 1 produit, battu (placé top-3).
  const a1 = {
    date: '2026-06-21', reunion: 1, course: 1,
    partants: [
      { numPmu: 1, pere: 'Galileo', cote: 4 },
      { numPmu: 2, pere: 'Montjeu', cote: 3 },
    ],
  }
  const a2 = {
    date: '2026-06-21', reunion: 1, course: 2,
    partants: [
      { numPmu: 3, pere: 'Galileo', cote: 6 },
    ],
  }
  const results = {
    '2026-06-21_1_1': { arrivee: [1, 2, 5], gagnant: { 1: 4 } },
    '2026-06-21_1_2': { arrivee: [9, 3], gagnant: { 9: 2 } },
  }
  const resultOf = (a) => results[`${a.date}_${a.reunion}_${a.course}`]
  const r = computeEtalons([a1, a2], resultOf, { minRunners: 1 })

  it('agrège par père et calcule le ROI au rapport réel', () => {
    const g = r.sires.find((s) => s.nom === 'Galileo')
    expect(g).toMatchObject({ partants: 2, gagnants: 1, top3: 2, mise: 2, gain: 4, net: 2, roi: 1 })
  })

  it('classe les plus rentables d’abord', () => {
    expect(r.sires[0].nom).toBe('Galileo') // ROI +1 devant Montjeu (−1)
  })

  it('respecte le seuil de produits minimum', () => {
    const r2 = computeEtalons([a1, a2], resultOf, { minRunners: 2 })
    expect(r2.sires.map((s) => s.nom)).toEqual(['Galileo']) // Montjeu (1 produit) exclu
  })

  it('ignore les partants sans père et les courses sans résultat', () => {
    expect(computeEtalons([a1], () => null, { minRunners: 1 }).n).toBe(0)
    const sansPere = { date: '2026-06-21', reunion: 2, course: 1, partants: [{ numPmu: 1, cote: 2 }] }
    expect(computeEtalons([sansPere], () => ({ arrivee: [1], gagnant: { 1: 2 } }), { minRunners: 1 }).n).toBe(0)
  })
})
