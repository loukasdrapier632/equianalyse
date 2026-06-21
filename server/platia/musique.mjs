// Lecture de la « musique » PMU, partagée par les algos trot et obstacle.
// La musique encode chaque sortie : un rang (1-99) ou une lettre d'incident,
// suivi d'une lettre minuscule donnant la discipline.
//   discipline : a=attelé, m=trot monté, p=plat, h=haies, s=steeple, c=cross
//   incidents  : 0=non placé, D=disqualifié/distancé, A=arrêté, T=tombé,
//                R=a refusé/dérobé, N=non partant
// 100 % données réelles (musique fournie par le PMU dans les participants).

const DISC = { a: 'trot', m: 'trot', p: 'plat', h: 'obstacle', s: 'obstacle', c: 'obstacle' }

export function parseMusique(musique) {
  const toks = String(musique || '').match(/(\d{1,2}|[ADTRN])[a-z]/g) || []
  return toks.map((t) => {
    const v = t.slice(0, -1)
    const disc = DISC[t.slice(-1)] || null
    let kind = 'place'
    if (v === '0') kind = 'unplaced'
    else if (v === 'D') kind = 'disq'
    else if (v === 'A') kind = 'stopped'
    else if (v === 'T') kind = 'fall'
    else if (v === 'R') kind = 'refus'
    else if (v === 'N') kind = 'nonpartant'
    const rang = /^\d+$/.test(v) ? Number(v) : null
    return { raw: t, value: v, rang, disc, kind }
  })
}

// Liste des sorties effectivement courues (on exclut les non-partants).
const couru = (toks) => toks.filter((t) => t.kind !== 'nonpartant')

// Part des sorties dont l'incident appartient à `kinds` (ex: ['disq','stopped']).
// Renvoie null si aucune sortie exploitable.
export function rateOf(toks, kinds) {
  const ran = couru(toks)
  if (!ran.length) return null
  return ran.filter((t) => kinds.includes(t.kind)).length / ran.length
}

export function countOf(toks, kinds) {
  return couru(toks).filter((t) => kinds.includes(t.kind)).length
}

// Part des sorties courues dans une famille de discipline donnée (mesure la
// spécialisation : un trotteur attelé pur a une part « trot » proche de 1).
export function disciplineShare(toks, family) {
  const known = couru(toks).filter((t) => t.disc)
  if (!known.length) return null
  return known.filter((t) => t.disc === family).length / known.length
}

export const ranTokens = couru
