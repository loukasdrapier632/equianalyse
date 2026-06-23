import { describe, it, expect } from 'vitest'
import { pickTopCoups } from '../server/platia/digest.mjs'

const coupsSurs = [
  { reunion: 1, course: 1, num: 3, score: 72 },
  { reunion: 1, course: 2, num: 5, score: 80 },
  { reunion: 2, course: 4, num: 7, score: 70 },
  { reunion: 2, course: 5, num: 2, score: 69 },
]
const values = [
  { reunion: 1, course: 1, num: 3, edge: 0.12 }, // gros edge -> bonus
  { reunion: 2, course: 4, num: 7, edge: 0.02 }, // petit edge
]

describe('pickTopCoups', () => {
  it('limite au top 3 par priorité', () => {
    const top = pickTopCoups(coupsSurs, values)
    expect(top.length).toBe(3)
  })
  it('le bonus value fait remonter un coup sûr sous-coté', () => {
    const top = pickTopCoups(coupsSurs, values)
    // R1C1 (score 72 + bonus ~12 = ~84) doit passer devant R1C2 (score 80).
    expect(top[0].reunion).toBe(1)
    expect(top[0].course).toBe(1)
    expect(top[0].isValue).toBe(true)
    expect(top[0].edge).toBe(0.12)
  })
  it('marque isValue=false sans edge', () => {
    const top = pickTopCoups(coupsSurs, values)
    const r1c2 = top.find((t) => t.course === 2)
    expect(r1c2.isValue).toBe(false)
    expect(r1c2.edge).toBeNull()
  })
  it('robuste aux entrées vides', () => {
    expect(pickTopCoups([], [])).toEqual([])
    expect(pickTopCoups(coupsSurs, null).length).toBe(3)
  })
})
