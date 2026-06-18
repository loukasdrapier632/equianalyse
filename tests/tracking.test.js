import { describe, it, expect } from 'vitest'
import { timeToSec, annotate, computePace } from '../server/tracking.mjs'

describe('tracking — timeToSec', () => {
  it('parse mm:ss.cc', () => {
    expect(timeToSec('00:33.60')).toBeCloseTo(33.6, 2)
    expect(timeToSec('01:03.79')).toBeCloseTo(63.79, 2)
  })
  it("parse le format redk m'ss\"cc", () => {
    expect(timeToSec('1\'03"52')).toBeCloseTo(63.52, 2)
  })
  it('renvoie null sur entrée invalide', () => {
    expect(timeToSec('')).toBeNull()
    expect(timeToSec('abc')).toBeNull()
    expect(timeToSec(null)).toBeNull()
  })
})

describe('tracking — annotate (signal « à racheter »)', () => {
  // Reproduit le cas réel Longchamp 15/06 (PRIX DE LA GLACIERE) : DANAFLO finit 6e
  // mais signe le meilleur dernier 600m de la course -> doit être flaggé closer.
  const parsed = {
    available: true,
    runners: [
      { num: 12, cheval: 'GREY REIGN', np: false, rang: 1, vitesseMax: 66.78, derniers600mSec: 34.06 },
      { num: 15, cheval: 'DANAFLO', np: false, rang: 6, vitesseMax: 66.89, derniers600mSec: 33.77 },
      { num: 6, cheval: 'PERFECT MOON', np: false, rang: 14, vitesseMax: 65.88, derniers600mSec: 34.30 },
      { num: 2, cheval: 'TAJMAWAN', np: false, rang: 15, vitesseMax: 64.94, derniers600mSec: 34.82 },
      { num: 7, cheval: 'JOYPHORIA', np: true, rang: null, vitesseMax: null, derniers600mSec: null },
    ],
  }

  it('classe la vitesse de fin (dernier 600m croissant = pointe la plus rapide)', () => {
    const a = annotate(structuredClone(parsed))
    const danaflo = a.runners.find((r) => r.num === 15)
    expect(danaflo.finishSpeedRank).toBe(1) // meilleur dernier 600m de la course
  })

  it('flag « à racheter » : finit dans le top 3 de vitesse, classé ≥ 4e, ≥ 3 places gagnées', () => {
    const a = annotate(structuredClone(parsed))
    expect(a.closers).toContain(15) // DANAFLO 6e, fin n°1
    expect(a.closers).toContain(6) // PERFECT MOON 14e, fin n°3
    expect(a.closers).not.toContain(12) // le gagnant n'est jamais « à racheter »
  })

  it('marque la pointe de vitesse max (topSpeed)', () => {
    const a = annotate(structuredClone(parsed))
    expect(a.runners.find((r) => r.num === 15).topSpeed).toBe(true) // 66.89 = max
    expect(a.runners.find((r) => r.num === 12).topSpeed).toBe(false)
  })

  it('ignore les non-partants dans les classements', () => {
    const a = annotate(structuredClone(parsed))
    const np = a.runners.find((r) => r.num === 7)
    expect(np.finishSpeedRank).toBeUndefined()
    expect(np.closer).toBe(false)
  })

  it('pace=null et closerQuality=null si données de train manquantes', () => {
    const a = annotate(structuredClone(parsed)) // pas de course.distance ni tempsOfficielSec
    expect(a.pace).toBeNull()
    expect(a.runners.find((r) => r.num === 15).closerQuality).toBeNull()
  })
})

describe('tracking — computePace (train de la course)', () => {
  // 1600m, vainqueur en 96s avec un dernier 600m en 34s -> début 1000m en 62s.
  // finish 600/34=17.6 m/s, début 1000/62=16.1 m/s, ratio ~1.09 -> petit train.
  const base = (D, T, L) => ({
    course: { distance: D },
    runners: [{ num: 1, np: false, rang: 1, tempsOfficielSec: T, derniers600mSec: L }],
  })

  it('détecte un petit train (finish nettement plus rapide que le début)', () => {
    const p = computePace(base(1600, 96, 34))
    expect(p.profile).toBe('lent')
    expect(p.finishSpeed).toBeCloseTo(17.65, 1)
  })

  it('détecte un train soutenu (finish plus lent que le début)', () => {
    // début 1000m en 55s = 18.18 m/s, finish 600m en 36s = 16.67 m/s -> ratio <1.
    const p = computePace(base(1600, 91, 36))
    expect(p.profile).toBe('rapide')
  })

  it('renvoie null sans distance ou sans temps du 1er', () => {
    expect(computePace({ course: {}, runners: [{ rang: 1, tempsOfficielSec: 96, derniers600mSec: 34, np: false }] })).toBeNull()
    expect(computePace(base(1600, null, 34))).toBeNull()
  })
})
