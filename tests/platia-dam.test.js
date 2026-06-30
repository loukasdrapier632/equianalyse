import { describe, it, expect } from 'vitest'
import { computeDamProduits } from '../server/platia/bilan.mjs'

describe('computeDamProduits', () => {
  // Urban Sea : 2 produits archivés (dont 1 gagnant, 1 placé), avec une casse et un
  // accent différents d'une analyse à l'autre pour vérifier la normalisation du nom.
  const a1 = {
    date: '2026-06-21', reunion: 1, course: 1,
    hippodrome: 'Chantilly', libelle: 'Prix Test',
    partants: [
      { numPmu: 1, nom: 'Sea The Stars', mere: 'Urban Sea', pere: 'Cape Cross', cote: 4 },
      { numPmu: 2, nom: 'Autre', mere: 'Allegretta', pere: 'Lomitas', cote: 3 },
    ],
  }
  const a2 = {
    date: '2026-06-22', reunion: 2, course: 3,
    hippodrome: 'Deauville', libelle: 'Prix Bis',
    partants: [
      { numPmu: 5, nom: 'Galileo', mere: 'urban sea', pere: 'Sadler’s Wells', cote: 6 },
    ],
  }
  const results = {
    '2026-06-21_1_1': { arrivee: [1, 7, 9] }, // Sea The Stars gagne
    '2026-06-22_2_3': { arrivee: [8, 6, 5] }, // Galileo 3e (placé)
  }
  const resultOf = (a) => results[`${a.date}_${a.reunion}_${a.course}`]
  // computeDamProduits attend une clé déjà normalisée (sortie de normName), comme
  // computeNickProduits attend une clé nickKey() — buildDamFiche s'en charge en amont.
  const r = computeDamProduits([a1, a2], resultOf, 'URBAN SEA')

  it('rattache les produits par mère normalisée', () => {
    expect(r.n).toBe(2)
    expect(r.produits.map((p) => p.nom).sort()).toEqual(['Galileo', 'Sea The Stars'])
  })

  it('agrège victoires et placés sur les courses jugées', () => {
    expect(r).toMatchObject({ juges: 2, gagnants: 1, top3: 2 })
    expect(r.winRate).toBe(0.5)
    expect(r.top3Rate).toBe(1)
  })

  it('classe les produits du plus récent au plus ancien', () => {
    expect(r.produits[0].date).toBe('2026-06-22') // Galileo (22) devant Sea The Stars (21)
  })

  it('ignore les autres mères et marque « à venir » les courses sans résultat', () => {
    expect(computeDamProduits([a1, a2], () => null, 'URBAN SEA')).toMatchObject({ n: 2, juges: 0 })
    expect(computeDamProduits([a1], resultOf, 'ALLEGRETTA').n).toBe(1)
  })
})
