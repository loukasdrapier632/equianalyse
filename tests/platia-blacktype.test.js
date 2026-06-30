import { describe, it, expect } from 'vitest'
import { computeBlackType } from '../server/platia/bilan.mjs'

describe('computeBlackType', () => {
  // Galileo : signalé ⭐ souche black-type lors d'une course d'inédits, puis gagne
  // une course à CONDITIONS plus tard → black-type confirmé.
  const inedit = {
    date: '2026-06-20', reunion: 1, course: 1, algo: 'inedits',
    hippodrome: 'Chantilly', libelle: 'Inédits',
    partants: [
      { numPmu: 1, nom: 'Galileo', mere: 'Urban Sea', pere: 'Sadler’s Wells', cote: 5, souche: { note: 5, label: 'Souche black-type' } },
      // Cheval noté mais SANS label (note < seuil / confiance faible) : pas signalé.
      { numPmu: 2, nom: 'Quelconque', mere: 'Jument X', pere: 'Etalon Y', cote: 8, souche: { note: 2, label: null } },
    ],
  }
  const conditions = {
    date: '2026-06-24', reunion: 3, course: 2, algo: 'conditions',
    hippodrome: 'Deauville', libelle: 'Listed',
    partants: [
      { numPmu: 4, nom: 'Galileo', mere: 'Urban Sea', pere: 'Sadler’s Wells', cote: 3 },
    ],
  }
  const results = {
    '2026-06-20_1_1': { arrivee: [3, 1, 7] }, // Galileo 2e à ses débuts
    '2026-06-24_3_2': { arrivee: [4, 9, 5] }, // Galileo gagne la conditions
  }
  const resultOf = (a) => results[`${a.date}_${a.reunion}_${a.course}`]
  const r = computeBlackType([inedit, conditions], resultOf)

  it('ne suit que les chevaux signalés ⭐ (label posé)', () => {
    expect(r.n).toBe(1)
    expect(r.chevaux[0].nom).toBe('Galileo')
  })

  it('agrège le palmarès du cheval sur toutes ses sorties archivées', () => {
    const g = r.chevaux[0]
    expect(g).toMatchObject({ juges: 2, gagnants: 1, top3: 2, note: 5, meilleurRang: 1 })
  })

  it('marque « confirmé » une victoire/placé en course à conditions', () => {
    expect(r.chevaux[0].blackTypeGagne).toBe(true)
    expect(r.confirmes).toBe(1)
  })

  it('ne confirme pas un placé hors course à conditions', () => {
    const r2 = computeBlackType([inedit], resultOf) // seulement la course d'inédits
    expect(r2.n).toBe(1)
    expect(r2.confirmes).toBe(0)
    expect(r2.chevaux[0].blackTypeGagne).toBe(false)
  })
})
