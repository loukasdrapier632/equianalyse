// Algorithme « Malchance » : détection de gêne dans les comptes rendus
// officiels d'après-course (tournures réelles PMU/Geny).
import { describe, it, expect } from 'vitest'
import { analyseComment, estimateLengths, lengthBand } from '../src/services/malchance.js'

const labels = (a) => a.hits.map((h) => h.label)

describe('analyseComment', () => {
  it('détecte un incident franc (gêné) seul', () => {
    const a = analyseComment('A été gêné dans la ligne droite et a dû être repris.')
    expect(a.retenu).toBe(true)
    expect(labels(a)).toContain('Gêné')
    expect(a.score).toBeGreaterThanOrEqual(3)
  })

  it('cumule incident + fin de course forte', () => {
    const a = analyseComment("S'est trouvé enfermé à la corde puis termine en trombe une fois dégagé.")
    expect(a.retenu).toBe(true)
    expect(labels(a)).toEqual(expect.arrayContaining(['Enfermé', 'A fini fort']))
    expect(a.score).toBeGreaterThanOrEqual(4)
  })

  it('détecte le manque d’ouverture', () => {
    const a = analyseComment("N'a jamais trouvé l'ouverture et finit vite entre les chevaux.")
    expect(a.retenu).toBe(true)
    expect(labels(a)).toContain('Sans ouverture')
  })

  it('ignore les négations (« sans être gêné », « n’a pas été bousculé »)', () => {
    expect(analyseComment("S'impose facilement sans jamais être gêné.").retenu).toBe(false)
    expect(analyseComment("N'a pas été bousculé et a couru à sa place.").retenu).toBe(false)
  })

  it('ne retient pas une simple bonne fin de course (pas de gêne)', () => {
    const a = analyseComment('Termine bien pour prendre la troisième place.')
    expect(a.retenu).toBe(false)
  })

  it('retient le verdict explicite du commentateur', () => {
    const a = analyseComment('Aurait sans doute terminé plus près sans cet incident, à racheter.')
    expect(a.retenu).toBe(true)
    expect(labels(a)).toContain('Rachat mérité')
  })

  it('un même signal répété ne compte qu’une fois', () => {
    const a = analyseComment('Gêné au départ, encore gêné dans le tournant final.')
    expect(labels(a).filter((l) => l === 'Gêné')).toHaveLength(1)
    expect(a.score).toBe(3)
  })

  it('surligne les passages détectés (segments)', () => {
    const a = analyseComment('Bousculé au poteau des 400 mètres.')
    const hit = a.segments.filter((s) => s.hit).map((s) => s.text).join(' ')
    expect(hit.toLowerCase()).toContain('bousculé')
    expect(a.segments.map((s) => s.text).join('')).toBe('Bousculé au poteau des 400 mètres.')
  })

  // Faux positifs observés sur les comptes rendus réels du 01/07/2026.
  it('« s’est heurté à la ténacité de X » (figuré) n’est pas un choc', () => {
    const a = analyseComment("S'est heurté jusqu'au bout à la ténacité de JAKARTA TROIS.")
    expect(labels(a)).not.toContain('Heurté')
    expect(a.retenu).toBe(false)
  })

  it('« a coincé à mi-ligne droite » (= a faibli) n’est pas une gêne', () => {
    const a = analyseComment('Posté à proximité des animateurs, nez au vent, a coincé à mi-ligne droite.')
    expect(labels(a)).not.toContain('Coincé')
    expect(a.retenu).toBe(false)
  })

  // Vocabulaire réel trot/galop (corpus du 01/07/2026).
  it('parcours subi + fin de course = retenu (coudées franches, suspension, passage)', () => {
    const a1 = analyseComment('Sur une troisième ligne côté corde, a bien sprinté, sans avoir les coudées franches.')
    expect(a1.retenu).toBe(true)
    expect(labels(a1)).toEqual(expect.arrayContaining(['À l’étroit', 'A fini fort']))

    const a2 = analyseComment("A négocié le tournant final en suspension, avant de bien sprinter, sans parvenir à remonter.")
    expect(labels(a2)).toContain('Resté en suspension')

    const a3 = analyseComment("A bien jailli lorsqu'elle a eu le passage, sans parvenir à remonter totalement.")
    expect(a3.retenu).toBe(true)
    expect(labels(a3)).toContain('Attendu le passage')
  })

  it('temps perdu derrière un cheval à terre + terrain refait = retenu', () => {
    const a = analyseComment("A perdu du temps en tentant d'éviter une rivale à terre, puis a refait beaucoup de terrain, échouant de peu.")
    expect(a.retenu).toBe(true)
    expect(labels(a)).toEqual(expect.arrayContaining(['Temps perdu', 'Cheval à terre sur le parcours']))
  })

  it('« nez au vent » seul (poids 2) ne suffit pas', () => {
    const a = analyseComment('Contraint de trotter le nez au vent, n’a pu suivre le rythme.')
    expect(labels(a)).toContain('Nez au vent')
    expect(a.retenu).toBe(false)
  })

  // Faux négatifs signalés (ParisLongchamp 03/07/2026, R1 701-702).
  it('« engluée… a dû temporiser… très bien accéléré » (Valdorcia) est retenu', () => {
    const a = analyseComment(
      "Engluée en seconde moitié de peloton, dans le wagon de deux, a dû temporiser jusqu'à 150 mètres du but, puis a très bien accéléré en dehors, échouant au pied du podium."
    )
    expect(a.retenu).toBe(true)
    expect(labels(a)).toEqual(expect.arrayContaining(['Englué dans le peloton', 'A dû attendre', 'A fini fort', 'Battu de peu']))
  })

  it('« emmuré vivant… possédait d’évidentes ressources » (Bon Viveur) est retenu', () => {
    const a = analyseComment(
      "A l'abri derrière l'animateur KOMET CHOP, est resté emmuré vivant derrière les premiers dans la ligne droite, alors qu'il possédait d'évidentes ressources."
    )
    expect(a.retenu).toBe(true)
    expect(labels(a)).toEqual(expect.arrayContaining(['Emmuré', 'Ressources intactes']))
  })

  it('texte vide ou absent → non retenu, sans erreur', () => {
    expect(analyseComment('').retenu).toBe(false)
    expect(analyseComment(null).retenu).toBe(false)
    expect(analyseComment(undefined).score).toBe(0)
  })

  it('estime des longueurs perdues et les expose sur analyseComment', () => {
    const a = analyseComment('A été gêné dans la ligne droite et a dû être repris.')
    expect(a.longueurs).toBeGreaterThan(0)
    // Un incident franc « Gêné » seul ≈ 2,5 L (barème LG_LABEL).
    expect(a.longueurs).toBeCloseTo(2.5, 5)
  })
})

describe('estimateLengths', () => {
  it('renvoie 0 sans aucun incident chiffrable', () => {
    expect(estimateLengths([])).toBe(0)
    expect(estimateLengths([{ label: 'A fini fort', cat: 'finish' }])).toBe(0)
  })

  it('un départ manqué pèse plus qu’un tournant large', () => {
    const depart = estimateLengths([{ label: 'Chances perdues au départ', cat: 'incident' }])
    const tournant = estimateLengths([{ label: 'Tournant large', cat: 'parcours' }])
    expect(depart).toBeGreaterThan(tournant)
    expect(depart).toBeCloseTo(6, 5)
  })

  it('un finish fort rehausse l’estimation (rang qui ment)', () => {
    const sansFinish = estimateLengths([{ label: 'Enfermé', cat: 'incident' }])
    const avecFinish = estimateLengths([
      { label: 'Enfermé', cat: 'incident' },
      { label: 'A fini fort', cat: 'finish' },
    ])
    expect(avecFinish).toBeGreaterThan(sansFinish)
  })

  it('les gênes additionnelles s’ajoutent en rendement décroissant', () => {
    const une = estimateLengths([{ label: 'Gêné', cat: 'incident' }])
    const deux = estimateLengths([
      { label: 'Gêné', cat: 'incident' },
      { label: 'Sans ouverture', cat: 'parcours' },
    ])
    expect(deux).toBeGreaterThan(une)
    // Gêné 2,5 + Sans ouverture 2,5 à moitié (1,25) = 3,75 → arrondi au demi = 4.
    expect(deux).toBeCloseTo(4, 5)
  })

  it('classe l’ampleur en bandes cohérentes', () => {
    expect(lengthBand(6).key).toBe('lourd')
    expect(lengthBand(3).key).toBe('net')
    expect(lengthBand(1.5).key).toBe('leger')
  })
})
