// Indexeur d'historique PMU : crawle les résultats officiels PMU jour par jour
// et accumule, par participant, une ligne {date, course, cheval, jockey,
// entraîneur, rang, cote…} dans Supabase. C'est NOTRE base — profondeur
// illimitée, 100 % données réelles PMU. Geny plafonne à ~1 mois ; ici on remonte
// aussi loin que PMU publie (plusieurs années).
//
// Usage :
//   node server/indexer.mjs --dry-run --days 3        # valide l'extraction, n'écrit rien
//   node server/indexer.mjs --days 365                # backfill 1 an dans Supabase
//   node server/indexer.mjs                           # défaut : 365 jours
// Variables d'env requises pour l'écriture (dans .env, JAMAIS commitées) :
//   SUPABASE_URL, SUPABASE_SERVICE_KEY   (clé service_role, écriture serveur)
import { createClient } from '@supabase/supabase-js'

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36'
const PMU = 'https://offline.turfinfo.api.pmu.fr/rest/client/7/programme'
const TABLE = 'pmu_perf'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// --- args ---------------------------------------------------------------------
const args = process.argv.slice(2)
const has = (f) => args.includes(f)
const val = (f, d) => { const i = args.indexOf(f); return i >= 0 && args[i + 1] ? args[i + 1] : d }
const DRY = has('--dry-run')
const DAYS = parseInt(val('--days', '365'), 10)

// --- helpers ------------------------------------------------------------------
const lbl = (x) => (x == null ? '' : typeof x === 'string' ? x : x.libelleCourt || x.libelle || x.libelleLong || x.code || '')
const normName = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z\s&-]/g, ' ').replace(/\s+/g, ' ').trim()
const pmuDate = (d) => `${String(d.getDate()).padStart(2, '0')}${String(d.getMonth() + 1).padStart(2, '0')}${d.getFullYear()}`
// Composantes LOCALES (PAS toISOString/UTC qui décale d'un jour le soir en
// fuseau positif) → cohérent avec pmuDate(d) et avec la reconstruction de la
// date dans getFullPastRace côté front.
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

let lastCall = 0
async function pmuGet(path) {
  const wait = 1000 - (Date.now() - lastCall) // throttle 1 req/s (gentil avec PMU)
  if (wait > 0) await sleep(wait)
  lastCall = Date.now()
  const r = await fetch(`${PMU}/${path}`, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(20000) })
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  return r.json()
}

// Construit les lignes d'une journée (1 req programme + 1 req participants/course).
async function rowsForDate(d) {
  const date = pmuDate(d)
  let prog
  try { prog = await pmuGet(date) } catch { return [] }
  const rows = []
  for (const r of prog?.programme?.reunions || []) {
    const hippodrome = lbl(r.hippodrome)
    const pays = lbl(r.pays)
    for (const c of r.courses || []) {
      // On n'indexe que les courses terminées (arrivée connue).
      if (!c.ordreArrivee?.length) continue
      let part
      try { part = await pmuGet(`${date}/R${r.numOfficiel}/C${c.numOrdre}/participants`) } catch { continue }
      const nb = (part.participants || []).length
      // État du terrain (galop) : déjà présent dans l'objet course du programme
      // (pénétromètre/type de piste) → zéro requête supplémentaire. Trot = null.
      const terrain = c.penetrometre?.intitule || c.typePiste || null
      for (const p of part.participants || []) {
        const jockey = p.driver || p.jockey || ''
        const entraineur = p.entraineur || ''
        const cheval = p.nom || ''
        const pere = p.nomPere || ''
        const cote = p.dernierRapportDirect?.rapport ?? p.dernierRapportReference?.rapport ?? null
        rows.push({
          date: iso(d), r: r.numOfficiel, c: c.numOrdre,
          hippodrome, pays, discipline: c.discipline || '', distance: c.distance ?? null,
          num: p.numPmu ?? p.numero, cheval, cheval_norm: normName(cheval),
          jockey, jockey_norm: normName(jockey), entraineur, entraineur_norm: normName(entraineur),
          pere, pere_norm: normName(pere), terrain,
          corde: typeof p.placeCorde === 'number' && p.placeCorde > 0 ? p.placeCorde : null,
          rang: typeof p.ordreArrivee === 'number' ? p.ordreArrivee : null,
          cote, nb_partants: nb,
        })
      }
    }
  }
  return rows
}

// --- main ---------------------------------------------------------------------
const sb = !DRY && process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_KEY
  ? createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } })
  : null

if (!DRY && !sb) {
  console.error('❌ SUPABASE_URL / SUPABASE_SERVICE_KEY manquants dans .env (ou utilise --dry-run).')
  process.exit(1)
}

const today = new Date()
console.log(`Indexeur PMU — ${DRY ? 'DRY-RUN (aucune écriture)' : 'écriture Supabase'} — ${DAYS} jour(s)`)
let totalRows = 0, totalDays = 0
const sample = {}
const warnedCols = new Set() // colonnes absentes déjà signalées (anti-spam log)

for (let i = 0; i < DAYS; i++) {
  const d = new Date(today); d.setDate(today.getDate() - i)
  const rows = await rowsForDate(d)
  if (!rows.length) continue
  totalDays++; totalRows += rows.length

  if (sb) {
    for (let k = 0; k < rows.length; k += 500) {
      let batch = rows.slice(k, k + 500)
      let { error } = await sb.from(TABLE).upsert(batch, { onConflict: 'date,r,c,num' })
      // Tolérance : colonne pas encore créée (ex. `corde` avant l'ALTER TABLE) →
      // on retire la colonne fautive et on réessaie, plutôt que de tout perdre.
      // supabase-js valide sur son cache de schéma : message « Could not find the
      // 'corde' column … in the schema cache » (code PGRST204), ou SQL 42703.
      while (error && /column/i.test(error.message)) {
        const m = error.message.match(/find the '(\w+)' column/i) || error.message.match(/column "?(?:\w+\.)?(\w+)"? does not exist/i)
        const col = m?.[1]
        if (!col || !(col in batch[0])) break
        if (!warnedCols.has(col)) { console.error(`  ⚠️ colonne « ${col} » absente en base — ignorée (lance le SQL de schéma pour l'activer)`); warnedCols.add(col) }
        batch = batch.map(({ [col]: _drop, ...rest }) => rest)
        ;({ error } = await sb.from(TABLE).upsert(batch, { onConflict: 'date,r,c,num' }))
      }
      if (error) console.error(`  ⚠️ upsert ${iso(d)}:`, error.message)
    }
  }
  // Échantillon de contrôle : compte les lignes d'un nom connu.
  for (const row of rows) {
    if (row.jockey_norm.includes('mottier')) sample[row.jockey] = (sample[row.jockey] || 0) + 1
  }
  console.log(`  ${iso(d)} : +${rows.length} lignes  (cumul ${totalRows} · ${totalDays} j traités)`)
}

console.log(`\n✅ Terminé : ${totalRows} lignes sur ${totalDays} journées.`)
if (Object.keys(sample).length) console.log('Contrôle "Mottier" :', sample)
