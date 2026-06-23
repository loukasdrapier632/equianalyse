import { describe, it, expect } from 'vitest'
import { raceProbabilities, impliedProb, valueBet, scoreReason, valueBadge, racePace, paceBadge, paceEdgeForStyle } from '../src/services/explain.js'

const rows = [
  { num: 1, score: 60 },
  { num: 2, score: 30 },
  { num: 3, score: 10 },
  { num: 4, score: null },
  { num: 5, score: 0 },
]

describe('raceProbabilities', () => {
  it('normalise les scores en proba qui somme à 1', () => {
    const p = raceProbabilities(rows)
    expect(p.get(1)).toBeCloseTo(0.6, 6)
    expect(p.get(2)).toBeCloseTo(0.3, 6)
    expect(p.get(3)).toBeCloseTo(0.1, 6)
    const sum = [...p.values()].reduce((s, x) => s + x, 0)
    expect(sum).toBeCloseTo(1, 6)
  })
  it('ignore les partants sans score ou à 0', () => {
    const p = raceProbabilities(rows)
    expect(p.has(4)).toBe(false)
    expect(p.has(5)).toBe(false)
  })
  it('renvoie une map vide si aucun score', () => {
    expect(raceProbabilities([{ num: 1, score: null }]).size).toBe(0)
  })
})

describe('impliedProb', () => {
  it('1/cote pour une cote valide', () => {
    expect(impliedProb(4)).toBeCloseTo(0.25, 6)
  })
  it('null pour cote absente ou ≤ 1', () => {
    expect(impliedProb(null)).toBeNull()
    expect(impliedProb(1)).toBeNull()
  })
})

describe('valueBet', () => {
  it('signale une value quand notre proba bat nettement le marché', () => {
    // estP 0,40 vs cote 4 (impP 0,25) : ratio 1,6, ev = 0,40*4-1 = +60 %
    const v = valueBet(0.4, 4)
    expect(v).not.toBeNull()
    expect(v.ev).toBe(60)
    expect(v.level).toBe('strong')
  })
  it('niveau light pour une value modérée', () => {
    // estP 0,33 vs cote 4 (impP 0,25) : ratio 1,32, ev = +32 %
    const v = valueBet(0.33, 4)
    expect(v).not.toBeNull()
    expect(v.level).toBe('light')
  })
  it('pas de value si le marché est aligné ou meilleur', () => {
    expect(valueBet(0.25, 4)).toBeNull() // pile la proba marché
    expect(valueBet(0.2, 4)).toBeNull() // marché plus optimiste
  })
  it('null si données manquantes', () => {
    expect(valueBet(null, 4)).toBeNull()
    expect(valueBet(0.5, null)).toBeNull()
  })
})

describe('scoreReason', () => {
  it('agrège les facteurs positifs en une ligne', () => {
    const r = { isFav: true, isBestElo: true, elo: 1500, forme: 0.7 }
    const res = scoreReason(r, {})
    expect(res.line).toMatch(/^Favori du marché/)
    expect(res.factors).toContain('en forme')
    expect(res.factors.length).toBeLessThanOrEqual(3)
  })
  it('intègre les conditions de course depuis l’historique', () => {
    // 5 sorties dont 4 podiums sur 2000-2400 m -> distance favorable
    const history = [
      { position: 1, distance: 2100, terrain: 'bon', hippodrome: 'A', iso: '2026-01-01' },
      { position: 2, distance: 2200, terrain: 'bon', hippodrome: 'A', iso: '2026-02-01' },
      { position: 3, distance: 2300, terrain: 'bon', hippodrome: 'A', iso: '2026-03-01' },
      { position: 8, distance: 1400, terrain: 'bon', hippodrome: 'B', iso: '2026-04-01' },
      { position: 9, distance: 1500, terrain: 'bon', hippodrome: 'B', iso: '2026-05-01' },
    ]
    const res = scoreReason({ history }, { cond: { distance: 2200 } })
    expect(res).not.toBeNull()
    expect(res.line.toLowerCase()).toMatch(/distance/)
  })
  it('renvoie null si aucun facteur saillant', () => {
    expect(scoreReason({ isFav: false, forme: 0.2 }, {})).toBeNull()
  })
  it('mentionne la value quand fournie', () => {
    const res = scoreReason({ isFav: true }, { value: { level: 'strong' } })
    expect(res.factors).toContain('belle value à la cote')
  })
})

describe('valueBadge', () => {
  it('produit un libellé avec l’EV', () => {
    expect(valueBadge({ level: 'strong', ev: 60 }).label).toBe('📈 Value +60%')
  })
  it('null sans value', () => {
    expect(valueBadge(null)).toBeNull()
  })
})

describe('racePace', () => {
  it('train soutenu quand beaucoup de meneurs -> avantage finisseurs', () => {
    const p = racePace(['meneur', 'meneur', 'meneur', 'suiveur', 'finisseur'])
    expect(p.pace).toBe('fast')
    expect(p.favors).toBe('finisseurs')
    expect(p.leaders).toBe(3)
  })
  it('train lent quand peu de meneurs -> avantage pointeurs', () => {
    const p = racePace(['suiveur', 'finisseur', 'finisseur', 'suiveur', 'finisseur'])
    expect(p.pace).toBe('slow')
    expect(p.favors).toBe('pointeurs')
  })
  it('null si trop peu de styles connus', () => {
    expect(racePace(['meneur', null, null])).toBeNull()
  })
})

describe('paceEdgeForStyle', () => {
  it('train rapide avantage les finisseurs', () => {
    expect(paceEdgeForStyle({ pace: 'fast' }, 'finisseur')).toBe('plus')
    expect(paceEdgeForStyle({ pace: 'fast' }, 'meneur')).toBe('moins')
  })
  it('train lent avantage les meneurs', () => {
    expect(paceEdgeForStyle({ pace: 'slow' }, 'meneur')).toBe('plus')
  })
  it('null si pace ou style absent', () => {
    expect(paceEdgeForStyle(null, 'meneur')).toBeNull()
    expect(paceEdgeForStyle({ pace: 'fast' }, null)).toBeNull()
  })
})

describe('paceBadge', () => {
  it('badge selon le train', () => {
    expect(paceBadge({ pace: 'fast' }).short).toBe('Train soutenu')
    expect(paceBadge(null)).toBeNull()
  })
})
