import { describe, it, expect } from 'vitest'
import { betWon, BET_TYPES, betDef } from '../src/services/journal.js'

// Arrivée : 1er = 5, 2e = 3, 3e = 8, 4e = 1, 5e = 2
const arr = [5, 3, 8, 1, 2].map((num, i) => ({ position: i + 1, num }))

describe('betWon — types de paris', () => {
  it('Gagnant', () => {
    expect(betWon('Gagnant', [5], arr, 12)).toBe(true)
    expect(betWon('Gagnant', [3], arr, 12)).toBe(false)
  })
  it('Placé (3 placés si ≥ 8 partants, 2 sinon)', () => {
    expect(betWon('Placé', [8], arr, 12)).toBe(true) // 3e
    expect(betWon('Placé', [8], arr, 6)).toBe(false) // 6 partants → 2 placés
    expect(betWon('Placé', [3], arr, 6)).toBe(true)
  })
  it('Couplé (2 premiers, désordre)', () => {
    expect(betWon('Couplé', [3, 5], arr, 12)).toBe(true)
    expect(betWon('Couplé', [5, 8], arr, 12)).toBe(false)
  })
  it('Couplé Ordre (ordre exact)', () => {
    expect(betWon('Couplé Ordre', [5, 3], arr, 12)).toBe(true)
    expect(betWon('Couplé Ordre', [3, 5], arr, 12)).toBe(false)
  })
  it('Couplé Placé (les 2 dans les placés)', () => {
    expect(betWon('Couplé Placé', [5, 8], arr, 12)).toBe(true) // 1er & 3e placés
    expect(betWon('Couplé Placé', [5, 1], arr, 12)).toBe(false) // 1 est 4e
  })
  it('Trio / Tiercé (3 premiers désordre)', () => {
    expect(betWon('Trio', [8, 5, 3], arr, 12)).toBe(true)
    expect(betWon('Tiercé', [5, 3, 1], arr, 12)).toBe(false) // 1 est 4e
  })
  it('Quarté / Quinté', () => {
    expect(betWon('Quarté', [5, 3, 8, 1], arr, 12)).toBe(true)
    expect(betWon('Quinté', [5, 3, 8, 1, 2], arr, 12)).toBe(true)
    expect(betWon('Quinté', [5, 3, 8, 1, 9], arr, 12)).toBe(false)
  })
  it('2 sur 4 (≥ 2 de la sélection dans les 4 premiers)', () => {
    expect(betWon('2 sur 4', [5, 3, 11, 12], arr, 12)).toBe(true) // 5 et 3 dans le top 4
    expect(betWon('2 sur 4', [2, 11, 12, 13], arr, 12)).toBe(false) // seul 2 placé mais 5e
  })
  it('Multi (4 de la sélection dans les 4 premiers)', () => {
    expect(betWon('Multi', [5, 3, 8, 1], arr, 12)).toBe(true)
    expect(betWon('Multi', [5, 3, 8, 2], arr, 12)).toBe(false) // 2 est 5e
  })
  it('Pick 5 (5 dans les 5 premiers)', () => {
    expect(betWon('Pick 5', [5, 3, 8, 1, 2], arr, 12)).toBe(true)
    expect(betWon('Pick 5', [5, 3, 8, 1, 9], arr, 12)).toBe(false)
  })
})

describe('catalogue BET_DEFS', () => {
  it('inclut les nouveaux types avec un nb de chevaux cohérent', () => {
    expect(BET_TYPES).toContain('Trio')
    expect(BET_TYPES).toContain('2 sur 4')
    expect(BET_TYPES).toContain('Multi')
    expect(BET_TYPES).toContain('Pick 5')
    expect(betDef('Trio').picks).toBe(3)
    expect(betDef('Pick 5').picks).toBe(5)
    expect(betDef('Gagnant').family).toBe('E_SIMPLE_GAGNANT')
  })
})
