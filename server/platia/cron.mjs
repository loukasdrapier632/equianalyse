// Analyse EN LOT les courses de plat (scores déterministes + synthèse IA Claude
// locale) et persiste un JSON par course dans server/platia/data/analyses/.
// À lancer EN LOCAL uniquement : le CLI `claude` n'existe pas sur Render. Une fois
// les JSON générés, on les commit + push (cf. run-platia.cmd) ; Render sert alors
// le cache AVEC la synthèse IA incluse. Même principe que run-index / run-summaries.
//
// Usage :
//   node server/platia/cron.mjs                      # aujourd'hui, toutes les courses de plat
//   node server/platia/cron.mjs --date 2026-06-21    # un jour précis (AAAA-MM-JJ)
//   node server/platia/cron.mjs --days 2             # aujourd'hui + demain
//   node server/platia/cron.mjs --reunion 2          # une seule réunion (R2)
//   node server/platia/cron.mjs --force              # ré-analyse même si déjà en cache
//   node server/platia/cron.mjs --max 3              # limite le nombre de courses (test)
//   node server/platia/cron.mjs --no-ia              # scores seuls, sans appeler Claude
//   node server/platia/cron.mjs --discipline trot    # plat | trot | obstacle | all (défaut: all)
import { getProgramme } from './pmu.mjs'
import { analyseCourse, getAnalyse } from './analyse.mjs'
import { disciplineFamily } from './detect.mjs'
import { writeDigest } from './digest.mjs'
import { readAllAnalyses, buildBilan } from './bilan.mjs'
import { settleResult } from './results.mjs'
import { pullRemoteSubs, sendDigestPush, pushConfigured } from '../push.mjs'

// --- args ---------------------------------------------------------------------
const args = process.argv.slice(2)
const has = (f) => args.includes(f)
const val = (f, d) => { const i = args.indexOf(f); return i >= 0 && args[i + 1] ? args[i + 1] : d }
const FORCE = has('--force')
const IA = !has('--no-ia')
const DAYS = parseInt(val('--days', '1'), 10)
const MAX = parseInt(val('--max', '0'), 10) || Infinity
const ONLY_R = val('--reunion', null) != null ? Number(val('--reunion', null)) : null
const START = val('--date', null) // AAAA-MM-JJ
const WANT = String(val('--discipline', 'all') || 'all').toLowerCase() // plat|trot|obstacle|all
const wanted = (disc) => WANT === 'all' || disciplineFamily(disc) === WANT

// --- helpers ------------------------------------------------------------------
const todayISO = () => new Date().toISOString().slice(0, 10)
const addDays = (iso, n) => {
  const d = new Date(iso + 'T12:00:00')
  d.setDate(d.getDate() + n)
  return d.toISOString().slice(0, 10)
}

// --- main ---------------------------------------------------------------------
const base = START || todayISO()
console.log(
  `Plat IA — analyse en lot — ${DAYS} jour(s) dès ${base} — discipline : ${WANT}` +
  `${IA ? ' (scores + IA)' : ' (scores seuls)'}${FORCE ? ' [force]' : ''}`
)

let done = 0, skipped = 0, failed = 0, iaFail = 0, attempts = 0
const processedDays = []

for (let i = 0; i < DAYS && attempts < MAX; i++) {
  const dateISO = addDays(base, i)
  let prog
  try {
    prog = await getProgramme(dateISO)
  } catch {
    console.log(`  ${dateISO} : programme PMU indisponible`)
    continue
  }
  processedDays.push(dateISO)

  const reunions = (prog.programme?.reunions || []).filter((r) => ONLY_R == null || r.numOfficiel === ONLY_R)
  for (const r of reunions) {
    if (attempts >= MAX) break
    const sel = (r.courses || []).filter((c) => wanted(c.discipline))
    if (!sel.length) continue
    const hippo = r.hippodrome?.libelleCourt || r.hippodrome?.libelleLong || '?'

    for (const c of sel) {
      if (attempts >= MAX) break
      if (!FORCE && getAnalyse(dateISO, r.numOfficiel, c.numOrdre)) { skipped++; continue }
      attempts++
      process.stdout.write(`  ${dateISO} R${r.numOfficiel}C${c.numOrdre} ${hippo} — ${c.libelle} … `)
      try {
        const a = await analyseCourse(dateISO, r.numOfficiel, c.numOrdre, { force: FORCE, ia: IA })
        if (IA && a.iaError) {
          iaFail++
          console.log(`scores OK, IA ✗ (${String(a.iaError).slice(0, 70)})`)
        } else {
          console.log(IA ? 'OK (scores + IA)' : 'OK (scores)')
        }
        done++
      } catch (e) {
        failed++
        console.log(`ÉCHEC : ${String(e.message || e).slice(0, 90)}`)
      }
    }
  }
}

console.log(
  `\n✅ Terminé : ${done} analysée(s)` +
  `${skipped ? `, ${skipped} déjà en cache` : ''}` +
  `${iaFail ? `, ${iaFail} sans IA` : ''}` +
  `${failed ? `, ${failed} échec(s)` : ''}.`
)
if (IA && iaFail) {
  console.log(
    '⚠️ Synthèse IA manquante sur certaines courses : le CLI claude est-il installé et connecté ' +
    '(lance une fois « claude /login ») ? Sinon définis PLATIA_CLAUDE_BIN.'
  )
}

// --- Digest « Ma Journée » pour CHAQUE jour traité (Quinté + coups sûrs + value bets) ----
// Construit à partir de TOUTES les analyses en cache pour ce jour (y compris les
// courses déjà analysées lors d'un run précédent), pas seulement celles du run.
for (const day of (processedDays.length ? processedDays : [base])) {
  try {
    const dig = writeDigest(day)
    console.log(
      `📋 Digest ${day} : ${dig.coupsSurs.length} coup(s) sûr(s), ` +
      `${dig.valueBets.length} value bet(s)${dig.quinte ? ', Quinté+ inclus' : ''}.`
    )
  } catch (e) {
    console.log(`⚠️ Digest « Ma Journée » ${day} non généré : ${String(e.message || e)}`)
  }
}

// --- Règlement des résultats (arrivées PMU réelles) pour le tableau « Bilan » ----
// Idempotent : une course déjà arrivée et archivée est resservie du disque sans
// réseau ; seules les courses non encore arrivées tentent (en vain) un appel.
{
  const toutes = readAllAnalyses()
  let regle = 0
  for (const a of toutes) {
    try {
      if (await settleResult(a.date, a.reunion, a.course)) regle++
    } catch { /* arrivée pas encore publiée : ignoré */ }
  }
  const b = buildBilan()
  console.log(
    `📈 Bilan : ${b.settled}/${toutes.length} course(s) jugée(s)` +
    (b.global.courses ? ` — top-1 ${Math.round((b.global.top1Rate || 0) * 100)} %, top-3 ${Math.round((b.global.top3Rate || 0) * 100)} %` : '') +
    (regle ? ` (${regle} résultat(s) confirmé(s) ce run)` : '')
  )
}

// --- Notifications push « Top 3 du jour » (best-effort) ----------------------
// On récupère d'abord les abonnements créés depuis le téléphone (via Render) pour
// les fusionner + commiter (run-platia), puis on envoie le push du jour courant.
// Jamais bloquant : un échec n'empêche pas le push des analyses.
if (pushConfigured()) {
  const today = todayISO()
  try {
    const pull = await pullRemoteSubs()
    if (pull.skipped) console.log(`🔔 Abonnements : ${pull.total} en local (pull ignoré : ${pull.skipped})`)
    else console.log(`🔔 Abonnements : ${pull.pulled} récupéré(s) de Render, ${pull.total} au total`)
    if (processedDays.includes(today)) {
      const r = await sendDigestPush(today)
      if (r.skipped) console.log(`🔔 Push « Top 3 » non envoyé (${r.skipped}).`)
      else console.log(`🔔 Push « Top 3 » : ${r.sent} envoyé(s), ${r.failed} échec(s), ${r.removed} expiré(s).`)
    }
  } catch (e) {
    console.log(`⚠️ Push notifications : ${String(e.message || e)}`)
  }
} else {
  console.log('🔔 Push notifications désactivées (VAPID non configuré dans .env).')
}
