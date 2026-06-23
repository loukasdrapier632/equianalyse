// Générateur de tickets de jeu à partir des partants ANALYSÉS (score + value du
// modèle EquiAnalyse). On construit des « champs » (sélections de chevaux) par type
// de pari et on calcule le NOMBRE de combinaisons et le COÛT exact. Le gain réel
// dépend des rapports officiels PMU (inconnus avant la course) : on ne l'invente
// pas — on indique le coût précis + la cote du plus gros outsider retenu. Fonctions
// PURES (testables), aucune dépendance réseau.

// Coefficient binomial C(n, k) (combinaisons sans ordre).
export function combinations(n, k) {
  if (k < 0 || k > n) return 0
  k = Math.min(k, n - k)
  let r = 1
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1)
  return Math.round(r)
}

// Types de paris « désordre » (toutes combinaisons), avec le nombre de chevaux à
// trouver et la mise unitaire de base (€). On reste sur les paris combinables d'un
// champ simple : couplé placé (2), tiercé (3), quarté (4), quinté+ (5).
const BET_TYPES = [
  { id: 'couple', label: 'Couplé placé', k: 2, unit: 1, minField: 3 },
  { id: 'tierce', label: 'Tiercé désordre', k: 3, unit: 1, minField: 4 },
  { id: 'quarte', label: 'Quarté désordre', k: 4, unit: 1.3, minField: 6 },
  { id: 'quinte', label: 'Quinté+ désordre', k: 5, unit: 2, minField: 8 },
]

// Sélectionne les partants candidats : ceux qui ont un score, triés par score
// décroissant (le modèle les a déjà classés ainsi, on sécurise). On distingue la
// BASE (top score, solides) des OUTSIDERS à valeur (value détectée) pour le rendu.
export function rankCandidates(rows) {
  const scored = (rows || []).filter((r) => r.num != null && r.score != null)
  return [...scored].sort((a, b) => (b.score ?? -1) - (a.score ?? -1))
}

// Pour un type de pari, trouve la sélection de chevaux la plus LARGE dont le champ
// total tient dans le budget. Renvoie le ticket ou null si infaisable.
function fitTicket(type, candidates, budget) {
  if (candidates.length < type.minField) return null
  // On élargit le champ tant que ça rentre dans le budget, en partant du minimum k.
  let best = null
  for (let s = type.k; s <= candidates.length; s++) {
    const combos = combinations(s, type.k)
    const cost = Math.round(combos * type.unit * 100) / 100
    if (cost > budget) break
    best = { size: s, combos, cost }
  }
  if (!best) return null
  const horses = candidates.slice(0, best.size)
  const cotes = horses.map((h) => h.cote).filter((c) => c != null)
  return {
    id: type.id,
    label: type.label,
    k: type.k,
    horses: horses.map((h) => ({ num: h.num, nom: h.nom, cote: h.cote, score: h.score })),
    base: horses.slice(0, type.k).map((h) => h.num), // noyau « solide »
    size: best.size,
    combos: best.combos,
    unit: type.unit,
    cost: best.cost,
    longshot: cotes.length ? Math.max(...cotes) : null, // plus gros outsider du champ
  }
}

// Construit un jeu de tickets suggérés tenant chacun dans `budget` (€). `types`
// permet de restreindre (par défaut tous). Renvoie les tickets faisables, du plus
// simple (couplé) au plus ambitieux (quinté+).
export function buildTickets(rows, { budget = 10, types = null } = {}) {
  const candidates = rankCandidates(rows)
  const wanted = types ? BET_TYPES.filter((t) => types.includes(t.id)) : BET_TYPES
  const out = []
  for (const t of wanted) {
    const ticket = fitTicket(t, candidates, budget)
    if (ticket) out.push(ticket)
  }
  return out
}

export { BET_TYPES }
