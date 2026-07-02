import { describe, it, expect } from 'vitest'
import { filterHomonymFamily, buildConfrontations } from '../src/services/history.js'
import { localISO } from '../src/utils/dates.js'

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

// Lignes d'index pmu_perf simulant 3 partants du jour : ALPHA et BRAVO se sont
// rencontrés 2 fois (ALPHA devant les 2 fois), CHARLIE une fois avec ALPHA.
const row = (date, r, c, cheval, rang, extra = {}) => ({
  date, r, c, hippodrome: 'VINCENNES', distance: 2100, discipline: 'ATTELE',
  cheval, cheval_norm: cheval.toLowerCase(), rang, cote: null, ...extra,
})
const ROWS = [
  row('2026-06-01', 1, 1, 'ALPHA', 1), row('2026-06-01', 1, 1, 'BRAVO', 4),
  row('2026-05-01', 2, 3, 'ALPHA', 2), row('2026-05-01', 2, 3, 'BRAVO', 5), row('2026-05-01', 2, 3, 'CHARLIE', 1),
  row('2026-04-01', 1, 2, 'ALPHA', 3), // seul → pas une rencontre
  row('2026-03-01', 4, 4, 'BRAVO', null), row('2026-03-01', 4, 4, 'CHARLIE', 2), // BRAVO sans rang → rencontre affichée, duel non compté
]

describe('buildConfrontations', () => {
  it('regroupe par course passée et ne garde que les rencontres à ≥ 2 partants', () => {
    const { meetings } = buildConfrontations(ROWS)
    expect(meetings).toHaveLength(3)
    // Tri antichronologique
    expect(meetings.map((m) => m.date)).toEqual(['2026-06-01', '2026-05-01', '2026-03-01'])
    // Chevaux triés par rang dans chaque rencontre (sans rang → dernier)
    expect(meetings[1].runners.map((r) => r.nom)).toEqual(['CHARLIE', 'ALPHA', 'BRAVO'])
    expect(meetings[2].runners.map((r) => r.nom)).toEqual(['CHARLIE', 'BRAVO'])
  })

  it('calcule les duels (les deux classés uniquement), plus disputés d’abord', () => {
    const { duels } = buildConfrontations(ROWS)
    const ab = duels.find((d) => [d.a, d.b].includes('ALPHA') && [d.a, d.b].includes('BRAVO'))
    expect(ab.total).toBe(2)
    const alphaWins = ab.a === 'ALPHA' ? ab.aWins : ab.bWins
    expect(alphaWins).toBe(2)
    // BRAVO/CHARLIE du 2026-03-01 : BRAVO non classé → duel non compté
    const bc = duels.find((d) => [d.a, d.b].includes('CHARLIE') && [d.a, d.b].includes('BRAVO'))
    expect(bc.total).toBe(1) // seulement la rencontre du 2026-05-01
    expect(duels[0].total).toBe(2) // le plus disputé d'abord
  })

  it('écarte les homonymes de l’autre famille quand `galop` est imposé', () => {
    const rows = [...ROWS, row('2026-06-10', 5, 5, 'ALPHA', 1, { discipline: 'PLAT' }), row('2026-06-10', 5, 5, 'BRAVO', 2, { discipline: 'PLAT' })]
    expect(buildConfrontations(rows, { galop: false }).meetings).toHaveLength(3)
    expect(buildConfrontations(rows, { galop: true }).meetings).toHaveLength(1)
  })
})

describe('localISO', () => {
  it('renvoie la date LOCALE (pas UTC) au format AAAA-MM-JJ', () => {
    // 00h30 heure locale : toISOString() rendrait la veille en été (UTC+2).
    const base = new Date(2026, 6, 3, 0, 30) // 3 juillet 2026, 00:30 local
    expect(localISO(0, base)).toBe('2026-07-03')
  })
  it('applique le décalage en jours (y compris passage de mois)', () => {
    const base = new Date(2026, 6, 31, 12, 0)
    expect(localISO(1, base)).toBe('2026-08-01')
    expect(localISO(-31, base)).toBe('2026-06-30')
  })
})
