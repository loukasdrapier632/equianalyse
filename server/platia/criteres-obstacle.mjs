// Critères spécifiques à l'OBSTACLE (haies, steeple-chase, cross). Mêmes
// conventions que criteres.mjs. Les critères génériques (dernières perfs, forme
// des personnes, hippodrome, aptitude terrain, musique) sont réutilisés depuis
// criteres.mjs par l'orchestrateur.
import { parseMusique, rateOf, countOf, ranTokens } from './musique.mjs'

const clamp = (x) => Math.max(0, Math.min(100, Math.round(x)))
const ran = (p) => p.etat === 'PARTANT' && typeof p.rang === 'number' && p.rang > 0
const estObstacle = (p) => /HAIE|STEEPLE|OBSTACLE|CROSS/i.test(`${p.discipline || ''} ${p.specialite || ''}`)

// --- Expérience du saut -----------------------------------------------------------
// Un cheval qui débute sur les obstacles (aucune sortie en haies/steeple) est un
// gros aléa, même avec un beau passé sur le plat. On valorise le vécu ET la
// réussite sur les sauts.
export function experienceObstacle(musique, perfsGeny) {
  const toks = parseMusique(musique)
  const obsToks = ranTokens(toks).filter((t) => t.disc === 'obstacle')
  const genyObs = (perfsGeny || []).filter(ran).filter(estObstacle)
  const n = Math.max(obsToks.length, genyObs.length)
  if (n === 0) {
    return { score: 30, detail: 'Aucune sortie en obstacle détectée — débutant sur les sauts (prudence)', inedit: true, n: 0 }
  }
  const top3Geny = genyObs.filter((p) => p.rang <= 3).length
  const top3Mus = obsToks.filter((t) => t.rang != null && t.rang <= 3).length
  const denom = Math.max(genyObs.length, obsToks.length, 1)
  const tauxTop3 = Math.max(top3Geny, top3Mus) / denom
  const base = Math.min(100, 45 + n * 7)
  return {
    score: clamp(base * 0.55 + tauxTop3 * 100 * 0.45),
    detail: `${n} sortie(s) en obstacle, ${Math.max(top3Geny, top3Mus)} dans les 3`,
    n,
  }
}

// --- Fiabilité au saut : risque de chute / refus ----------------------------------
export function fiabiliteObstacle(musique, perfsGeny) {
  const toks = parseMusique(musique)
  const ranToks = ranTokens(toks)
  if (!ranToks.length) {
    const past = (perfsGeny || []).filter((p) => p.etat)
    const chutes = past.filter((p) => /TOMB|CHUT|REFUS|DEROB|ARRET/i.test(p.etat)).length
    if (!past.length) return { score: null, detail: 'Fiabilité au saut inconnue' }
    const r = chutes / past.length
    return { score: clamp(100 - r * 120), detail: chutes ? `${chutes} chute(s)/refus sur ${past.length} sorties (Geny)` : `Aucune chute sur ${past.length} sorties (Geny)`, fallRate: r }
  }
  const r = rateOf(toks, ['fall', 'refus', 'stopped'])
  const nb = countOf(toks, ['fall', 'refus', 'stopped'])
  return {
    score: clamp(100 - r * 120),
    detail: nb
      ? `${nb} chute(s)/refus sur ${ranToks.length} dernières sorties — fiabilité au saut à surveiller`
      : `Aucune chute sur ${ranToks.length} dernières sorties — saut sûr`,
    fallRate: r,
  }
}
