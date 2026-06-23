// Couche d'EXPLICATION du score de confiance (« pourquoi en une ligne ») et de
// VALUE BETTING fondée sur NOTRE proba estimée vs la cote PMU. Tout est dérivé du
// modèle déjà construit (courseModel.js) — on ne recalcule ni ne réinvente le
// score, on l'explique et on le confronte au marché. 100 % données réelles, et
// fonctions PURES (testables) : aucune dépendance réseau ici.
import { conditionVerdicts } from './stats.js'

// Probabilité de victoire estimée par partant, normalisée DANS la course (somme = 1).
// Le score (0..100) n'est pas une proba ; on le ramène à une distribution pour le
// confronter honnêtement au marché. Renvoie une Map num -> p (∈ ]0,1[).
export function raceProbabilities(rows) {
  const scored = (rows || []).filter((r) => r.score != null && r.score > 0)
  const sum = scored.reduce((s, r) => s + r.score, 0)
  if (!sum) return new Map()
  return new Map(scored.map((r) => [r.num, r.score / sum]))
}

// Proba implicite « brute » du marché à partir de la cote PMU (1/cote). Inclut la
// marge bookmaker (la somme des 1/cote dépasse 1) : on la garde telle quelle, ce
// qui rend la détection de value plus STRICTE (moins de faux positifs) — on ne
// crie « value » que si notre estimation bat la cote MALGRÉ cette marge.
export function impliedProb(cote) {
  return cote != null && cote > 1 ? 1 / cote : null
}

// Détection de pari à valeur : compare notre proba estimée (estP) à la proba
// implicite de la cote. value = on estime le cheval NETTEMENT plus probable que ce
// que dit le marché. Renvoie null si pas de value, sinon le détail + un niveau.
//   edge  = estP − impP (avantage absolu de proba)
//   ratio = estP / impP (≥ 1,25 requis)
//   ev    = espérance en % par euro misé : estP*cote − 1, en %
export function valueBet(estP, cote) {
  const impP = impliedProb(cote)
  if (estP == null || impP == null) return null
  const edge = estP - impP
  const ratio = estP / impP
  // Seuils volontairement prudents : on évite de pavoiser sur du bruit.
  if (edge < 0.05 || ratio < 1.25) return null
  const ev = Math.round((estP * cote - 1) * 100)
  if (ev <= 0) return null
  const level = edge >= 0.12 || ratio >= 1.6 ? 'strong' : 'light'
  return {
    estP, impP, cote,
    edge: Math.round(edge * 1000) / 1000,
    ratio: Math.round(ratio * 100) / 100,
    ev, // % d'espérance par euro misé
    level,
  }
}

// Formule lisible d'un facteur de condition (terrain / distance / hippodrome) selon
// le verdict de conditionVerdicts. Renvoie une formule courte ou null si non décisif.
function condPhrase(v) {
  if (!v || (v.status !== 'ideal' && v.status !== 'good')) return null
  const strong = v.status === 'ideal'
  switch (v.dim) {
    case 'terrain': return strong ? 'terrain de prédilection' : "à l'aise sur ce terrain"
    case 'distance': return strong ? 'distance de prédilection' : 'distance qui lui convient'
    case 'hippodrome': return strong ? 'redoutable sur cet hippodrome' : "à l'aise sur l'hippodrome"
    default: return null
  }
}

// « Pourquoi » en une ligne : agrège les facteurs POSITIFS les plus parlants d'un
// partant (favori marché, ELO, forme, conditions de course, value). Pure : `cond`
// = { distance, terrain, hippodrome } de la course du jour ; le reste vient de la
// ligne du modèle déjà enrichie (isFav/isBestElo/forme/history/value).
// Renvoie { line, factors[] } ou null si aucun facteur saillant.
export function scoreReason(r, { cond = null, value = null, maxFactors = 3 } = {}) {
  const factors = []
  if (r.isFav) factors.push('favori du marché')
  if (r.isBestElo && r.elo != null) factors.push('meilleur ELO du peloton')
  if (r.forme != null && r.forme >= 0.6) factors.push('en forme')

  if (cond && r.history?.length) {
    const cv = conditionVerdicts(r.history, cond)
    for (const v of cv?.verdicts || []) {
      const p = condPhrase(v)
      if (p) factors.push(p)
    }
  }

  if (value) factors.push(value.level === 'strong' ? 'belle value à la cote' : 'légère value à la cote')

  if (!factors.length) return null
  const kept = factors.slice(0, maxFactors)
  const line = kept.join(', ').replace(/^./, (m) => m.toUpperCase())
  return { line, factors: kept }
}

// Badge value prêt à afficher (libellé + classe Tailwind), ou null.
export function valueBadge(value) {
  if (!value) return null
  if (value.level === 'strong') return { label: `📈 Value +${value.ev}%`, cls: 'bg-emerald-100 text-emerald-800' }
  return { label: `📈 Value +${value.ev}%`, cls: 'bg-emerald-50 text-emerald-700' }
}

// === PROFIL DE COURSE (train prévu, pointeurs vs finisseurs) ==================
// Déduit le scénario de course de la RÉPARTITION des styles des partants
// (meneur/suiveur/finisseur, cf. aggregateStyle). Beaucoup de meneurs -> train
// rapide/tendu qui use les animateurs et favorise les finisseurs ; peu de meneurs
// -> train lent où celui qui prend la tête est tranquille (avantage pointeurs).
// `styles` = tableau de 'meneur'|'suiveur'|'finisseur'|null (style dominant par
// partant). Renvoie null si trop peu de styles connus pour juger honnêtement.
export function racePace(styles) {
  const counts = { meneur: 0, suiveur: 0, finisseur: 0 }
  let known = 0
  for (const s of styles || []) {
    if (counts[s] != null) { counts[s] += 1; known += 1 }
  }
  if (known < 3) return null
  const field = (styles || []).length
  const leaders = counts.meneur
  const leaderShare = leaders / known
  let pace, favors, label
  if (leaders >= 3 || leaderShare >= 0.3) {
    pace = 'fast'; favors = 'finisseurs'
    label = `Train soutenu — ${leaders} animateurs probables, avantage aux finisseurs`
  } else if (leaders <= 1 || leaderShare <= 0.12) {
    pace = 'slow'; favors = 'pointeurs'
    label = `Train lent — peu d'animateurs, avantage à ceux qui prennent les devants`
  } else {
    pace = 'medium'; favors = 'équilibré'
    label = `Train équilibré — pas de scénario tranché`
  }
  return { pace, favors, label, leaders, known, field, counts, leaderShare: Math.round(leaderShare * 100) / 100 }
}

// Badge prêt à afficher pour le profil de course.
export function paceBadge(pace) {
  if (!pace) return null
  const map = {
    fast: { icon: '🔥', short: 'Train soutenu', cls: 'bg-rose-100 text-rose-700' },
    slow: { icon: '🐢', short: 'Train lent', cls: 'bg-amber-100 text-amber-800' },
    medium: { icon: '⚖️', short: 'Train équilibré', cls: 'bg-page text-muted border border-line' },
  }
  return map[pace.pace] || null
}

// Un partant est-il AVANTAGÉ par le scénario de course ? Croise le style dominant
// du cheval avec le train prévu : train rapide -> finisseurs avantagés ; train lent
// -> meneurs avantagés. Renvoie 'plus' | 'moins' | null.
export function paceEdgeForStyle(pace, style) {
  if (!pace || !style) return null
  if (pace.pace === 'fast') return style === 'finisseur' ? 'plus' : style === 'meneur' ? 'moins' : null
  if (pace.pace === 'slow') return style === 'meneur' ? 'plus' : style === 'finisseur' ? 'moins' : null
  return null
}
