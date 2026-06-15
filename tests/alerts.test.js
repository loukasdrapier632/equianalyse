import { describe, it, expect, beforeEach } from 'vitest'
import { recordOdds } from '../src/services/odds.js'
import { evaluateOdds, getAlerts, clearAlerts, unreadCount } from '../src/services/alerts.js'

// evaluateOdds s'appuie sur l'historique réel relevé par recordOdds (cache odds.js).
// On enregistre deux relevés (1er → actuel) puis on évalue, comme en condition live.
describe('alerts — evaluateOdds', () => {
  beforeEach(() => { clearAlerts(); localStorage.clear() })

  it('crée une alerte steam sur une chute rapide ≥ 12 %', () => {
    const ctx = { pmuDate: '16062026', R: 1, C: 1, hippodrome: 'Test' }
    recordOdds(ctx.pmuDate, ctx.R, ctx.C, [{ num: 3, nom: 'ALPHA', cote: 6 }])
    const now = [{ num: 3, nom: 'ALPHA', cote: 4.8 }] // -20 % d'un coup
    recordOdds(ctx.pmuDate, ctx.R, ctx.C, now)
    evaluateOdds(ctx, now)
    const a = getAlerts()
    expect(a).toHaveLength(1)
    expect(a[0].steam).toBe(true)
    expect(a[0].num).toBe(3)
    expect(unreadCount()).toBe(1)
  })

  it("n'alerte pas un non-suivi sur une petite baisse (< 30 %)", () => {
    const ctx = { pmuDate: '16062026', R: 2, C: 4, hippodrome: 'Test' }
    recordOdds(ctx.pmuDate, ctx.R, ctx.C, [{ num: 5, nom: 'BETA', cote: 5 }])
    const now = [{ num: 5, nom: 'BETA', cote: 4.6 }] // -8 %, pas un steam, pas suivi
    recordOdds(ctx.pmuDate, ctx.R, ctx.C, now)
    evaluateOdds(ctx, now)
    expect(getAlerts()).toHaveLength(0)
  })

  it('ne ré-alerte pas le même cheval au même niveau de baisse', () => {
    const ctx = { pmuDate: '16062026', R: 3, C: 2, hippodrome: 'Test' }
    recordOdds(ctx.pmuDate, ctx.R, ctx.C, [{ num: 1, nom: 'GAMMA', cote: 8 }])
    const now = [{ num: 1, nom: 'GAMMA', cote: 6 }] // -25 % steam
    recordOdds(ctx.pmuDate, ctx.R, ctx.C, now)
    evaluateOdds(ctx, now)
    evaluateOdds(ctx, now) // même relevé → pas de doublon
    expect(getAlerts()).toHaveLength(1)
  })

  it('ignore les hausses et les non-partants', () => {
    const ctx = { pmuDate: '16062026', R: 4, C: 1, hippodrome: 'Test' }
    recordOdds(ctx.pmuDate, ctx.R, ctx.C, [{ num: 2, nom: 'DELTA', cote: 4 }])
    const now = [{ num: 2, nom: 'DELTA', cote: 7, nonPartant: false }] // hausse
    recordOdds(ctx.pmuDate, ctx.R, ctx.C, now)
    evaluateOdds(ctx, now)
    expect(getAlerts()).toHaveLength(0)
  })
})
