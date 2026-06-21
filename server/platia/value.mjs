// Détection des « value bets » : chevaux que l'algo juge nettement plus probables
// que ne le dit le marché (cote PMU). 100 % données réelles : on confronte le
// score déterministe déjà calculé à la cote relevée au moment de l'analyse.
//
//   proba modèle    = score du cheval / somme des scores du champ
//   proba implicite = (1/cote) / somme des (1/cote)   ← overround du PMU retiré
//   edge            = proba modèle − proba implicite   ← positif = sous-coté
//
// Un value bet est signalé quand le modèle est sensiblement au-dessus du marché
// ET que la cote vaut le coup (on ignore les favoris déjà à leur juste prix).

const round = (x) => Math.round(x * 1000) / 1000

export function valueBets(a, {
  minProbaRatio = 1.3, // le modèle doit donner ≥ 1,3× la proba du marché
  minProba = 0.10,     // et au moins 10 % de chances selon le modèle
  minCote = 2.5,       // on ignore les favoris (rien à gagner en value)
  max = 3,
} = {}) {
  const parts = (a.partants || []).filter((p) => p.score != null && p.cote != null && p.cote >= 1.1)
  if (parts.length < 4) return [] // champ trop court / cotes absentes : pas fiable
  const sumScore = parts.reduce((s, p) => s + Math.max(1, p.score), 0)
  const sumInv = parts.reduce((s, p) => s + 1 / p.cote, 0)
  const out = []
  for (const p of parts) {
    const pm = Math.max(1, p.score) / sumScore
    const pi = (1 / p.cote) / sumInv
    if (p.cote < minCote || pm < minProba) continue
    if (pm < pi * minProbaRatio) continue
    out.push({
      num: p.numPmu, nom: p.nom, score: p.score, cote: p.cote,
      probaModele: round(pm), probaImplicite: round(pi), edge: round(pm - pi),
    })
  }
  return out.sort((x, y) => y.edge - x.edge).slice(0, max)
}
