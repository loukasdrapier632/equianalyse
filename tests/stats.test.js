import { describe, it, expect } from 'vitest'
import { computeDecharges, handicapWeightRanks } from '../src/services/pmu.js'
import { horseStats, preferredConditions, conditionVerdicts, classMove, engagementHandicap, terrainOutlook, unluckyRun, reductionKmSeconds, fmtReductionKm, trotSpeedIndex, raceSpeed, runningStyle, aggregateStyle, hippodromeAffinity, lastRunExcuse, debutVerdict, careerSummary } from '../src/services/stats.js'

describe('lastRunExcuse (« à pardonner » : incident à la dernière sortie)', () => {
  it('signale un incident en tête de musique (D/T/A/R)', () => {
    expect(lastRunExcuse('Da3a1a')).toEqual({ code: 'D', label: 'Disqualifié' })
    expect(lastRunExcuse('Tp5p').code).toBe('T')
    expect(lastRunExcuse('Ah2h').code).toBe('A')
    expect(lastRunExcuse('Rs0s').code).toBe('R')
  })
  it('ne déclenche pas sur une vraie place, même mauvaise', () => {
    expect(lastRunExcuse('9a2a1a')).toBeNull()
    expect(lastRunExcuse('0p3p')).toBeNull() // 0 = non placé, pas un incident
  })
  it('regarde la course la PLUS récente (1er token), pas une ancienne', () => {
    expect(lastRunExcuse('1a2aDa')).toBeNull()   // incident ancien -> pas d'excuse
    expect(lastRunExcuse('Da(25)1a').code).toBe('D')
  })
  it('ignore un marqueur d’année en tête', () => {
    expect(lastRunExcuse('(25)Da1a').code).toBe('D')
    expect(lastRunExcuse('(25)5a1a')).toBeNull()
  })
  it('renvoie null sur entrée vide', () => {
    expect(lastRunExcuse('')).toBeNull()
    expect(lastRunExcuse(null)).toBeNull()
  })
})

describe('careerSummary (fratrie utérine : résumé de carrière index PMU)', () => {
  const perfs = [
    { rang: 5, distance: 1600, terrain: 'bon', hippodrome: 'DEAUVILLE', date: '2026-05-01' },
    { rang: 1, distance: 2000, terrain: 'souple', hippodrome: 'CHANTILLY', date: '2026-06-10' },
    { rang: 3, distance: 2100, terrain: 'très souple', hippodrome: 'CHANTILLY', date: '2026-06-20' },
    { rang: null, distance: 1800, terrain: 'bon', hippodrome: 'VINCENNES', date: '2026-06-25' }, // non partant : ignoré
  ]

  it('résume volume, victoires et podiums (rang null ignoré)', () => {
    const c = careerSummary(perfs)
    expect(c.courses).toBe(3)
    expect(c.wins).toBe(1)
    expect(c.podiums).toBe(2)
  })

  it('retient la meilleure performance (plus petit rang)', () => {
    const c = careerSummary(perfs)
    expect(c.best.rang).toBe(1)
    expect(c.best.hippodrome).toBe('CHANTILLY')
  })

  it('déduit distance et terrain de prédilection (là où ça place le plus)', () => {
    const c = careerSummary(perfs)
    // Deux podiums sur 2000-2400 m (2000 + 2100) → tranche préférée.
    expect(c.distance.key).toBe('2000-2400 m')
    // 2000 = souple, 2100 = « très souple » (famille lourd) → un podium chacun ;
    // à égalité de podiums le premier rencontré l'emporte (souple).
    expect(['souple', 'lourd']).toContain(c.terrain.key)
  })

  it('renvoie une carte vide sans aucune course courue', () => {
    const c = careerSummary([{ rang: null, distance: 1600 }])
    expect(c.courses).toBe(0)
    expect(c.best).toBeNull()
    expect(c.distance).toBeNull()
  })
})

describe('debutVerdict (« écurie qui lance bien » ses débutants)', () => {
  it('exige un échantillon minimal (≥ 8 débuts)', () => {
    expect(debutVerdict({ debuts: 5, wins: 3, podiums: 4 })).toBeNull()
    expect(debutVerdict(null)).toBeNull()
    expect(debutVerdict({ debuts: 0, wins: 0, podiums: 0 })).toBeNull()
  })
  it('ne déclenche pas sur un rendement banal', () => {
    expect(debutVerdict({ debuts: 20, wins: 1, podiums: 5 })).toBeNull() // 5%/25% ~ hasard
  })
  it('déclenche au-dessus du hasard (victoire ≥15% ou placé ≥40%)', () => {
    expect(debutVerdict({ debuts: 20, wins: 4, podiums: 7 })).toMatchObject({ debuts: 20 }) // 20% gagnant
    expect(debutVerdict({ debuts: 10, wins: 1, podiums: 5 })).toMatchObject({ debuts: 10 }) // 50% placé
  })
  it('marque « strong » sur un rendement remarquable', () => {
    expect(debutVerdict({ debuts: 12, wins: 3, podiums: 7 }).strong).toBe(true) // 25% gagnant
    expect(debutVerdict({ debuts: 20, wins: 3, podiums: 8 }).strong).toBe(false) // 15%/40% : positif mais pas fort
  })
})

describe('computeDecharges (déduction par offset poids/valeur)', () => {
  it('déduit la décharge depuis l’offset de référence de la course', () => {
    const parts = [
      { num: 1, poids: 60, valeur: 30 },   // offset 30 = référence -> pas de décharge
      { num: 2, poids: 58, valeur: 30 },   // offset 28 -> décharge 2
      { num: 3, poids: 59.5, valeur: 30 }, // offset 29.5 -> décharge 0.5
      { num: 4, poids: 55, valeur: 25 },   // offset 30 -> pas de décharge
    ]
    const d = computeDecharges(parts)
    expect(d.get(2)).toBe(2)
    expect(d.get(3)).toBe(0.5)
    expect(d.has(1)).toBe(false)
    expect(d.has(4)).toBe(false)
  })

  it('renvoie une map vide hors handicap (pas de valeur) ou trop peu de partants', () => {
    expect(computeDecharges([{ num: 1, poids: 60 }, { num: 2, poids: 58 }]).size).toBe(0)
    expect(computeDecharges([{ num: 1, poids: 60, valeur: 30 }, { num: 2, poids: 58, valeur: 30 }]).size).toBe(0)
  })

  it('ignore les non-partants', () => {
    const parts = [
      { num: 1, poids: 60, valeur: 30 },
      { num: 2, poids: 58, valeur: 30 },
      { num: 4, poids: 60, valeur: 30 },
      { num: 3, poids: 50, valeur: 30, nonPartant: true }, // offset aberrant ignoré
    ]
    const d = computeDecharges(parts)
    expect(d.get(2)).toBe(2)
    expect(d.has(3)).toBe(false)
  })
})

// Historique : 4 sorties placées sur 2100 m / Bon / Deauville, 4 hors du coup sur
// 1400 m / Très souple / Vincennes. Taux de places global = 50 %.
const HIST = [
  { iso: '2026-01-01', position: 1, distance: 2100, terrain: 'Bon', hippodrome: 'Deauville' },
  { iso: '2026-01-08', position: 2, distance: 2100, terrain: 'Bon', hippodrome: 'Deauville' },
  { iso: '2026-01-15', position: 3, distance: 2100, terrain: 'Bon', hippodrome: 'Deauville' },
  { iso: '2026-01-22', position: 2, distance: 2100, terrain: 'Bon', hippodrome: 'Deauville' },
  { iso: '2026-02-01', position: 8, distance: 1400, terrain: 'Très souple', hippodrome: 'Vincennes' },
  { iso: '2026-02-08', position: 9, distance: 1400, terrain: 'Très souple', hippodrome: 'Vincennes' },
  { iso: '2026-02-15', position: 7, distance: 1400, terrain: 'Très souple', hippodrome: 'Vincennes' },
  { iso: '2026-02-22', position: 6, distance: 1400, terrain: 'Très souple', hippodrome: 'Vincennes' },
]

describe('conditionVerdicts', () => {
  it('marque la meilleure distance comme idéale', () => {
    const r = conditionVerdicts(HIST, { distance: 2100 })
    expect(r.verdicts[0].status).toBe('ideal')
  })
  it('marque une distance/terrain où il échoue comme défavorable', () => {
    const r = conditionVerdicts(HIST, { distance: 1400, terrain: 'Lourd' })
    expect(r.verdicts.find((v) => v.dim === 'distance').status).toBe('bad')
    expect(r.verdicts.find((v) => v.dim === 'terrain').status).toBe('bad')
  })
  it('signale une condition jamais courue comme inconnue', () => {
    const r = conditionVerdicts(HIST, { distance: 3500 })
    expect(r.verdicts[0].status).toBe('unknown')
  })
  it('renvoie null avec trop peu d’historique', () => {
    expect(conditionVerdicts(HIST.slice(0, 2), { distance: 2100 })).toBeNull()
  })
})

describe('preferredConditions', () => {
  it('renvoie la modalité au meilleur taux de podium', () => {
    const pref = preferredConditions(horseStats(HIST))
    expect(pref.distance.label).toBe('2000-2400 m')
    expect(pref.hippodrome.label).toBe('Deauville')
  })
})

describe('hippodromeAffinity (bête noire / hippodrome fétiche)', () => {
  it('repère un hippodrome fétiche (mieux que partout ailleurs)', () => {
    const a = hippodromeAffinity(HIST, 'Deauville')
    expect(a.verdict).toBe('love')
    expect(a.runs).toBe(4)
    expect(a.hereRate).toBe(1)
    expect(a.baseline).toBe(0)
  })
  it('repère une bête noire (nettement moins bon que sa carrière)', () => {
    const a = hippodromeAffinity(HIST, 'Vincennes')
    expect(a.verdict).toBe('hate')
    expect(a.hereRate).toBe(0)
  })
  it('tolère les variantes de casse/accents du nom', () => {
    expect(hippodromeAffinity(HIST, 'DEAUVILLE').verdict).toBe('love')
  })
  it('renvoie null sans échantillon comparable suffisant', () => {
    // 2 sorties Deauville seulement → pas assez sur place
    expect(hippodromeAffinity(HIST.slice(2), 'Deauville')).toBeNull()
    // aucune sortie ailleurs → pas de référence
    expect(hippodromeAffinity(HIST.slice(0, 4), 'Deauville')).toBeNull()
  })
})

describe('handicapWeightRanks (percentile de poids dans le handicap)', () => {
  it('classe du bas (0) au haut (1) du handicap', () => {
    const parts = [
      { num: 1, valeur: 40 }, // top poids
      { num: 2, valeur: 35 },
      { num: 3, valeur: 30 },
      { num: 4, valeur: 25 }, // bas du handicap
    ]
    const r = handicapWeightRanks(parts)
    expect(r.get(4)).toBe(0)
    expect(r.get(1)).toBe(1)
    expect(r.get(2)).toBeCloseTo(2 / 3, 5) // valeur 35 = 3e plus haute
    expect(r.get(3)).toBeCloseTo(1 / 3, 5)
  })
  it('vide hors handicap ou trop peu de partants notés', () => {
    expect(handicapWeightRanks([{ num: 1, valeur: 40 }, { num: 2, valeur: 30 }]).size).toBe(0)
  })
})

describe('engagementHandicap (bien engagé / surchargé)', () => {
  it('« bien engagé » : en forme mais bas du handicap', () => {
    expect(engagementHandicap(0.8, 0.1).status).toBe('bien')
  })
  it('« surchargé » : top poids mais en méforme', () => {
    expect(engagementHandicap(0.2, 0.9).status).toBe('sur')
  })
  it('neutre quand forme et poids concordent', () => {
    expect(engagementHandicap(0.7, 0.8).status).toBeNull()
    expect(engagementHandicap(0.3, 0.2).status).toBeNull()
  })
  it('null sans donnée', () => {
    expect(engagementHandicap(null, 0.5)).toBeNull()
    expect(engagementHandicap(0.5, null)).toBeNull()
  })
})

describe('terrainOutlook (évolution du terrain via météo)', () => {
  const pluie = { cielCourt: 'Pluie', cielLong: 'Pluie modérée' }
  const soleil = { cielCourt: 'Ensoleillé', cielLong: 'Ciel dégagé' }
  it('dégrade le terrain d’un cran sous la pluie', () => {
    const o = terrainOutlook(pluie, 'Bon')
    expect(o.dir).toBe('worse')
    expect(o.to.key).toBe('souple')
    const o2 = terrainOutlook(pluie, 'Souple')
    expect(o2.to.key).toBe('lourd')
  })
  it('assèche le terrain par temps sec', () => {
    const o = terrainOutlook(soleil, 'Souple')
    expect(o.dir).toBe('better')
    expect(o.to.key).toBe('bon')
  })
  it('ne prédit rien aux extrémités, sur PSF, ou sans signal météo', () => {
    expect(terrainOutlook(pluie, 'Lourd')).toBeNull()       // déjà au plus lourd
    expect(terrainOutlook(soleil, 'Bon')).toBeNull()        // déjà au plus sec
    expect(terrainOutlook(pluie, 'PSF')).toBeNull()         // piste synthétique
    expect(terrainOutlook({ cielCourt: 'Couvert' }, 'Bon')).toBeNull()
  })
})

describe('unluckyRun (commentaires d’après-course)', () => {
  it('repère un cheval gêné/malchanceux', () => {
    const r = unluckyRun("Gênée aux 200 mètres, n'a pu se dégager.")
    expect(r.follow).toBe(true)
    expect(r.trouble).toBe(true)
  })
  it('repère « resté bloqué … avant de bien accélérer, échouant de peu » (NICK BOUTIQUE)', () => {
    const r = unluckyRun("Patient sur le quatrième rideau de la corde, est resté bloqué avec des ressources derrière l'animateur MY EDEN JAMES jusqu'à 150 mètres du but, avant de bien accélérer, échouant de peu pour un meilleur classement.")
    expect(r.follow).toBe(true)
    expect(r.trouble).toBe(true)
    expect(r.ranOn).toBe(true)
  })
  it('repère un cheval qui a bien fini', () => {
    const r = unluckyRun('A bien terminé, perdu sur le fil.')
    expect(r.follow).toBe(true)
    expect(r.ranOn).toBe(true)
  })
  it('la malchance prime sur un verdict négatif', () => {
    const r = unluckyRun("Enfermée puis n'a jamais été dans le coup.")
    expect(r.follow).toBe(true)
  })
  it('ne suit pas un cheval simplement décevant', () => {
    expect(unluckyRun("N'a jamais été dans le coup, décevant.")).toBeNull()
    expect(unluckyRun('A pris la 5e place sans démériter vraiment.')?.follow).not.toBe(true)
  })
  it('renvoie null sans commentaire', () => {
    expect(unluckyRun('')).toBeNull()
    expect(unluckyRun(null)).toBeNull()
  })
})

describe('réduction kilométrique & vitesse', () => {
  it('normalise les unités PMU (ms direct / centièmes historique) en s/km', () => {
    expect(reductionKmSeconds(75800)).toBeCloseTo(75.8, 5) // direct (ms)
    expect(reductionKmSeconds(7580)).toBeCloseTo(75.8, 5)  // historique (centièmes)
    expect(reductionKmSeconds(0)).toBeNull()
  })
  it('formate la réduction en chrono', () => {
    expect(fmtReductionKm(75.8)).toBe('1\'15"8')
  })
  it('indice trot : plus rapide = plus haut', () => {
    expect(trotSpeedIndex(68)).toBe(100)
    expect(trotSpeedIndex(78)).toBeLessThan(trotSpeedIndex(72))
  })
  it('raceSpeed calcule la vitesse moyenne', () => {
    // 2000 m en 120 s = 16.67 m/s = 60 km/h
    const s = raceSpeed(120000, 2000)
    expect(s.mps).toBeCloseTo(16.667, 2)
    expect(s.kmh).toBeCloseTo(60, 1)
    expect(raceSpeed(0, 2000)).toBeNull()
  })
})

describe('classMove (montée/descente de catégorie via allocation)', () => {
  const h = Array.from({ length: 5 }, () => ({ position: 4, allocation: 10000 }))
  it('détecte une montée', () => {
    expect(classMove(h, 20000).dir).toBe('up')
  })
  it('détecte une descente', () => {
    expect(classMove(h, 5000).dir).toBe('down')
  })
  it('reste stable pour une allocation proche', () => {
    expect(classMove(h, 11000).dir).toBe('stable')
  })
  it('renvoie null sans allocation exploitable', () => {
    expect(classMove(h, 0)).toBeNull()
    expect(classMove([{ position: 1 }], 10000)).toBeNull()
  })
})

describe('runningStyle (style de course depuis le commentaire)', () => {
  it('classe meneur sur position de tête / animateur', () => {
    expect(runningStyle('Vite aux avant-postes en pleine piste, a très bien soutenu son effort')).toBe('meneur')
    expect(runningStyle('Co animatrice côté corde, a été prise de vitesse à 300 mètres du but')).toBe('meneur')
    expect(runningStyle('Revenue en tête à un tour du but après un relais, vite débordée')).toBe('meneur')
    expect(runningStyle('A fait la course en tête de bout en bout')).toBe('meneur')
  })

  it('classe finisseur sur position arrière / patience', () => {
    expect(runningStyle("Patiente à l'arrière du peloton, a accéléré fort en dehors à mi-parcours")).toBe('finisseur')
    expect(runningStyle("Etait en queue du petit peloton quand elle s'est montrée fautive")).toBe('finisseur')
  })

  it('classe suiveur sur mi-peloton / au contact', () => {
    expect(runningStyle('Vite pointée à mi-peloton, sans être couverte, a été dominée')).toBe('suiveur')
    // « au contact des animatrices » = collé aux meneurs => suiveur, pas meneur
    expect(runningStyle("Vite au contact des animatrices, en dehors, a tenté de suivre")).toBe('suiveur')
  })

  it('renvoie null si vide ou non concluant', () => {
    expect(runningStyle('')).toBeNull()
    expect(runningStyle(null)).toBeNull()
    expect(runningStyle('A été déclarée non partante.')).toBeNull()
  })
})

describe('aggregateStyle (style dominant sur un historique)', () => {
  it('compte par catégorie et désigne le dominant', () => {
    const r = aggregateStyle([
      "Patiente à l'arrière du peloton, a bien fini",
      'En queue, est revenue fort',
      'Vite aux avant-postes',
      'Vite pointée à mi-peloton',
      'A été déclarée non partante.',
    ])
    expect(r.n).toBe(5)
    expect(r.classified).toBe(4)
    expect(r.counts).toEqual({ meneur: 1, suiveur: 1, finisseur: 2 })
    expect(r.dominant).toBe('finisseur')
    expect(r.mixed).toBe(false)
  })

  it('signale mixed en cas d’égalité en tête', () => {
    const r = aggregateStyle(['Vite aux avant-postes', "Patiente à l'arrière du peloton"])
    expect(r.mixed).toBe(true)
  })

  it('gère un lot vide', () => {
    const r = aggregateStyle([])
    expect(r).toEqual({ n: 0, classified: 0, counts: { meneur: 0, suiveur: 0, finisseur: 0 }, dominant: null, mixed: false })
  })
})
