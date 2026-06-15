import { describe, it, expect } from 'vitest'
import { picks, scoreProbabilities, evaluateModel, calibrationBins, aggregate, pmuRange } from '../src/services/backtest.js'

const rows = [
  { num: 1, score: 70, cote: 2.5, elo: 1500 },
  { num: 2, score: 50, cote: 4.0, elo: 1600 },
  { num: 3, score: 30, cote: 10, elo: 1400 },
  { num: 4, score: null, cote: null, elo: null },
]

describe('picks', () => {
  it('désigne le favori de chaque stratégie', () => {
    const p = picks(rows)
    expect(p.score.num).toBe(1) // score max
    expect(p.cote.num).toBe(1) // cote min
    expect(p.elo.num).toBe(2) // ELO max
  })
  it('renvoie null si aucune donnée pour la stratégie', () => {
    const p = picks([{ num: 1, score: null, cote: null, elo: null }])
    expect(p.score).toBeNull()
    expect(p.cote).toBeNull()
    expect(p.elo).toBeNull()
  })
})

describe('scoreProbabilities', () => {
  it('normalise les scores en proba qui somme à 1', () => {
    const probs = scoreProbabilities(rows)
    const sum = probs.reduce((s, x) => s + x.p, 0)
    expect(sum).toBeCloseTo(1, 6)
    expect(probs.find((x) => x.num === 1).p).toBeCloseTo(70 / 150, 6)
    expect(probs.length).toBe(3) // le partant sans score est exclu
  })
  it('renvoie [] si aucun score', () => {
    expect(scoreProbabilities([{ num: 1, score: null }])).toEqual([])
  })
})

describe('evaluateModel', () => {
  it('évalue victoire et podium par stratégie', () => {
    // arrivée : 2e gagne, 1er fait 2e, 3e fait 3e
    const order = { 2: 1, 1: 2, 3: 3 }
    const e = evaluateModel(rows, order)
    expect(e.field).toBe(4)
    expect(e.strat.score.win).toBe(false) // favori-score = n°1, fait 2e
    expect(e.strat.score.top3).toBe(true)
    expect(e.strat.cote.win).toBe(false) // favori-cote = n°1
    expect(e.strat.elo.win).toBe(true) // favori-elo = n°2, gagne
    expect(e.strat.elo.top3).toBe(true)
    // probs : le gagnant (n°2) marqué won=1
    expect(e.probs.find((x) => Math.abs(x.p - 50 / 150) < 1e-6).won).toBe(1)
  })
})

describe('calibrationBins', () => {
  it('regroupe par tranche et calcule prédit/observé', () => {
    const obs = [
      { p: 0.05, won: 0 }, { p: 0.06, won: 0 }, // tranche 0-10%
      { p: 0.55, won: 1 }, { p: 0.58, won: 0 }, // tranche 50-60%
    ]
    const bins = calibrationBins(obs, 10)
    expect(bins.length).toBe(2)
    const low = bins.find((b) => b.lo === 0)
    expect(low.count).toBe(2)
    expect(low.observed).toBe(0)
    const mid = bins.find((b) => b.lo === 0.5)
    expect(mid.count).toBe(2)
    expect(mid.observed).toBe(0.5)
    expect(mid.predicted).toBeCloseTo(0.565, 6)
  })
  it('place p=1 dans la dernière tranche', () => {
    const bins = calibrationBins([{ p: 1, won: 1 }], 10)
    expect(bins[0].lo).toBe(0.9)
  })
})

describe('aggregate', () => {
  it('agrège les taux par stratégie et le Brier', () => {
    const evals = [
      { field: 4, strat: { score: { win: true, top3: true }, cote: { win: false, top3: true }, elo: null }, probs: [{ p: 0.5, won: 1 }] },
      { field: 6, strat: { score: { win: false, top3: false }, cote: { win: true, top3: true }, elo: null }, probs: [{ p: 0.2, won: 0 }] },
    ]
    const a = aggregate(evals)
    expect(a.courses).toBe(2)
    expect(a.score.n).toBe(2)
    expect(a.score.winRate).toBe(0.5)
    expect(a.cote.winRate).toBe(0.5)
    expect(a.elo.n).toBe(0) // jamais renseigné
    expect(a.avgField).toBe(5)
    expect(a.baselineWin).toBeCloseTo(0.2, 6)
    expect(a.brier).toBeCloseTo(((0.5 - 1) ** 2 + (0.2 - 0) ** 2) / 2, 6)
  })
  it('gère 0 course sans planter', () => {
    const a = aggregate([])
    expect(a.courses).toBe(0)
    expect(a.score.winRate).toBeNull()
    expect(a.brier).toBeNull()
  })
})

describe('pmuRange', () => {
  it('génère les dates PMU (JJMMAAAA) à rebours', () => {
    expect(pmuRange('2026-06-14', 3)).toEqual(['14062026', '13062026', '12062026'])
  })
  it('1 jour = une seule date', () => {
    expect(pmuRange('2026-06-14', 1)).toEqual(['14062026'])
  })
})
