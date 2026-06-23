import { describe, it, expect } from 'vitest'
import { combinations, rankCandidates, buildTickets } from '../src/services/tickets.js'

const field = Array.from({ length: 12 }, (_, i) => ({
  num: i + 1,
  nom: `Cheval ${i + 1}`,
  score: 90 - i * 5, // décroissant
  cote: 2 + i,
}))

describe('combinations', () => {
  it('C(n,k) classique', () => {
    expect(combinations(5, 2)).toBe(10)
    expect(combinations(6, 3)).toBe(20)
    expect(combinations(4, 4)).toBe(1)
  })
  it('0 si k hors bornes', () => {
    expect(combinations(3, 5)).toBe(0)
    expect(combinations(3, -1)).toBe(0)
  })
})

describe('rankCandidates', () => {
  it('garde les partants notés, triés par score décroissant', () => {
    const c = rankCandidates([
      { num: 1, score: 30 },
      { num: 2, score: null },
      { num: 3, score: 80 },
    ])
    expect(c.map((x) => x.num)).toEqual([3, 1])
  })
})

describe('buildTickets', () => {
  it('génère des tickets tenant dans le budget', () => {
    const tickets = buildTickets(field, { budget: 10 })
    expect(tickets.length).toBeGreaterThan(0)
    for (const t of tickets) {
      expect(t.cost).toBeLessThanOrEqual(10)
      expect(t.combos).toBe(combinations(t.size, t.k))
      expect(t.horses.length).toBe(t.size)
    }
  })
  it('un plus gros budget élargit le champ', () => {
    const small = buildTickets(field, { budget: 5, types: ['tierce'] })[0]
    const big = buildTickets(field, { budget: 50, types: ['tierce'] })[0]
    expect(big.size).toBeGreaterThan(small.size)
  })
  it('filtre par type demandé', () => {
    const t = buildTickets(field, { budget: 20, types: ['couple'] })
    expect(t.every((x) => x.id === 'couple')).toBe(true)
  })
  it('rien si pas assez de partants pour le type', () => {
    const t = buildTickets(field.slice(0, 2), { budget: 100 })
    expect(t.length).toBe(0)
  })
})
