import { describe, it, expect } from 'vitest'
import { mergeValue, bucketize } from '../src/services/storage.js'

describe('mergeValue — réconciliation PC <-> iPhone', () => {
  it('appareil vide ne perd pas les données du cloud (local absent → distant)', () => {
    const remote = { CHEVAL: { nom: 'CHEVAL', addedAt: '2026-06-10T10:00:00Z', notes: [] } }
    expect(mergeValue(undefined, remote)).toEqual(remote)
  })

  it('données locales jamais poussées remontent (distant absent → local)', () => {
    const local = { CHEVAL: { nom: 'CHEVAL', addedAt: '2026-06-10T10:00:00Z', notes: [] } }
    expect(mergeValue(local, undefined)).toEqual(local)
  })

  it('objets : union des clés des deux appareils', () => {
    const local = { A: { addedAt: '2026-06-10T10:00:00Z' } }
    const remote = { B: { addedAt: '2026-06-11T10:00:00Z' } }
    expect(mergeValue(local, remote)).toEqual({
      A: { addedAt: '2026-06-10T10:00:00Z' },
      B: { addedAt: '2026-06-11T10:00:00Z' },
    })
  })

  it('objets : sur une clé en conflit, la version la plus récente gagne', () => {
    const local = { R1: { stars: 5, updatedAt: '2026-06-12T10:00:00Z' } }
    const remote = { R1: { stars: 2, updatedAt: '2026-06-11T10:00:00Z' } }
    expect(mergeValue(local, remote).R1.stars).toBe(5)
    // et l'inverse
    const local2 = { R1: { stars: 5, updatedAt: '2026-06-10T10:00:00Z' } }
    const remote2 = { R1: { stars: 2, updatedAt: '2026-06-11T10:00:00Z' } }
    expect(mergeValue(local2, remote2).R1.stars).toBe(2)
  })

  it('tableaux (journal) : union par id sans doublon', () => {
    const local = [{ id: 'a', placedAt: '2026-06-10T10:00:00Z' }, { id: 'b', placedAt: '2026-06-11T10:00:00Z' }]
    const remote = [{ id: 'a', placedAt: '2026-06-10T10:00:00Z' }, { id: 'c', placedAt: '2026-06-12T10:00:00Z' }]
    const merged = mergeValue(local, remote)
    expect(merged.map((x) => x.id).sort()).toEqual(['a', 'b', 'c'])
  })

  it('tableaux : un pari réglé (plus récent) remplace sa version en attente', () => {
    const remote = [{ id: 'a', status: 'pending', placedAt: '2026-06-10T10:00:00Z' }]
    const local = [{ id: 'a', status: 'won', placedAt: '2026-06-10T10:00:00Z', settledAt: '2026-06-10T15:00:00Z' }]
    const merged = mergeValue(local, remote)
    expect(merged).toHaveLength(1)
    expect(merged[0].status).toBe('won')
  })
})

describe('bucketize — découpage horsesDB pour la sync cloud', () => {
  // Réassemble des buckets comme le fait syncFromSupabase.
  const reassemble = (buckets) => Object.assign({}, ...buckets)

  it('répartit puis réassemble sans perte (round-trip)', () => {
    const db = {}
    for (let i = 0; i < 200; i++) db[`CHEVAL ${i}`] = { nom: `CHEVAL ${i}`, derniereVue: '2026-06-15' }
    const buckets = bucketize(db, 32)
    expect(buckets).toHaveLength(32)
    expect(reassemble(buckets)).toEqual(db)
  })

  it('place une même clé toujours dans le même bucket (déterministe)', () => {
    const a = bucketize({ 'TORNADE BLEUE': 1, 'KER': 2 }, 32)
    const b = bucketize({ 'TORNADE BLEUE': 9, 'AUTRE': 3 }, 32)
    const idxA = a.findIndex((bk) => 'TORNADE BLEUE' in bk)
    const idxB = b.findIndex((bk) => 'TORNADE BLEUE' in bk)
    expect(idxA).toBe(idxB)
  })

  it('gère un objet vide', () => {
    expect(bucketize({}, 8)).toHaveLength(8)
    expect(reassemble(bucketize({}, 8))).toEqual({})
  })
})
