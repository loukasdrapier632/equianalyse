// Backfill des RÉSULTATS : parcourt toutes les analyses Plat IA en cache, va
// chercher l'arrivée officielle + le rapport gagnant PMU de chacune et l'archive
// dans server/platia/data/results/ (results.mjs). À lancer en local puis commit
// + push comme les analyses : le tableau de bord « Bilan » se sert ensuite du
// cache, sans aucun appel réseau. Idempotent — une course déjà réglée est
// resservie depuis le disque (aucune requête).
//
// Usage :
//   node server/platia/results-cron.mjs                # toutes les analyses en cache
//   node server/platia/results-cron.mjs --date 2026-06-21   # un seul jour
//   node server/platia/results-cron.mjs --force        # re-règle même si archivé
import { readAllAnalyses, buildBilan } from './bilan.mjs'
import { settleResult } from './results.mjs'

const args = process.argv.slice(2)
const has = (f) => args.includes(f)
const val = (f, d) => { const i = args.indexOf(f); return i >= 0 && args[i + 1] ? args[i + 1] : d }
const FORCE = has('--force')
const ONLY_DATE = val('--date', null)

const pct = (x) => (x == null ? '—' : `${Math.round(x * 100)} %`)

let analyses = readAllAnalyses()
if (ONLY_DATE) analyses = analyses.filter((a) => a.date === ONLY_DATE)
analyses.sort((a, b) =>
  `${a.date}${String(a.reunion).padStart(2, '0')}${String(a.course).padStart(2, '0')}`
    .localeCompare(`${b.date}${String(b.reunion).padStart(2, '0')}${String(b.course).padStart(2, '0')}`)
)

console.log(`Backfill résultats — ${analyses.length} analyse(s) en cache${ONLY_DATE ? ` (${ONLY_DATE})` : ''}${FORCE ? ' [force]' : ''}`)

let regle = 0, enAttente = 0, echec = 0
for (const a of analyses) {
  process.stdout.write(`  ${a.date} R${a.reunion}C${a.course} ${a.hippodrome} … `)
  try {
    const r = await settleResult(a.date, a.reunion, a.course, { force: FORCE })
    if (r) { regle++; console.log(`arrivée ${r.arrivee.slice(0, 3).join('-')}`) }
    else { enAttente++; console.log('pas encore arrivée') }
  } catch (e) {
    echec++
    console.log(`échec : ${String(e.message || e).slice(0, 70)}`)
  }
}

console.log(`\n✅ ${regle} réglée(s), ${enAttente} en attente d'arrivée${echec ? `, ${echec} échec(s)` : ''}.`)

// Aperçu du bilan obtenu (réussite par algo).
const b = buildBilan()
console.log(`\n📊 Bilan (${b.settled} course(s) jugée(s)) :`)
for (const a of b.algos) {
  console.log(`  ${a.algo.padEnd(11)} — ${a.courses} c. · top-1 ${pct(a.top1Rate)} · top-3 ${pct(a.top3Rate)}`)
}
if (b.value.global.n) {
  const v = b.value.global
  console.log(`  value bets — ${v.n} pari(s) · ROI ${pct(v.roi)} (net ${v.net} €)`)
}
