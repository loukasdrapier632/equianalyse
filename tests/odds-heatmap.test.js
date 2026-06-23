import { describe, it, expect } from 'vitest'
import { buildHeatmap } from '../src/services/odds.js'

describe('buildHeatmap', () => {
  const series = [
    { num: 1, nom: 'A', hist: [{ ts: 100, cote: 4 }, { ts: 200, cote: 3 }, { ts: 300, cote: 2.5 }] }, // baisse
    { num: 2, nom: 'B', hist: [{ ts: 100, cote: 5 }, { ts: 300, cote: 6 }] }, // hausse
    { num: 3, nom: 'C', hist: [{ ts: 200, cote: 8 }] }, // entre en cours
  ]

  it('aligne les séries sur l’union des instants', () => {
    const h = buildHeatmap(series)
    expect(h.times).toEqual([100, 200, 300])
    expect(h.rows.length).toBe(3)
    h.rows.forEach((r) => expect(r.cells.length).toBe(3))
  })

  it('forward-fill la cote et calcule la variation relative', () => {
    const h = buildHeatmap(series)
    const a = h.rows.find((r) => r.num === 1)
    expect(a.cells[0].cote).toBe(4)
    expect(a.cells[2].cote).toBe(2.5)
    expect(a.cells[2].deltaPct).toBeCloseTo((2.5 - 4) / 4, 6)
  })

  it('laisse vide avant le 1er relevé d’un partant', () => {
    const h = buildHeatmap(series)
    const c = h.rows.find((r) => r.num === 3)
    expect(c.cells[0].cote).toBeNull() // avant ts=200
    expect(c.cells[1].cote).toBe(8)
  })

  it('trie la plus grosse baisse en premier', () => {
    const h = buildHeatmap(series)
    expect(h.rows[0].num).toBe(1) // A baisse le plus
  })

  it('null si moins de 2 séries exploitables', () => {
    expect(buildHeatmap([{ num: 1, nom: 'A', hist: [{ ts: 1, cote: 2 }] }])).toBeNull()
    expect(buildHeatmap([])).toBeNull()
  })
})
