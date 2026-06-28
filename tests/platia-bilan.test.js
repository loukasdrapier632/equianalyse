import { describe, it, expect } from 'vitest'
import { parseArrivee, gagnantRapports, buildResult } from '../server/platia/results.mjs'
import { computeBilan } from '../server/platia/bilan.mjs'
import { kellyFraction, valueBets } from '../server/platia/value.mjs'
import { descenteCategorie, dynamiqueForme } from '../server/platia/criteres.mjs'

// === results.mjs ============================================================
describe('parseArrivee', () => {
  it('lit les formats PMU [[n]], [{numPmu}] et [n]', () => {
    expect(parseArrivee({ ordreArrivee: [[3], [7], [1]] })).toEqual([3, 7, 1])
    expect(parseArrivee({ ordreArrivee: [{ numPmu: 3 }, { numPmu: 7 }] })).toEqual([3, 7])
    expect(parseArrivee({ ordreArrivee: [3, 7, 1] })).toEqual([3, 7, 1])
  })
  it('ignore les cellules illisibles', () => {
    expect(parseArrivee({ ordreArrivee: [[5], [null], ['x']] })).toEqual([5])
    expect(parseArrivee({})).toEqual([])
  })
})

describe('gagnantRapports', () => {
  const rap = [
    { typePari: 'E_SIMPLE_GAGNANT', rapports: [{ combinaison: '3', dividendePourUnEuro: 640 }] },
    { typePari: 'E_COUPLE_GAGNANT', rapports: [{ combinaison: '3-7', dividendePourUnEuro: 1500 }] },
  ]
  it('extrait le dividende gagnant pour 1 € (centimes ÷100)', () => {
    expect(gagnantRapports(rap)).toEqual({ 3: 6.4 })
  })
  it('renvoie {} sans famille gagnant', () => {
    expect(gagnantRapports([{ typePari: 'E_COUPLE_GAGNANT', rapports: [] }])).toEqual({})
    expect(gagnantRapports(null)).toEqual({})
  })
})

describe('buildResult', () => {
  const detail = { ordreArrivee: [[3], [7], [1]], isArriveeDefinitive: true }
  const rap = [{ typePari: 'E_SIMPLE_GAGNANT', rapports: [{ combinaison: '3', dividendePourUnEuro: 320 }] }]
  it('construit le résultat quand l’arrivée est définitive', () => {
    const r = buildResult('2026-06-21', 1, 4, detail, rap)
    expect(r).toMatchObject({ date: '2026-06-21', reunion: 1, course: 4, arrivee: [3, 7, 1], gagnant: { 3: 3.2 } })
  })
  it('renvoie null si l’arrivée n’est pas définitive ou vide', () => {
    expect(buildResult('2026-06-21', 1, 4, { ordreArrivee: [[3]], isArriveeDefinitive: false }, rap)).toBeNull()
    expect(buildResult('2026-06-21', 1, 4, { ordreArrivee: [], isArriveeDefinitive: true }, rap)).toBeNull()
  })
})

// === bilan.mjs : computeBilan ===============================================
describe('computeBilan', () => {
  // Handicap : 4 partants, top score (n°1) gagne ; n°1 est aussi un value bet.
  const handi = {
    date: '2026-06-21', reunion: 1, course: 1, algo: 'handicap',
    partants: [
      { numPmu: 1, score: 60, cote: 5 },
      { numPmu: 2, score: 40, cote: 2 },
      { numPmu: 3, score: 30, cote: 2 },
      { numPmu: 4, score: 20, cote: 2 },
    ],
  }
  // Conditions : top score (n°5) finit 3e (placé mais pas gagnant).
  const cond = {
    date: '2026-06-21', reunion: 1, course: 2, algo: 'conditions',
    partants: [
      { numPmu: 5, score: 70, cote: 2 },
      { numPmu: 6, score: 50, cote: 3 },
      { numPmu: 7, score: 30, cote: 5 },
    ],
  }
  const results = {
    '2026-06-21_1_1': { arrivee: [1, 2, 3], gagnant: { 1: 6 } },
    '2026-06-21_1_2': { arrivee: [6, 7, 5], gagnant: { 6: 3 } },
  }
  const resultOf = (a) => results[`${a.date}_${a.reunion}_${a.course}`]
  const b = computeBilan([handi, cond], resultOf)

  it('compte les courses jugées', () => {
    expect(b.settled).toBe(2)
  })
  it('ventile la réussite top-1 / top-3 par algo', () => {
    const h = b.algos.find((x) => x.algo === 'handicap')
    expect(h).toMatchObject({ courses: 1, top1: 1, top3: 1 })
    expect(h.top1Rate).toBe(1)
    const c = b.algos.find((x) => x.algo === 'conditions')
    expect(c).toMatchObject({ courses: 1, top1: 0, top3: 1 }) // n°5 3e : pas gagné mais placé
    expect(c.top1Rate).toBe(0)
    expect(c.top3Rate).toBe(1)
  })
  it('calcule le ROI des value bets au rapport réel', () => {
    // n°1 est un value bet (score élevé / cote 5) et gagne : 1 € → 6 €.
    expect(b.value.global.n).toBeGreaterThanOrEqual(1)
    expect(b.value.global.gain).toBeGreaterThanOrEqual(6)
    expect(b.value.global.roi).toBeGreaterThan(0)
  })
  it('produit 10 bandes de calibration', () => {
    expect(b.calibration).toHaveLength(10)
    const tot = b.calibration.reduce((s, x) => s + x.n, 0)
    expect(tot).toBe(7) // 4 + 3 partants notés
  })
  it('ignore les courses sans résultat archivé', () => {
    const b2 = computeBilan([handi, cond], () => null)
    expect(b2.settled).toBe(0)
    expect(b2.algos).toHaveLength(0)
  })
})

// === value.mjs : Kelly ======================================================
describe('kellyFraction', () => {
  it('renvoie 0 sans espérance positive', () => {
    expect(kellyFraction(0.3, 3)).toBe(0) // edge négatif
    expect(kellyFraction(0.5, 1)).toBe(0) // cote ≤ 1
    expect(kellyFraction(0, 5)).toBe(0)
  })
  it('demi-Kelly sous le plafond', () => {
    // b=2, f=(2·0.36−0.64)/2=0.04, demi-Kelly=0.02
    expect(kellyFraction(0.36, 3)).toBeCloseTo(0.02, 5)
  })
  it('plafonne à 5 % du capital', () => {
    expect(kellyFraction(0.6, 5)).toBe(0.05)
  })
})

describe('valueBets expose la mise conseillée', () => {
  const a = {
    partants: [
      { numPmu: 1, nom: 'A', score: 60, cote: 5 },
      { numPmu: 2, nom: 'B', score: 40, cote: 2 },
      { numPmu: 3, nom: 'C', score: 30, cote: 2 },
      { numPmu: 4, nom: 'D', score: 20, cote: 2 },
    ],
  }
  it('ajoute misePct (Kelly) à chaque value bet', () => {
    const vb = valueBets(a)
    expect(vb.length).toBeGreaterThanOrEqual(1)
    expect(vb[0]).toHaveProperty('misePct')
    expect(vb[0].misePct).toBeGreaterThanOrEqual(0)
  })
})

// === criteres.mjs : nouveaux critères =======================================
const perf = (rang, allocation, partants = 12) => ({ etat: 'PARTANT', rang, allocation, partants })

describe('descenteCategorie', () => {
  const perfs = [perf(3, 100000), perf(5, 120000), perf(2, 110000)]
  it('détecte une grosse descente (dotation du jour bien plus faible)', () => {
    const r = descenteCategorie(perfs, 50000) // ratio ≈ 0.45
    expect(r.score).toBeGreaterThanOrEqual(80)
    expect(r.ratio).toBeLessThan(0.6)
  })
  it('détecte une montée de catégorie', () => {
    const r = descenteCategorie(perfs, 250000) // ratio ≈ 2.3
    expect(r.score).toBeLessThan(40)
  })
  it('null si la dotation du jour est inconnue ou trop peu de références', () => {
    expect(descenteCategorie(perfs, null).score).toBeNull()
    expect(descenteCategorie([perf(3, 100000)], 50000).score).toBeNull()
  })
})

describe('dynamiqueForme', () => {
  it('repère une progression (dernières sorties meilleures)', () => {
    const r = dynamiqueForme([perf(1, 0), perf(2, 0), perf(9, 0), perf(8, 0)])
    expect(r.score).toBeGreaterThan(50)
    expect(r.delta).toBeGreaterThan(0)
  })
  it('repère un repli (dernières sorties moins bonnes)', () => {
    const r = dynamiqueForme([perf(9, 0), perf(8, 0), perf(1, 0), perf(2, 0)])
    expect(r.score).toBeLessThan(50)
  })
  it('null avec moins de 3 sorties', () => {
    expect(dynamiqueForme([perf(1, 0), perf(2, 0)]).score).toBeNull()
  })
})
