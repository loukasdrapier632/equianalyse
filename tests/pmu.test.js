import { describe, it, expect } from 'vitest'
import { parseEcart, parseArrivee, lbl, extractIdentity, normParticipant } from '../src/services/pmu.js'
import { musiqueScore } from '../src/services/stats.js'
import { eloRank, confidenceScore } from '../src/services/score.js'

describe('parseEcart', () => {
  it('convertit les enums PMU en libellés FR', () => {
    expect(parseEcart('COURTE_TETE')).toBe('Courte tête')
    expect(parseEcart('DEUX_LONGUEURS')).toBe('2 L')
    expect(parseEcart('DEMI_LONGUEUR')).toBe('½ L')
    expect(parseEcart(null)).toBe('')
  })
})

describe('parseArrivee', () => {
  it('gère le format tableau de tableaux', () => {
    expect(parseArrivee({ ordreArrivee: [[8], [2], [1]] })).toEqual([
      { position: 1, num: 8 }, { position: 2, num: 2 }, { position: 3, num: 1 },
    ])
  })
  it('renvoie [] sans données', () => {
    expect(parseArrivee(null)).toEqual([])
  })
})

describe('lbl (piège objets PMU)', () => {
  it('extrait le libellé des champs objets', () => {
    expect(lbl({ libelleCourt: 'BORELY', libelleLong: 'MARSEILLE BORELY' })).toBe('BORELY')
    expect(lbl('Vincennes')).toBe('Vincennes')
    expect(lbl(null)).toBe('')
  })
})

describe('extractIdentity', () => {
  it('convertit les gains de centimes en euros', () => {
    const data = {
      participants: [{
        nom: 'TEST HORSE', age: 5, sexe: 'H',
        robe: { libelleCourt: 'BAI' },
        gainsParticipant: { gainsCarriere: 850500 },
        nomPere: 'PAPA', nomMere: 'MAMAN',
      }],
    }
    const id = extractIdentity(data, 'test horse')
    expect(id.gainsCarriere).toBe(8505)
    expect(id.robe).toBe('BAI')
    expect(id.pere).toBe('PAPA')
  })
  it('renvoie null si absent', () => {
    expect(extractIdentity({ participants: [] }, 'X')).toBeNull()
  })
})

describe('normParticipant', () => {
  it('divise le poids par 10 (PMU envoie des hectogrammes)', () => {
    const p = normParticipant({ numPmu: 3, nom: 'A', handicapPoids: 565 })
    expect(p.poids).toBe(56.5)
  })
  it('préfère la cote directe à la référence', () => {
    const p = normParticipant({
      numPmu: 1, nom: 'A',
      dernierRapportDirect: { rapport: 4.2 },
      dernierRapportReference: { rapport: 7.5 },
    })
    expect(p.cote).toBe(4.2)
    expect(p.coteRef).toBe(7.5)
  })
})

describe('musiqueScore', () => {
  it('note mieux une musique de tête', () => {
    const bon = musiqueScore('1p1p2p1p')
    const mauvais = musiqueScore('9p0p8pDa')
    expect(bon).toBeGreaterThan(0.8)
    expect(mauvais).toBeLessThan(0.3)
  })
  it('null sans musique', () => {
    expect(musiqueScore('')).toBeNull()
  })
})

describe('score de confiance', () => {
  it('eloRank classe dans la course', () => {
    expect(eloRank(1600, [1400, 1500, 1600])).toBe(1)
    expect(eloRank(1400, [1400, 1500, 1600])).toBe(0)
    expect(eloRank(null, [1400])).toBeNull()
  })
  it('renormalise sans inventer quand des composantes manquent', () => {
    const sansRien = confidenceScore({ cote: null, musique: '' }, {})
    expect(sansRien).toBeNull()
    const avecMusique = confidenceScore({ cote: null, musique: '1p1p1p' }, {})
    expect(avecMusique).toBeGreaterThan(60)
  })
})
