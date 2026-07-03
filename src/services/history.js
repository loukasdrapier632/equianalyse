// Lecture de l'index d'historique PMU (table Supabase pmu_perf, alimentée par
// server/indexer.mjs). Profondeur illimitée vs la fenêtre ~1 mois de Geny.
// Lecture directe côté client via la clé anon (RLS = select public). 100 % réel.
import { sb } from './supabase.js'

export const historyConfigured = () => !!sb

// DOIT être identique au normName de l'indexeur (server/indexer.mjs) sinon les
// noms ne s'apparient pas.
function normName(s) {
  return String(s || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z\s&-]/g, ' ').replace(/\s+/g, ' ').trim()
}

const COL = { jockey: 'jockey_norm', entraineur: 'entraineur_norm', cheval: 'cheval_norm' }

// L'index est keyé par NOM seul : un cheval galopeur et un trotteur homonymes y
// sont confondus. La famille de discipline permet d'écarter l'homonyme (un cheval
// ne court que dans une seule famille). Galop = plat + obstacle ; le reste = trot.
const GALOP_DISC = /^(PLAT|HAIE|STEEPLE|CROSS|OBSTACLE)/i
const isGalopDisc = (d) => GALOP_DISC.test(String(d || ''))

// Écarte de l'index l'homonyme de l'autre famille pour un cheval (pure & testable).
// `perfs` triées par date DÉCROISSANTE. `galop` (true|false|null) = famille imposée
// par l'appelant ; si null pour un cheval, on la déduit de la course la plus récente.
// Un cheval ne courant que dans UNE famille, le filtre ne masque jamais ses propres
// courses, seulement celles de l'homonyme. Les personnes (jockey/entraîneur) ne sont
// jamais filtrées : elles officient en trot ET en galop.
export function filterHomonymFamily(kind, perfs, galop = null) {
  if (kind === 'cheval' && galop === null) {
    const recent = perfs.find((p) => p.discipline)
    if (recent) galop = isGalopDisc(recent.discipline)
  }
  if (galop === null) return perfs
  return perfs.filter((p) => !p.discipline || isGalopDisc(p.discipline) === galop)
}

// Historique profond d'une personne/cheval depuis l'index PMU.
// `opts.galop` (true|false|null) : filtre la famille de discipline (cheval homonyme).
// Renvoie { available, perfs[] } ; perfs au format attendu par perfBreakdown.
export async function deepHistory(kind, pmuName, { galop = null } = {}) {
  if (!sb) return { available: false, reason: 'index PMU non configuré' }
  const col = COL[kind]
  if (!col || !pmuName) return { available: false, reason: 'paramètres invalides' }
  const { data, error } = await sb
    .from('pmu_perf')
    .select('date,r,c,hippodrome,discipline,distance,terrain,cheval,jockey,entraineur,rang,cote,nb_partants')
    .eq(col, normName(pmuName))
    .order('date', { ascending: false })
    .limit(5000)
  if (error) return { available: false, reason: error.message }
  let perfs = (data || []).map((r) => ({
    etat: 'PARTANT', rang: r.rang, date: r.date, r: r.r, c: r.c,
    hippodrome: r.hippodrome, distance: r.distance, discipline: r.discipline,
    terrain: r.terrain ?? null, poids: null,
    cheval: r.cheval, jockey: r.jockey, entraineur: r.entraineur,
    cote: r.cote, nbPartants: r.nb_partants,
  }))
  // Écarte l'homonyme de l'autre famille (cf. filterHomonymFamily) ; pour une fiche
  // ouverte sans contexte (recherche/suivis) la famille est déduite de la + récente.
  perfs = filterHomonymFamily(kind, perfs, galop)
  return { available: true, perfs }
}

// Recherche un cheval par nom dans TOUT l'index PMU — même jamais croisé dans
// l'app (à la France Galop). Via la RPC search_chevaux (supabase_horse_search.sql).
// Renvoie { available, rows:[{nom,runs,wins,podiums,lastDate,lastHippodrome,
// lastDiscipline,lastRang,entraineur}] } ; needsSetup si le SQL n'a pas été exécuté.
export async function searchIndexHorses(q, limit = 12) {
  if (!sb) return { available: false, reason: 'index PMU non configuré' }
  const nq = normName(q)
  if (nq.length < 3) return { available: true, rows: [] }
  const { data, error } = await sb.rpc('search_chevaux', { q: nq, lim: limit })
  if (error) return { available: false, reason: error.message, needsSetup: isMissingObject(error) }
  return { available: true, rows: data || [] }
}

// Confrontations directes entre les partants du jour : retrouve dans l'index
// toutes les courses passées où AU MOINS DEUX d'entre eux figuraient ensemble.
// Une seule requête (.in sur cheval_norm) pour toute la course. Renvoie :
//   meetings : rencontres passées (récentes d'abord), chevaux triés par rang ;
//   duels    : bilans par paire (a devant b X fois, b devant a Y fois), les
//              plus disputés d'abord. 100 % index PMU réel.
export async function confrontations(names, { galop = null } = {}) {
  if (!sb) return { available: false, reason: 'index PMU non configuré' }
  const norms = [...new Set((names || []).filter(Boolean).map(normName))]
  if (norms.length < 2) return { available: true, meetings: [], duels: [] }
  const { data, error } = await sb
    .from('pmu_perf')
    .select('date,r,c,hippodrome,distance,discipline,cheval,cheval_norm,rang,cote')
    .in('cheval_norm', norms)
    .order('date', { ascending: false })
    .limit(8000)
  if (error) return { available: false, reason: error.message }
  return { available: true, ...buildConfrontations(data || [], { galop }) }
}

// Cœur pur (testable) : regroupe les lignes d'index par course passée et calcule
// meetings + duels. `rows` = lignes pmu_perf des partants du jour.
export function buildConfrontations(rows, { galop = null } = {}) {
  // Écarte les homonymes de l'autre famille de discipline (cf. filterHomonymFamily).
  if (galop != null) rows = rows.filter((x) => !x.discipline || isGalopDisc(x.discipline) === galop)

  const byRace = new Map()
  for (const x of rows) {
    const k = `${x.date}|${x.r}|${x.c}`
    if (!byRace.has(k)) byRace.set(k, [])
    byRace.get(k).push(x)
  }

  const meetings = []
  for (const rs of byRace.values()) {
    const uniq = new Map() // 1 ligne par cheval (l'index ne double pas, ceinture)
    for (const x of rs) if (!uniq.has(x.cheval_norm)) uniq.set(x.cheval_norm, x)
    if (uniq.size < 2) continue
    const runners = [...uniq.values()]
      .sort((a, b) => (a.rang ?? 99) - (b.rang ?? 99))
      .map((x) => ({ norm: x.cheval_norm, nom: x.cheval, rang: x.rang, cote: x.cote }))
    meetings.push({
      date: rs[0].date, hippodrome: rs[0].hippodrome,
      distance: rs[0].distance, discipline: rs[0].discipline, runners,
    })
  }
  meetings.sort((a, b) => (a.date < b.date ? 1 : -1))

  // Bilans par paire : ne compte que les rencontres où LES DEUX ont un rang.
  const duels = new Map()
  const nameOf = new Map()
  for (const m of meetings) {
    const ranked = m.runners.filter((r) => r.rang != null)
    for (const r of ranked) if (!nameOf.has(r.norm)) nameOf.set(r.norm, r.nom)
    for (let i = 0; i < ranked.length; i++) {
      for (let j = i + 1; j < ranked.length; j++) {
        const devant = ranked[i], derriere = ranked[j] // runners déjà triés par rang
        const k = [devant.norm, derriere.norm].sort().join('|')
        const e = duels.get(k) || { wins: new Map(), total: 0 }
        e.wins.set(devant.norm, (e.wins.get(devant.norm) || 0) + 1)
        e.total++
        duels.set(k, e)
      }
    }
  }
  const duelRows = [...duels.entries()].map(([k, e]) => {
    const [na, nb] = k.split('|')
    return { a: nameOf.get(na), b: nameOf.get(nb), aWins: e.wins.get(na) || 0, bWins: e.wins.get(nb) || 0, total: e.total }
  }).sort((x, y) => y.total - x.total)

  return { meetings, duels: duelRows }
}

// Stats d'un HIPPODROME depuis l'index : meilleurs jockeys/entraîneurs (par
// victoires) + nb de courses indexées. 100 % réel ; vide tant que l'index n'est
// pas alimenté pour cette piste.
export async function hippodromeStats(hippodrome) {
  if (!sb) return { available: false, reason: 'index PMU non configuré' }
  if (!hippodrome) return { available: false, reason: 'hippodrome manquant' }
  const { data, error } = await sb
    .from('pmu_perf')
    .select('date,r,c,distance,discipline,jockey,jockey_norm,entraineur,entraineur_norm,rang')
    .ilike('hippodrome', hippodrome)
    .limit(10000)
  if (error) return { available: false, reason: error.message }
  if (!data?.length) return { available: true, courses: 0, topJockeys: [], topEntraineurs: [] }

  const races = new Set(data.map((r) => `${r.date}|${r.r}|${r.c}`))
  const top = (labelKey, normKey) => {
    const m = new Map()
    for (const r of data) {
      const k = r[normKey]
      if (!k) continue
      const e = m.get(k) || { label: r[labelKey], runs: 0, wins: 0, podiums: 0 }
      e.runs++
      if (r.rang === 1) e.wins++
      if (r.rang != null && r.rang <= 3) e.podiums++
      m.set(k, e)
    }
    return [...m.values()]
      .filter((e) => e.runs >= 5)
      .map((e) => ({ ...e, taux: e.wins / e.runs }))
      .sort((a, b) => b.wins - a.wins || b.taux - a.taux)
      .slice(0, 8)
  }
  return {
    available: true,
    courses: races.size,
    lignes: data.length,
    topJockeys: top('jockey', 'jockey_norm'),
    topEntraineurs: top('entraineur', 'entraineur_norm'),
  }
}

// Liste des hippodromes indexés (vue hippodrome_list), triés par volume. Alimente le
// sélecteur de l'onglet Data. Nécessite supabase_hippodrome_stats.sql.
export async function listHippodromes() {
  if (!sb) return { available: false, reason: 'index PMU non configuré' }
  const { data, error } = await sb
    .from('hippodrome_list')
    .select('hippodrome,courses,partants,from_date,to_date')
  if (error) return { available: false, reason: error.message, needsSetup: isMissingObject(error) }
  return { available: true, rows: data || [] }
}

// Stats GLOBALES détaillées d'un hippodrome (tout l'historique indexé) via la fonction
// RPC hippodrome_stats : volume, taux de victoire du favori, top jockeys/entraîneurs,
// distances & disciplines types. 100 % réel. Nécessite supabase_hippodrome_stats.sql.
export async function hippodromeDeepStats(hippodrome) {
  if (!sb) return { available: false, reason: 'index PMU non configuré' }
  if (!hippodrome) return { available: false, reason: 'hippodrome manquant' }
  const { data, error } = await sb.rpc('hippodrome_stats', { hippo: hippodrome })
  if (error) return { available: false, reason: error.message, needsSetup: isMissingObject(error) }
  return { available: true, stats: data }
}

// Tendances de l'index : années disponibles, volume mensuel (24 mois), répartition
// par discipline. Nécessite supabase_global_stats.sql.
export async function indexTrends() {
  if (!sb) return { available: false, reason: 'index PMU non configuré' }
  const { data, error } = await sb.rpc('index_trends')
  if (error) return { available: false, reason: error.message, needsSetup: isMissingObject(error) }
  return { available: true, trends: data }
}

// Classements d'une saison : meilleurs jockeys/entraîneurs/chevaux. `year` = null →
// toutes les saisons. `fam` = 'plat' | 'trot' | 'obstacle' | null (toutes familles de
// discipline). Nécessite supabase_global_stats.sql.
export async function seasonStats(year = null, fam = null) {
  if (!sb) return { available: false, reason: 'index PMU non configuré' }
  const { data, error } = await sb.rpc('season_stats', { yr: year, fam })
  if (error) return { available: false, reason: error.message, needsSetup: isMissingObject(error) }
  return { available: true, stats: data }
}

// Tendances « hot/cold » : qui sur-/sous-performe sur les `days` derniers jours
// (réussite récente vs réussite de référence). `fam` = 'plat' | 'trot' | 'obstacle'
// | null. Nécessite supabase_form_trends.sql ET un index rafraîchi quotidiennement.
export async function formTrends(days = 30, fam = null) {
  if (!sb) return { available: false, reason: 'index PMU non configuré' }
  const { data, error } = await sb.rpc('form_trends', { days, fam })
  if (error) return { available: false, reason: error.message, needsSetup: isMissingObject(error) }
  return { available: true, trends: data }
}

// Combos Jockey × Entraîneur les plus victorieux (tout l'index). Nécessite
// supabase_global_stats.sql.
export async function jockeyTrainerCombos(minRuns = 20) {
  if (!sb) return { available: false, reason: 'index PMU non configuré' }
  const { data, error } = await sb.rpc('jockey_trainer_combos', { min_runs: minRuns })
  if (error) return { available: false, reason: error.message, needsSetup: isMissingObject(error) }
  return { available: true, rows: data || [] }
}

// Performance des étalons (pères) par famille de terrain, sur tout l'index PMU.
// Via la RPC sire_terrain_stats (cf. supabase_sire_stats.sql). Renvoie des lignes
// { pere, runs, wins, podiums, taux, terrains:{lourd|souple|bon|psf:{runs,podiums,wins}} }.
// Vide tant que l'index n'a pas été (re-)crawlé avec pere/terrain.
export async function sireTerrainStats(minRuns = 30, fam = null) {
  if (!sb) return { available: false, reason: 'index PMU non configuré' }
  const { data, error } = await sb.rpc('sire_terrain_stats', { min_runs: minRuns, fam })
  if (error) return { available: false, reason: error.message, needsSetup: isMissingObject(error) }
  return { available: true, rows: data || [] }
}

// Aptitude distance des étalons (pères) par tranche de distance, sur tout l'index.
// Via la RPC sire_distance_stats (cf. supabase_sire_distance_stats.sql). Renvoie
// { pere, runs, wins, podiums, taux, distances:{sprint|mile|inter|long|stayer:{runs,podiums,wins}} }.
// AUCUN re-crawl requis (distance déjà indexée), juste exécuter le SQL une fois.
export async function sireDistanceStats(minRuns = 30, fam = null) {
  if (!sb) return { available: false, reason: 'index PMU non configuré' }
  const { data, error } = await sb.rpc('sire_distance_stats', { min_runs: minRuns, fam })
  if (error) return { available: false, reason: error.message, needsSetup: isMissingObject(error) }
  return { available: true, rows: data || [] }
}

// Performance des poulinières (mères) par famille de terrain, sur tout l'index PMU.
// Via la RPC dam_terrain_stats (cf. supabase_dam_stats.sql). Renvoie des lignes
// { mere, runs, wins, podiums, taux, terrains:{lourd|souple|bon|psf:{runs,podiums,wins}} }.
// Vide tant que l'index n'a pas été (re-)crawlé avec mere/terrain.
export async function damTerrainStats(minRuns = 30, fam = null) {
  if (!sb) return { available: false, reason: 'index PMU non configuré' }
  const { data, error } = await sb.rpc('dam_terrain_stats', { min_runs: minRuns, fam })
  if (error) return { available: false, reason: error.message, needsSetup: isMissingObject(error) }
  return { available: true, rows: data || [] }
}

// Aptitude distance des poulinières (mères) par tranche de distance, sur tout l'index.
// Via la RPC dam_distance_stats (cf. supabase_dam_distance_stats.sql). Renvoie
// { mere, runs, wins, podiums, taux, distances:{sprint|mile|inter|long|stayer:{runs,podiums,wins}} }.
// Requiert un (re-)crawl peuplant mere, puis exécuter le SQL une fois.
export async function damDistanceStats(minRuns = 30, fam = null) {
  if (!sb) return { available: false, reason: 'index PMU non configuré' }
  const { data, error } = await sb.rpc('dam_distance_stats', { min_runs: minRuns, fam })
  if (error) return { available: false, reason: error.message, needsSetup: isMissingObject(error) }
  return { available: true, rows: data || [] }
}

// Réussite des entraîneurs avec leurs DÉBUTANTS (premières sorties), depuis l'index.
// Via la RPC trainer_debut_stats (cf. supabase_trainer_debut_stats.sql) : un débutant
// = 1ʳᵉ apparition d'un cheval dans l'index, hors début de fenêtre (anti-censure).
// Tout l'index est scanné UNE fois → on mémorise la promesse + une Map par
// entraîneur normalisé pour des lookups O(1) par partant. AUCUN re-crawl requis.
let _debutPromise = null
export function trainerDebutStats() {
  if (!sb) return Promise.resolve({ available: false, reason: 'index PMU non configuré' })
  if (!_debutPromise) {
    _debutPromise = sb.rpc('trainer_debut_stats', { min_runs: 5 }).then(({ data, error }) => {
      if (error) { _debutPromise = null; return { available: false, reason: error.message, needsSetup: isMissingObject(error) } }
      const map = new Map()
      for (const r of data || []) {
        map.set(r.entraineur_norm, { entraineur: r.entraineur, debuts: Number(r.debuts), wins: Number(r.wins), podiums: Number(r.podiums) })
      }
      return { available: true, map, rows: data || [] }
    })
  }
  return _debutPromise
}

// Stats de débutants d'UN entraîneur (par nom PMU brut), ou null si non trouvé /
// index non configuré. S'appuie sur le cache global ci-dessus (1 seul appel réseau).
export async function trainerDebutFor(name) {
  if (!name) return null
  const res = await trainerDebutStats()
  if (!res.available) return null
  return res.map.get(normName(name)) || null
}

// Vue/fonction absente (SQL pas encore exécuté) → on invite à lancer le setup plutôt
// que d'afficher une erreur brute. Codes PostgREST : PGRST202 (fonction), PGRST205
// (table/vue) ; le code SQL 42P01 = relation inexistante.
function isMissingObject(error) {
  return /PGRST202|PGRST205|42P01|could not find|does not exist|schema cache/i.test(
    `${error?.code || ''} ${error?.message || ''}`
  )
}
