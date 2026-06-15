import { describe, it, expect } from 'vitest'
import { parseEcart, parseArrivee, lbl, extractIdentity, normParticipant, normRaceReport, extractHorseHistory, isQuinteCourse, findQuinteCourse } from '../src/services/pmu.js'
import { musiqueScore, terrainFamily, terrainAffinity, isAffinityStrong } from '../src/services/stats.js'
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

describe('détection Quinté+', () => {
  const quinte = { R: 1, C: 2, paris: [{ codePari: 'E_SIMPLE_GAGNANT' }, { codePari: 'E_QUINTE_PLUS' }] }
  const couple = { R: 1, C: 1, paris: [{ typePari: 'COUPLE_GAGNANT' }] }
  it('repère la course qui propose le Quinté+', () => {
    expect(isQuinteCourse(quinte)).toBe(true)
    expect(isQuinteCourse(couple)).toBe(false)
    expect(isQuinteCourse({})).toBe(false)
    expect(isQuinteCourse(null)).toBe(false)
  })
  it('trouve la course Quinté+ dans le programme aplati, sinon null', () => {
    expect(findQuinteCourse([couple, quinte])?.C).toBe(2)
    expect(findQuinteCourse([couple])).toBe(null)
    expect(findQuinteCourse([])).toBe(null)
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
  it('expose le commentaire d’après-course PMU', () => {
    const p = normParticipant({ numPmu: 6, nom: 'SECRET FEELING', commentaireApresCourse: { texte: 'A accéléré sur le fil.', source: 'GENY' } })
    expect(p.commentaire).toBe('A accéléré sur le fil.')
    expect(normParticipant({ numPmu: 1, nom: 'B' }).commentaire).toBe('')
  })
})

describe('normRaceReport', () => {
  it('extrait commentaire + meilleure photo (450px) et l’original', () => {
    const r = normRaceReport({
      commentaireApresCourse: { texte: 'L’outsider passe la vitesse supérieure.' },
      photosArrivee: [
        { widthSize: 450, originalSize: false, url: 'a/450.jpg' },
        { widthSize: 200, originalSize: false, url: 'a/200.jpg' },
        { widthSize: 478, originalSize: true, url: 'a/orig.jpg' },
      ],
      replayDisponible: true,
    })
    expect(r.commentaire).toMatch(/vitesse supérieure/)
    expect(r.photo).toBe('a/450.jpg')
    expect(r.photoOriginal).toBe('a/orig.jpg')
    expect(r.replay).toBe(true)
  })
  it('null si ni commentaire ni photo (course non courue)', () => {
    expect(normRaceReport({})).toBeNull()
    expect(normRaceReport(null)).toBeNull()
  })
})

describe('extractHorseHistory', () => {
  const pf = {
    participants: [{
      nomCheval: 'TESTOR', coursesCourues: [{
        date: Date.UTC(2026, 5, 9, 12), nomPrix: 'PRIX DE LA PLACE', discipline: 'PLAT',
        allocation: 27000, distance: 1600, etatTerrain: 'SOUPLE',
        participants: [{ itsHim: true, place: { place: 2 }, nomJockey: 'A.LEMAITRE' }],
      }],
    }],
  }
  it('garde l’allocation en euros (PAS divisée par 100) + nomPrix', () => {
    const h = extractHorseHistory(pf, 'TESTOR')
    expect(h[0].allocation).toBe(27000)
    expect(h[0].nomPrix).toBe('PRIX DE LA PLACE')
    expect(h[0].position).toBe(2)
  })
})

describe('terrainAffinity', () => {
  it('classe « très souple » en famille lourd, pas souple', () => {
    expect(terrainFamily('Très souple').key).toBe('lourd')
    expect(terrainFamily('Bon souple').key).toBe('souple')
    expect(terrainFamily('Bon').key).toBe('bon')
    expect(terrainFamily('—')).toBeNull()
  })
  it('compte le rendement réel du cheval sur la famille du jour', () => {
    const hist = [
      { position: 1, terrain: 'Lourd' },
      { position: 6, terrain: 'Très lourd' },
      { position: 5, terrain: 'Bon' },     // autre famille, ignoré
      { position: 2, terrain: 'Collant' },
    ]
    const a = terrainAffinity(hist, 'Lourd')
    expect(a.runs).toBe(3)
    expect(a.wins).toBe(1)
    expect(a.podiums).toBe(2)
    expect(isAffinityStrong(a)).toBe(true)
  })
  it('null si moins de 2 sorties comparables (honnête)', () => {
    expect(terrainAffinity([{ position: 1, terrain: 'Lourd' }], 'Lourd')).toBeNull()
    expect(terrainAffinity([{ position: 1, terrain: 'Bon' }], '')).toBeNull()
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
