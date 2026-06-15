import { describe, it, expect } from 'vitest'
import { classifyOddsTrend } from '../src/services/odds.js'
import { hippoCoords, makeFitter, FRANCE_OUTLINE } from '../src/services/geo.js'

const T0 = 1_700_000_000_000
const at = (min) => T0 + min * 60_000

describe('classifyOddsTrend — steam vs dérive', () => {
  it('renvoie null sans mouvement', () => {
    expect(classifyOddsTrend([{ ts: at(0), cote: 4 }], 4, at(1))).toBeNull()
    expect(classifyOddsTrend([{ ts: at(0), cote: 4 }, { ts: at(5), cote: 4 }], 4, at(6))).toBeNull()
  })

  it('détecte un steam : chute rapide ≥ 12 % sur un pas court', () => {
    const hist = [{ ts: at(0), cote: 6 }, { ts: at(3), cote: 4.8 }] // -20 % en 3 min
    const r = classifyOddsTrend(hist, 4.8, at(4))
    expect(r.direction).toBe('down')
    expect(r.steam).toBe(true)
    expect(Math.round(r.dropPct * 100)).toBe(20)
  })

  it("ne déclenche PAS de steam sur une dérive lente", () => {
    // -10 % étalé sur 40 min, par petits pas → baisse mais pas steam
    const hist = [
      { ts: at(0), cote: 5.0 }, { ts: at(10), cote: 4.9 },
      { ts: at(25), cote: 4.7 }, { ts: at(40), cote: 4.5 },
    ]
    const r = classifyOddsTrend(hist, 4.5, at(41))
    expect(r.direction).toBe('down')
    expect(r.steam).toBe(false)
  })

  it('une hausse n’est jamais un steam', () => {
    const hist = [{ ts: at(0), cote: 4 }, { ts: at(2), cote: 6 }]
    const r = classifyOddsTrend(hist, 6, at(3))
    expect(r.direction).toBe('up')
    expect(r.steam).toBe(false)
  })
})

describe('geo — coordonnées & projection', () => {
  it('retrouve les hippodromes par libellé tolérant', () => {
    expect(hippoCoords('VINCENNES')).not.toBeNull()
    expect(hippoCoords('Marseille-Borély')).not.toBeNull()
    expect(hippoCoords('CAGNES-SUR-MER')).not.toBeNull()
    expect(hippoCoords('PARISLONGCHAMP')).not.toBeNull()
  })
  it('renvoie null pour un hippodrome inconnu/étranger', () => {
    expect(hippoCoords('SHA TIN (HONG KONG)')).toBeNull()
    expect(hippoCoords('')).toBeNull()
  })
  it('makeFitter projette dans la viewBox et garde la cohérence géographique', () => {
    const fit = makeFitter(FRANCE_OUTLINE, 480, 460)
    const lille = fit(50.6, 3.1)
    const marseille = fit(43.3, 5.4)
    // bornes de la viewBox respectées
    for (const p of [lille, marseille]) {
      expect(p.x).toBeGreaterThanOrEqual(0)
      expect(p.x).toBeLessThanOrEqual(480)
      expect(p.y).toBeGreaterThanOrEqual(0)
      expect(p.y).toBeLessThanOrEqual(460)
    }
    // le nord (Lille) est plus haut que le sud (Marseille) → y plus petit
    expect(lille.y).toBeLessThan(marseille.y)
  })
})
