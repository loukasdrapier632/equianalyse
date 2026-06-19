// Modèle d'analyse d'une course, partagé par l'onglet Analyse IA (affichage) ET
// l'onglet Fiabilité (backtest). Centralisé ici pour garantir que le score
// rétro-testé est EXACTEMENT celui montré à l'utilisateur — aucune divergence.
// Croise PMU (cote, musique, historique réel) + ELO/IA turf.bzh en un score de
// confiance. 100 % données réelles : pas de mock.
import { bzhCourse } from './external.js'
import { getParticipants, getPerformances, normParticipant, extractHorseHistory } from './pmu.js'
import { musiqueScore } from './stats.js'
import { confidenceScore, eloRank } from './score.js'

export async function buildCourseModel(pmuDate, course) {
  const [pData, perfData, bzhData] = await Promise.all([
    getParticipants(pmuDate, course.R, course.C),
    getPerformances(pmuDate, course.R, course.C),
    bzhCourse(pmuDate, course.R, course.C),
  ])
  const parts = (pData?.participants || []).map(normParticipant).filter((p) => !p.nonPartant)
  const allCotes = parts.filter((p) => p.cote != null).map((p) => p.cote)
  const elos = bzhData?.available ? bzhData.horses : null
  const rows = parts.map((p) => {
    const history = perfData ? extractHorseHistory(perfData, p.nom) : null
    const e = elos?.find((h) => h.num === p.num)
    const eloNorm = e && elos ? eloRank(e.eloCheval, elos.map((h) => h.eloCheval)) : null
    return {
      ...p,
      // Historique réel PMU du cheval — exposé pour les filtres avancés
      // (stats 12 mois, hippodrome, rentrée/actif) de l'onglet Analyse IA.
      history: history || [],
      forme: musiqueScore(p.musique),
      elo: e?.eloCheval ?? null,
      eloNorm,
      noteIA: e?.noteIA ?? null,
      score: confidenceScore(p, { history, allCotes, elo: eloNorm }),
    }
  }).sort((a, b) => (b.score ?? -1) - (a.score ?? -1))
  return { rows, bzh: bzhData }
}
