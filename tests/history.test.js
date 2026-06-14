import { describe, it, expect } from 'vitest'
import { filterHomonymFamily } from '../src/services/history.js'

// Cas réel : deux chevaux homonymes « HABIBI » dans l'index PMU (keyé par nom seul),
// un galopeur (PLAT) et un trotteur (ATTELE). Tri par date DÉCROISSANTE.
const HABIBI = [
  { date: '2026-05-10', discipline: 'PLAT' },
  { date: '2026-04-05', discipline: 'ATTELE' },
  { date: '2026-03-24', discipline: 'PLAT' },
  { date: '2026-01-10', discipline: 'ATTELE' },
  { date: '2025-12-08', discipline: 'ATTELE' },
  { date: '2025-11-27', discipline: 'PLAT' },
  { date: '2025-11-23', discipline: 'ATTELE' },
  { date: '2025-10-25', discipline: 'PLAT' },
]

describe('filterHomonymFamily', () => {
  it('cheval sans famille imposée : déduit la famille de la course la plus récente', () => {
    // La + récente est PLAT (galop) → ne garde que le galopeur, écarte les ATTELE.
    const out = filterHomonymFamily('cheval', HABIBI, null)
    expect(out).toHaveLength(4)
    expect(out.every((p) => p.discipline === 'PLAT')).toBe(true)
  })

  it('cheval dont la + récente est du trot : ne garde que le trotteur', () => {
    const trotFirst = [{ date: '2026-06-01', discipline: 'ATTELE' }, ...HABIBI]
    const out = filterHomonymFamily('cheval', trotFirst, null)
    expect(out.every((p) => !/^(PLAT|HAIE|STEEPLE|CROSS|OBSTACLE)/.test(p.discipline))).toBe(true)
    expect(out).toHaveLength(5)
  })

  it('cheval avec famille galop imposée : écarte le trot quelle que soit la + récente', () => {
    const out = filterHomonymFamily('cheval', HABIBI, true)
    expect(out).toHaveLength(4)
    expect(out.every((p) => p.discipline === 'PLAT')).toBe(true)
  })

  it('cheval avec famille trot imposée : écarte le galop', () => {
    const out = filterHomonymFamily('cheval', HABIBI, false)
    expect(out.every((p) => p.discipline === 'ATTELE')).toBe(true)
  })

  it('garde les lignes sans discipline (donnée manquante, non filtrable)', () => {
    const mixed = [{ date: '2026-05-10', discipline: 'PLAT' }, { date: '2026-04-01', discipline: '' }]
    const out = filterHomonymFamily('cheval', mixed, true)
    expect(out).toHaveLength(2)
  })

  it('personne (jockey) : jamais filtrée — un jockey monte trot ET galop', () => {
    const out = filterHomonymFamily('jockey', HABIBI, null)
    expect(out).toHaveLength(HABIBI.length)
  })
})
