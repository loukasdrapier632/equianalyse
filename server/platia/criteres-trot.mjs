// Critères spécifiques au TROT (attelé + monté). Mêmes conventions que
// criteres.mjs : chaque fonction renvoie { score: 0-100 | null, detail, ... }.
// score=null = non évaluable (exclu de la moyenne pondérée, jamais compté 0).
// Les critères génériques (dernières perfs, forme jockey/entraîneur, hippodrome,
// musique) sont réutilisés depuis criteres.mjs par l'orchestrateur.
import { parseMusique, rateOf, countOf, disciplineShare, ranTokens } from './musique.mjs'

const clamp = (x) => Math.max(0, Math.min(100, Math.round(x)))
const ran = (p) => p.etat === 'PARTANT' && typeof p.rang === 'number' && p.rang > 0

// --- Fiabilité : risque de faute (disqualification / arrêté) ---------------------
// Au trot, l'allure régulière prime : un cheval qui « se déferre » souvent (D)
// est un piège même bien classé sur le papier.
export function fiabiliteTrot(musique, perfsGeny) {
  const toks = parseMusique(musique)
  const ranToks = ranTokens(toks)
  // Repli sur les perfs Geny (etatParticipation) si la musique est muette.
  if (!ranToks.length) {
    const past = (perfsGeny || []).filter((p) => p.etat)
    const fautes = past.filter((p) => /DISQUAL|ARRET|DAI|DIST/i.test(p.etat)).length
    if (!past.length) return { score: null, detail: 'Régularité inconnue (aucun historique lisible)' }
    const r = fautes / past.length
    return { score: clamp(100 - r * 130), detail: fautes ? `${fautes} faute(s) sur ${past.length} sorties (Geny)` : `Aucune faute sur ${past.length} sorties (Geny)`, disqRate: r }
  }
  const r = rateOf(toks, ['disq', 'stopped'])
  const nb = countOf(toks, ['disq', 'stopped'])
  return {
    score: clamp(100 - r * 130),
    detail: nb
      ? `${nb} disqualification(s)/arrêt sur ${ranToks.length} dernières sorties — risque de faute`
      : `Aucune faute sur ${ranToks.length} dernières sorties — allure sûre`,
    disqRate: r,
  }
}

// --- Aptitude à l'allure du jour (attelé vs monté) + spécialisation trot ----------
export function aptitudeTrot(musique, perfsGeny, specialiteCourse) {
  const toks = parseMusique(musique)
  const share = disciplineShare(toks, 'trot')
  // Spécialité visée : 'ATTELE' ou 'MONTE'. Lettre musique : a=attelé, m=monté.
  const cibleLettre = /MONT/i.test(specialiteCourse || '') ? 'm' : 'a'
  const trotToks = ranTokens(toks).filter((t) => t.disc === 'trot')
  if (!trotToks.length && share == null) {
    // Repli Geny : a-t-il déjà couru au trot ?
    const past = (perfsGeny || []).filter(ran)
    const trot = past.filter((p) => /TROT|ATTEL|MONT/i.test(`${p.discipline || ''} ${p.specialite || ''}`))
    if (!trot.length) return { score: null, detail: 'Aptitude trot non évaluable' }
    const top3 = trot.filter((p) => p.rang <= 3).length
    return { score: clamp(40 + (top3 / trot.length) * 50), detail: `${top3} top-3 sur ${trot.length} courses au trot (Geny)` }
  }
  const memeAllure = trotToks.filter((t) => t.raw.endsWith(cibleLettre)).length
  const partAllure = trotToks.length ? memeAllure / trotToks.length : 0
  const top3 = trotToks.filter((t) => t.rang != null && t.rang <= 3).length
  const base = (share ?? 0.5) * 35 + partAllure * 25 + (trotToks.length ? (top3 / trotToks.length) * 40 : 20)
  const allure = cibleLettre === 'm' ? 'monté' : 'attelé'
  return {
    score: clamp(base),
    detail: `${Math.round((share ?? 0) * 100)}% de sa musique au trot · ${memeAllure}/${trotToks.length} en ${allure} · ${top3} top-3`,
    share,
  }
}
