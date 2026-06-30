import { describe, it, expect } from 'vitest'
import { inbreedingKey, inbreedingBadge } from '../server/platia/inbreeding.mjs'
import { lineageBadge } from '../server/platia/dams.mjs'

// === inbreeding.mjs : helpers purs (consanguinité / line-breeding) ==========
describe('inbreedingKey', () => {
  it('normalise le nom du cheval (accents / casse)', () => {
    expect(inbreedingKey('Étoile Filante')).toBe(inbreedingKey('etoile filante'))
  })
  it('renvoie null sans nom', () => {
    expect(inbreedingKey('')).toBeNull()
    expect(inbreedingKey(null)).toBeNull()
  })
})

describe('inbreedingBadge', () => {
  it('compose un libellé ancêtre + motif', () => {
    expect(inbreedingBadge({ consanguinites: [{ ancetre: "Sadler's Wells", motif: '4x3' }] }))
      .toBe("Sadler's Wells 4x3")
  })
  it('tombe sur le seul ancêtre si le motif manque', () => {
    expect(inbreedingBadge({ consanguinites: [{ ancetre: 'Northern Dancer' }] })).toBe('Northern Dancer')
  })
  it('renvoie null sans consanguinité notable', () => {
    expect(inbreedingBadge({ consanguinites: [] })).toBeNull()
    expect(inbreedingBadge(null)).toBeNull()
    expect(inbreedingBadge({})).toBeNull()
  })
})

// === dams.mjs : lineageBadge (black-type de la souche maternelle) ============
describe('lineageBadge', () => {
  it('pose le label « Souche black-type » au-delà de 4/5 avec confiance', () => {
    expect(lineageBadge({ blackType: 5, confiance: 4 })).toEqual({ note: 5, label: 'Souche black-type' })
    expect(lineageBadge({ blackType: 4, confiance: 2 })).toEqual({ note: 4, label: 'Souche black-type' })
  })
  it('renvoie la note sans label honorifique sous le seuil', () => {
    expect(lineageBadge({ blackType: 3, confiance: 5 })).toEqual({ note: 3, label: null })
  })
  it('n’honore pas une souche élevée mais peu fiable', () => {
    expect(lineageBadge({ blackType: 5, confiance: 1 })).toEqual({ note: 5, label: null })
  })
  it('renvoie null si la mère n’est pas notée ou le champ manque (cache ancien)', () => {
    expect(lineageBadge(null)).toBeNull()
    expect(lineageBadge({ confiance: 5 })).toBeNull() // entrée d’avant le champ blackType
    expect(lineageBadge({ terrain: { bon: 4 } })).toBeNull()
  })
})
