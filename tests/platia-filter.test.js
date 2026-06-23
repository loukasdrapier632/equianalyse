import { describe, it, expect } from 'vitest'
import { matchFilter, COTE_BANDS } from '../src/services/platia.js'

const a = {
  date: '2026-06-20', reunion: 1, course: 3, hippodrome: 'Vincennes',
  picks: [{ num: 5, cote: 4.2 }],
}

describe('matchFilter', () => {
  it('accepte tout sans filtre', () => {
    expect(matchFilter(a, undefined)).toBe(true)
    expect(matchFilter(a, {})).toBe(true)
  })
  it('filtre par réunion précise', () => {
    expect(matchFilter(a, { date: '2026-06-20', reunion: 1 })).toBe(true)
    expect(matchFilter(a, { date: '2026-06-20', reunion: 2 })).toBe(false)
  })
  it('filtre par hippodrome (insensible accents/casse)', () => {
    expect(matchFilter(a, { hippodrome: 'VINCENNES' })).toBe(true)
    expect(matchFilter(a, { hippodrome: 'Chantilly' })).toBe(false)
  })
  it('filtre par mois', () => {
    expect(matchFilter(a, { month: '2026-06' })).toBe(true)
    expect(matchFilter(a, { month: '2026-05' })).toBe(false)
  })
  it('filtre par bande de cote du 1er choix', () => {
    const moyen = COTE_BANDS.find((b) => b.key === 'moyen')
    expect(matchFilter(a, { coteMin: moyen.min, coteMax: moyen.max })).toBe(true) // 4.2 ∈ [3,7)
    const fav = COTE_BANDS.find((b) => b.key === 'fav')
    expect(matchFilter(a, { coteMin: fav.min, coteMax: fav.max })).toBe(false) // 4.2 ∉ [0,3)
  })
  it('rejette si la cote du 1er choix manque alors qu’on filtre par cote', () => {
    expect(matchFilter({ ...a, picks: [{ num: 5 }] }, { coteMin: 0, coteMax: 3 })).toBe(false)
  })
  it('combine plusieurs critères', () => {
    expect(matchFilter(a, { hippodrome: 'Vincennes', month: '2026-06' })).toBe(true)
    expect(matchFilter(a, { hippodrome: 'Vincennes', month: '2026-07' })).toBe(false)
  })
})
