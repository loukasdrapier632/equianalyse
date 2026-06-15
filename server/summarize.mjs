// Générateur de RÉSUMÉS DE COURSE par IA — tourne EN LOCAL uniquement.
// Pour chaque course du jour, on assemble les vraies données PMU (partants, cotes,
// musique, jockey/entraîneur, terrain, météo) en un prompt, on le passe à
// `claude -p` (ton abonnement Claude Code → AUCUN coût token), et on stocke le
// résumé dans Supabase (table course_summary). L'app en prod ne fait que LIRE.
//
// Usage :
//   node --env-file=.env server/summarize.mjs --dry-run                 # affiche, n'écrit pas
//   node --env-file=.env server/summarize.mjs                           # aujourd'hui, toutes les courses
//   node --env-file=.env server/summarize.mjs --date 16062026           # un jour précis (JJMMAAAA)
//   node --env-file=.env server/summarize.mjs --days 2                  # aujourd'hui + demain
//   node --env-file=.env server/summarize.mjs --max 5                   # limite (test)
//   node --env-file=.env server/summarize.mjs --upcoming                # SEULEMENT les courses pas encore courues
//   node --env-file=.env server/summarize.mjs --force                   # régénère même si déjà fait
// Variables d'env requises pour l'écriture : SUPABASE_URL, SUPABASE_SERVICE_KEY.
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createClient } from '@supabase/supabase-js'

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36'
const PMU = 'https://offline.turfinfo.api.pmu.fr/rest/client/7/programme'
const TABLE = 'course_summary'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// --- args ---------------------------------------------------------------------
const args = process.argv.slice(2)
const has = (f) => args.includes(f)
const val = (f, d) => { const i = args.indexOf(f); return i >= 0 && args[i + 1] ? args[i + 1] : d }
const DRY = has('--dry-run')
const FORCE = has('--force')
const UPCOMING = has('--upcoming') // ne traiter que les courses dont l'arrivée n'est pas connue
const DAYS = parseInt(val('--days', '1'), 10)
const MAX = parseInt(val('--max', '0'), 10) || Infinity
const START = val('--date', null) // JJMMAAAA

// --- helpers ------------------------------------------------------------------
const lbl = (x) => (x == null ? '' : typeof x === 'string' ? x : x.libelleCourt || x.libelle || x.libelleLong || x.code || '')
const pmuDate = (d) => `${String(d.getDate()).padStart(2, '0')}${String(d.getMonth() + 1).padStart(2, '0')}${d.getFullYear()}`
const toIso = (jjmmaaaa) => `${jjmmaaaa.slice(4, 8)}-${jjmmaaaa.slice(2, 4)}-${jjmmaaaa.slice(0, 2)}`
const fromJJ = (s) => new Date(Number(s.slice(4, 8)), Number(s.slice(2, 4)) - 1, Number(s.slice(0, 2)))

let lastCall = 0
async function pmuGet(path) {
  const wait = 1000 - (Date.now() - lastCall) // throttle 1 req/s (gentil avec PMU)
  if (wait > 0) await sleep(wait)
  lastCall = Date.now()
  const r = await fetch(`${PMU}/${path}`, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(20000) })
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  return r.json()
}

// Construit le bloc de données réelles d'une course pour le prompt.
function buildPrompt(courseMeta, parts) {
  const runners = parts
    .filter((p) => !p.nonPartant)
    .map((p) => ({
      num: p.numPmu ?? p.numero,
      nom: p.nom || '',
      cote: p.dernierRapportDirect?.rapport ?? p.dernierRapportReference?.rapport ?? null,
      musique: p.musique || '',
      jockey: p.driver || p.jockey || '',
      entraineur: p.entraineur || '',
    }))
    .sort((a, b) => (a.cote ?? 999) - (b.cote ?? 999))

  const lines = runners.map((r) =>
    `- N°${r.num} ${r.nom} (cote ${r.cote ?? '?'}, musique ${r.musique || '—'}, J: ${r.jockey || '—'}, E: ${r.entraineur || '—'})`
  ).join('\n')

  const data = [
    `Course R${courseMeta.R}C${courseMeta.C} — ${courseMeta.hippodrome}, ${courseMeta.discipline || ''} ${courseMeta.distance || '?'}m.`,
    courseMeta.libelle ? `Épreuve : ${courseMeta.libelle}.` : '',
    courseMeta.terrain ? `Terrain : ${courseMeta.terrain}.` : '',
    courseMeta.meteo ? `Météo : ${courseMeta.meteo}.` : '',
    `${runners.length} partants (triés par cote, du plus joué au moins joué) :`,
    lines,
  ].filter(Boolean).join('\n')

  return `Tu es un analyste hippique. Rédige une ANALYSE D'AVANT-COURSE (la course n'a PAS encore eu lieu : ne suppose jamais le résultat, n'emploie pas le passé pour la course elle-même) en français, neutre et factuelle, de 3 à 5 phrases, à partir UNIQUEMENT des données réelles ci-dessous. Dégage les principaux prétendants (cote la plus basse = favori du marché) et un éventuel outsider intéressant au vu de sa musique. N'invente AUCUNE donnée non fournie (pas de poids, d'âge, ni d'historique que tu n'as pas). Pas de garantie de gain. Réponds en texte brut, sans titre ni puces, juste le paragraphe.

DONNÉES :
${data}`
}

// Résout l'exécutable Claude Code : env CLAUDE_BIN > emplacements connus > PATH.
// (Le CLI n'est pas toujours sur le PATH du shell qui lance node.)
function resolveClaude() {
  if (process.env.CLAUDE_BIN) return { cmd: process.env.CLAUDE_BIN, shell: false }
  const home = homedir()
  const candidates = [
    join(home, '.local', 'bin', 'claude.exe'),
    join(home, '.local', 'bin', 'claude'),
    join(process.env.APPDATA || '', 'npm', 'claude.cmd'),
  ]
  for (const c of candidates) { if (c && existsSync(c)) return { cmd: c, shell: false } }
  return { cmd: 'claude', shell: true } // dernier recours : PATH (claude/claude.cmd)
}
const CLAUDE = resolveClaude()

// Appelle claude -p (abonnement local) avec le prompt sur stdin. Renvoie le texte.
function runClaude(prompt) {
  const res = spawnSync(CLAUDE.cmd, ['-p'], {
    input: prompt,
    encoding: 'utf8',
    shell: CLAUDE.shell,
    maxBuffer: 10 * 1024 * 1024,
    timeout: 120000,
  })
  if (res.error) throw res.error
  if (res.status !== 0) throw new Error(`claude exit ${res.status}: ${(res.stderr || '').slice(0, 200)}`)
  return (res.stdout || '').trim()
}

// --- main ---------------------------------------------------------------------
const sb = !DRY && process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_KEY
  ? createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } })
  : null

if (!DRY && !sb) {
  console.error('❌ SUPABASE_URL / SUPABASE_SERVICE_KEY manquants dans .env (ou utilise --dry-run).')
  process.exit(1)
}

const base = START ? fromJJ(START) : new Date()
console.log(`Résumés IA — ${DRY ? 'DRY-RUN (aucune écriture)' : 'écriture Supabase'} — ${DAYS} jour(s) à partir du ${pmuDate(base)}`)
let done = 0, skippedRun = 0, skippedDb = 0, failed = 0, attempts = 0

for (let i = 0; i < DAYS && attempts < MAX; i++) {
  const d = new Date(base); d.setDate(base.getDate() + i)
  const date = pmuDate(d)
  const isoDate = toIso(date)

  let prog
  try { prog = await pmuGet(date) } catch { console.log(`  ${isoDate} : programme indisponible`); continue }

  // Résumés déjà présents pour ce jour (pour ne pas régénérer sans --force).
  let existing = new Set()
  if (sb && !FORCE) {
    const { data } = await sb.from(TABLE).select('r,c').eq('date', isoDate)
    for (const row of data || []) existing.add(`${row.r}-${row.c}`)
  }

  for (const r of prog?.programme?.reunions || []) {
    const hippodrome = lbl(r.hippodrome)
    const meteo = r.meteo ? [lbl(r.meteo.nebulositeLibelleLong || r.meteo.nebulositeLibelleCourt), r.meteo.temperature != null ? `${r.meteo.temperature}°C` : ''].filter(Boolean).join(', ') : ''
    for (const c of r.courses || []) {
      if (attempts >= MAX) break
      // --upcoming : on saute les courses déjà courues (arrivée connue) pour ne
      // générer que des résumés d'AVANT-COURSE, prêts avant le départ.
      if (UPCOMING && c.ordreArrivee?.length) { skippedRun++; continue }
      const k = `${r.numOfficiel}-${c.numOrdre}`
      if (existing.has(k)) { skippedDb++; continue }
      attempts++

      let part
      try { part = await pmuGet(`${date}/R${r.numOfficiel}/C${c.numOrdre}/participants`) } catch { continue }
      const parts = part.participants || []
      const runnable = parts.filter((p) => !(p.statut === 'NON_PARTANT'))
      if (runnable.length < 2) continue // pas assez de données utiles

      const meta = {
        R: r.numOfficiel, C: c.numOrdre, hippodrome,
        discipline: c.discipline, distance: c.distance, libelle: c.libelle,
        terrain: c.penetrometre?.intitule || c.typePiste || '', meteo,
      }
      const prompt = buildPrompt(meta, parts)

      let summary
      try { summary = runClaude(prompt) } catch (e) { console.error(`  ⚠️ ${isoDate} R${meta.R}C${meta.C} claude:`, e.message); failed++; continue }
      if (!summary) { failed++; continue }

      if (DRY) {
        console.log(`\n──── ${isoDate} R${meta.R}C${meta.C} ${hippodrome} ────\n${summary}\n`)
      } else {
        const { error } = await sb.from(TABLE).upsert({
          date: isoDate, r: meta.R, c: meta.C, hippodrome, libelle: meta.libelle,
          summary, model: 'claude -p (abonnement)', created_at: new Date().toISOString(),
        }, { onConflict: 'date,r,c' })
        if (error) { console.error(`  ⚠️ upsert ${isoDate} R${meta.R}C${meta.C}:`, error.message); failed++; continue }
        console.log(`  ✓ ${isoDate} R${meta.R}C${meta.C} ${hippodrome} (${summary.length} car.)`)
      }
      done++
    }
  }
}

console.log(`\n✅ Terminé : ${done} résumé(s) généré(s)${skippedDb ? `, ${skippedDb} déjà en base` : ''}${skippedRun ? `, ${skippedRun} déjà courue(s) ignorée(s)` : ''}${failed ? `, ${failed} échec(s)` : ''}.`)
