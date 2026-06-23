// Digest « Ma Journée » : agrège les analyses du jour en une page consultable
// d'un coup — Quinté+, coups sûrs (meilleur partant des courses bien notées) et
// value bets. Généré en fin de cron (run-platia) et poussé comme les analyses ;
// servi tel quel par /api/platia/digest/:date (aucun calcul à la volée).
import fs from 'node:fs'
import path from 'node:path'
import { DATA_DIR, diskSet } from './cache.mjs'
import { valueBets } from './value.mjs'

function readAnalysesForDate(date) {
  const dir = path.join(DATA_DIR, 'analyses')
  let files = []
  try {
    files = fs.readdirSync(dir).filter((f) => f.startsWith(date + '_') && f.endsWith('.json'))
  } catch {
    return []
  }
  const out = []
  for (const f of files) {
    try {
      const { val } = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))
      if (val?.partants?.length) out.push(val)
    } catch { /* fichier illisible : ignoré */ }
  }
  return out
}

const courseRef = (a) => ({
  date: a.date, reunion: a.reunion, course: a.course,
  hippodrome: a.hippodrome, libelle: a.libelle, heureDepart: a.heureDepart,
  discipline: a.discipline, famille: a.famille || 'plat', badge: a.badge,
})

// « Top 3 coups du jour » : les meilleures opportunités du récap matinal. On part
// des coups sûrs (meilleur partant des courses bien notées) et on remonte ceux qui
// sont AUSSI des value bets (bonus selon l'edge). PURE & testable. `coupsSurs` et
// `values` portent { reunion, course, num, score, edge? }.
export function pickTopCoups(coupsSurs, values, { max = 3 } = {}) {
  const edgeByKey = new Map()
  for (const v of values || []) edgeByKey.set(`${v.reunion}-${v.course}-${v.num}`, v.edge)
  return (coupsSurs || [])
    .map((c) => {
      const edge = edgeByKey.get(`${c.reunion}-${c.course}-${c.num}`) ?? null
      // Bonus value : jusqu'à +12 pts pour un edge marqué (~10 % d'edge -> +12).
      const bonus = edge != null && edge > 0 ? Math.min(12, edge * 120) : 0
      return { ...c, edge, isValue: edge != null && edge > 0, priority: Math.round((c.score + bonus) * 10) / 10 }
    })
    .sort((a, b) => b.priority - a.priority)
    .slice(0, max)
}

export function buildDigest(date, { minScore = 68, minCouverture = 50, maxPicks = 12 } = {}) {
  const analyses = readAnalysesForDate(date)

  // Coups sûrs : meilleur partant de chaque course assez documentée et au-dessus
  // du seuil de score. On joint l'écart avec le 2e (marge de sécurité du choix).
  const coupsSurs = []
  for (const a of analyses) {
    const best = a.partants.find((p) => p.score != null)
    if (!best || best.score < minScore || (best.couverture ?? 0) < minCouverture) continue
    const second = a.partants.find((p) => p.score != null && p.numPmu !== best.numPmu)
    coupsSurs.push({
      ...courseRef(a),
      num: best.numPmu, nom: best.nom, score: best.score,
      couverture: best.couverture ?? null, cote: best.cote ?? null,
      ecartSecond: second?.score != null ? best.score - second.score : null,
    })
  }
  coupsSurs.sort((x, y) => y.score - x.score)

  // Value bets : tous courses confondues, triés par edge décroissant.
  const values = []
  for (const a of analyses) for (const v of valueBets(a)) values.push({ ...courseRef(a), ...v })
  values.sort((x, y) => y.edge - x.edge)

  // Quinté+ du jour (course flaggée à l'analyse) : base = top 5 scores.
  const q = analyses.find((a) => a.quinte)
  const quinte = q
    ? { ...courseRef(q), base: q.partants.filter((p) => p.score != null).slice(0, 5).map((p) => ({ num: p.numPmu, nom: p.nom, score: p.score, cote: p.cote ?? null })) }
    : null

  const parFamille = {}
  for (const a of analyses) parFamille[a.famille || 'plat'] = (parFamille[a.famille || 'plat'] || 0) + 1

  return {
    date,
    genereLe: new Date().toISOString(),
    nbCourses: analyses.length,
    parFamille,
    quinte,
    topCoups: pickTopCoups(coupsSurs, values),
    coupsSurs: coupsSurs.slice(0, maxPicks),
    valueBets: values.slice(0, maxPicks),
  }
}

export function writeDigest(date, opts) {
  const d = buildDigest(date, opts)
  diskSet('digest', date, d)
  return d
}
