import { describe, it, expect } from 'vitest'
import { mergeSubs, buildDigestPayload, welcomePayload } from '../server/push.mjs'

const sub = (endpoint, extra = {}) => ({ endpoint, keys: { p256dh: 'p', auth: 'a' }, ...extra })

describe('mergeSubs', () => {
  it('déduplique par endpoint', () => {
    const out = mergeSubs([sub('https://a')], [sub('https://a'), sub('https://b')])
    expect(out.map((s) => s.endpoint).sort()).toEqual(['https://a', 'https://b'])
  })

  it('écarte les abonnements sans clés p256dh/auth', () => {
    const out = mergeSubs([], [{ endpoint: 'https://x' }, sub('https://y')])
    expect(out.map((s) => s.endpoint)).toEqual(['https://y'])
  })

  it('conserve le addedAt le plus ancien', () => {
    const out = mergeSubs([sub('https://a', { addedAt: 100 })], [sub('https://a', { addedAt: 50 })])
    expect(out[0].addedAt).toBe(50)
  })

  it('tolère des entrées nulles', () => {
    const out = mergeSubs([null, sub('https://a')], undefined)
    expect(out).toHaveLength(1)
  })
})

describe('buildDigestPayload', () => {
  const digest = {
    date: '2026-06-23',
    topCoups: [
      { reunion: 1, course: 2, num: 4, nom: 'ALPHA', famille: 'plat', isValue: true, edge: 0.12 },
      { reunion: 3, course: 1, num: 7, nom: 'BRAVO', famille: 'trot', isValue: false },
    ],
  }

  it('construit un titre + un corps multi-lignes', () => {
    const p = buildDigestPayload(digest)
    expect(p.title).toContain('Top 2')
    expect(p.body.split('\n')).toHaveLength(2)
    expect(p.tag).toBe('digest-2026-06-23')
  })

  it('annonce la value quand le cheval est sous-coté', () => {
    const p = buildDigestPayload(digest)
    expect(p.body).toContain('🥇')
    expect(p.body).toContain('value +12%')
    expect(p.body).not.toContain('value +0%') // le 2e n'est pas une value
  })

  it('renvoie null un jour sans top coup (pas de spam)', () => {
    expect(buildDigestPayload({ date: '2026-06-23', topCoups: [] })).toBeNull()
    expect(buildDigestPayload(null)).toBeNull()
  })

  it('pointe vers l’onglet Ma Journée', () => {
    expect(buildDigestPayload(digest).url).toBe('/?tab=majournee')
    expect(welcomePayload().url).toBe('/?tab=majournee')
  })
})
