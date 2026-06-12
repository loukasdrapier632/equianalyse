// Score de confiance EquiAnalyse, calculé UNIQUEMENT à partir de composantes
// réellement disponibles (cote PMU, musique réelle, historique réel). Les
// poids sont renormalisés sur les composantes présentes — pas de valeur
// inventée pour combler un trou.
import { musiqueScore, formScore } from './stats.js'

// Position relative d'un ELO dans la course -> 0..1 (1 = meilleur).
export function eloRank(elo, allElos) {
  const valid = (allElos || []).filter((x) => x != null)
  if (elo == null || valid.length < 2) return null
  const below = valid.filter((x) => x < elo).length
  return below / (valid.length - 1)
}

// p = partant normalisé ; history = historique réel éventuel ; elo = rang ELO
// BZH normalisé 0..1 si disponible.
export function confidenceScore(p, { history = null, allCotes = [], elo = null } = {}) {
  const parts = []

  // Cote PMU réelle -> probabilité implicite normalisée sur la course.
  if (p.cote != null && allCotes.length > 1) {
    const inv = allCotes.map((c) => 1 / c)
    const sum = inv.reduce((a, b) => a + b, 0)
    parts.push({ w: 0.35, v: (1 / p.cote) / sum * Math.min(allCotes.length, 8) / 2 })
  }

  if (elo != null) parts.push({ w: 0.3, v: elo })

  const mus = musiqueScore(p.musique)
  if (mus != null) parts.push({ w: 0.2, v: mus })

  if (history?.length) {
    const f = formScore(history)
    if (f != null) parts.push({ w: 0.15, v: f })
  }

  if (!parts.length) return null
  const wSum = parts.reduce((s, x) => s + x.w, 0)
  const score = parts.reduce((s, x) => s + (x.w / wSum) * Math.min(1, x.v), 0)
  return Math.round(score * 100)
}

export function scoreBadge(score) {
  if (score == null) return null
  if (score >= 60) return { label: '⚡ Fort', cls: 'bg-green-soft text-green' }
  if (score >= 35) return { label: '○ Neutre', cls: 'bg-page text-muted' }
  return { label: '⚠ Faible', cls: 'bg-gold-soft text-gold-deep' }
}
