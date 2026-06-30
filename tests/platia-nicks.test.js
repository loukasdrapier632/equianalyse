import { describe, it, expect } from 'vitest'
import { nickKey } from '../server/platia/nicks.mjs'
import { scoreOrigines, terrainParLignee } from '../server/platia/sires.mjs'

describe('nickKey', () => {
  it('compose une clé normalisée père|père de mère', () => {
    expect(nickKey('Galileo', 'Danehill')).toBe('GALILEO|DANEHILL')
  })
  it('normalise accents et casse de façon stable', () => {
    expect(nickKey('Le Havre', 'Anabaa')).toBe(nickKey('LE HAVRE', 'anabaa'))
  })
  it('renvoie null si un géniteur manque (croisement impossible)', () => {
    expect(nickKey('Galileo', null)).toBeNull()
    expect(nickKey('', 'Danehill')).toBeNull()
    expect(nickKey(null, null)).toBeNull()
  })
})

describe('scoreOrigines — croisement (nicking)', () => {
  const terrain = { bon: 4, souple: 4, lourd: 4, psf: 4 }
  const pere = { terrain, confiance: 5, resume: 'bon père' }
  const mere = { terrain, confiance: 5, resume: 'bonne mère' }
  const ratings = { GALILEO: pere, ROSE: mere }

  it('reste rétrocompatible : sans nick, score inchangé', () => {
    const a = scoreOrigines({ pere: 'Galileo', mere: 'Rose', pereMere: null }, ratings, 'bon')
    const b = scoreOrigines({ pere: 'Galileo', mere: 'Rose', pereMere: null }, ratings, 'bon', null)
    expect(a.score).toBe(b.score)
    expect(a.score).toBeGreaterThan(0)
  })

  it('un bon croisement tire le score vers le haut', () => {
    const sansNick = scoreOrigines({ pere: 'Galileo', mere: 'Rose', pereMere: 'Danehill' }, ratings, 'bon')
    const nick = { terrain: { bon: 5, souple: 5, lourd: 5, psf: 5 }, confiance: 5, resume: 'nick réputé' }
    const avecNick = scoreOrigines({ pere: 'Galileo', mere: 'Rose', pereMere: 'Danehill' }, ratings, 'bon', nick)
    expect(avecNick.score).toBeGreaterThan(sansNick.score)
    expect(avecNick.detail).toContain('croisement Galileo × Danehill')
  })

  it('un mauvais croisement tire le score vers le bas', () => {
    const sansNick = scoreOrigines({ pere: 'Galileo', mere: 'Rose', pereMere: 'Danehill' }, ratings, 'bon')
    const nick = { terrain: { bon: 0, souple: 0, lourd: 0, psf: 0 }, confiance: 5, resume: 'croisement raté' }
    const avecNick = scoreOrigines({ pere: 'Galileo', mere: 'Rose', pereMere: 'Danehill' }, ratings, 'bon', nick)
    expect(avecNick.score).toBeLessThan(sansNick.score)
  })

  it('le nick seul (géniteurs non notés) produit tout de même un score', () => {
    const nick = { terrain, confiance: 4, resume: 'nick connu' }
    const res = scoreOrigines({ pere: 'Inconnu', mere: 'Inconnue', pereMere: 'Inconnu2' }, {}, 'bon', nick)
    expect(res.score).not.toBeNull()
    expect(res.detail).toContain('croisement')
  })

  it('un nick de confiance nulle pèse peu (proche du neutre 50)', () => {
    const nick = { terrain: { bon: 5, souple: 5, lourd: 5, psf: 5 }, confiance: 0, resume: 'obscur' }
    const res = scoreOrigines({ pere: 'Inconnu', mere: 'Inconnue', pereMere: 'Inconnu2' }, {}, 'bon', nick)
    expect(res.score).toBe(50)
  })
})

describe('scoreOrigines — consanguinité (line-breeding)', () => {
  const terrain = { bon: 4, souple: 4, lourd: 4, psf: 4 }
  const pere = { terrain, confiance: 5, resume: 'bon père' }
  const ratings = { GALILEO: pere }
  const chevalArgs = ['bon', null] // bucketCible, nick

  it('un line-breeding réputé porteur tire le score vers le haut', () => {
    const sans = scoreOrigines({ pere: 'Galileo', mere: null, pereMere: null }, ratings, ...chevalArgs)
    const inb = { consanguinites: [{ ancetre: "Sadler's Wells", motif: '4x3' }], note: 5, confiance: 5, resume: 'line-breeding porteur' }
    const avec = scoreOrigines({ pere: 'Galileo', mere: null, pereMere: null }, ratings, 'bon', null, inb)
    expect(avec.score).toBeGreaterThan(sans.score)
    expect(avec.detail).toContain("consanguinité Sadler's Wells 4x3")
  })

  it('une duplication sur une non-influence (note basse) tire le score vers le bas', () => {
    const sans = scoreOrigines({ pere: 'Galileo', mere: null, pereMere: null }, ratings, ...chevalArgs)
    const inb = { consanguinites: [{ ancetre: 'Quidam', motif: '5x5' }], note: 0, confiance: 5, resume: 'consanguinité quelconque' }
    const avec = scoreOrigines({ pere: 'Galileo', mere: null, pereMere: null }, ratings, 'bon', null, inb)
    expect(avec.score).toBeLessThan(sans.score)
  })

  it('un pedigree OUVERT (aucun ancêtre dupliqué) ne change pas le score', () => {
    const sans = scoreOrigines({ pere: 'Galileo', mere: null, pereMere: null }, ratings, ...chevalArgs)
    const inbVide = { consanguinites: [], note: 2, confiance: 4, resume: 'pas de consanguinité notable' }
    const avec = scoreOrigines({ pere: 'Galileo', mere: null, pereMere: null }, ratings, 'bon', null, inbVide)
    expect(avec.score).toBe(sans.score)
  })

  it('la consanguinité seule (géniteurs non notés) produit tout de même un score', () => {
    const inb = { consanguinites: [{ ancetre: 'Northern Dancer', motif: '4x4' }], note: 4, confiance: 4, resume: 'connu' }
    const res = scoreOrigines({ pere: 'X', mere: 'Y', pereMere: 'Z' }, {}, 'bon', null, inb)
    expect(res.score).not.toBeNull()
    expect(res.detail).toContain('consanguinité')
  })
})

describe('terrainParLignee — repli pedigree quand le cheval débute sur le terrain', () => {
  const fort = { terrain: { bon: 1, souple: 3, lourd: 5, psf: 2 }, confiance: 5, resume: 'tape sur le lourd' }
  const ratings = { GALILEO: fort }

  it('estime l’aptitude par la lignée et l’escompte vers le neutre', () => {
    const direct = scoreOrigines({ pere: 'Galileo', mere: null, pereMere: null }, ratings, 'lourd')
    const ligne = terrainParLignee({ pere: 'Galileo', mere: null, pereMere: null }, ratings, 'lourd')
    // L'aptitude par lignée reste DU MÊME CÔTÉ de 50 que l'origine, mais atténuée.
    expect(ligne.score).toBeGreaterThan(50)
    expect(ligne.score).toBeLessThan(direct.score)
  })

  it('renvoie un score nul si aucun géniteur n’est noté', () => {
    expect(terrainParLignee({ pere: 'X', mere: 'Y', pereMere: 'Z' }, {}, 'lourd').score).toBeNull()
  })

  it('reste sous le neutre pour une lignée inadaptée au terrain', () => {
    const faible = { terrain: { bon: 5, souple: 4, lourd: 0, psf: 3 }, confiance: 5, resume: 'fuit le lourd' }
    const ligne = terrainParLignee({ pere: 'Galileo', mere: null, pereMere: null }, { GALILEO: faible }, 'lourd')
    expect(ligne.score).toBeLessThan(50)
  })
})
