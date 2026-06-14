// Lecture de l'index d'historique PMU (table Supabase pmu_perf, alimentée par
// server/indexer.mjs). Profondeur illimitée vs la fenêtre ~1 mois de Geny.
// Lecture directe côté client via la clé anon (RLS = select public). 100 % réel.
import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_ANON_KEY
const sb = url && key ? createClient(url, key, { auth: { persistSession: false } }) : null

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

// Historique profond d'une personne/cheval depuis l'index PMU.
// `opts.galop` (true|false|null) : filtre la famille de discipline (cheval homonyme).
// Renvoie { available, perfs[] } ; perfs au format attendu par perfBreakdown.
export async function deepHistory(kind, pmuName, { galop = null } = {}) {
  if (!sb) return { available: false, reason: 'index PMU non configuré' }
  const col = COL[kind]
  if (!col || !pmuName) return { available: false, reason: 'paramètres invalides' }
  const { data, error } = await sb
    .from('pmu_perf')
    .select('date,hippodrome,discipline,distance,cheval,jockey,entraineur,rang,cote,nb_partants')
    .eq(col, normName(pmuName))
    .order('date', { ascending: false })
    .limit(5000)
  if (error) return { available: false, reason: error.message }
  let perfs = (data || []).map((r) => ({
    etat: 'PARTANT', rang: r.rang, date: r.date,
    hippodrome: r.hippodrome, distance: r.distance, discipline: r.discipline,
    terrain: null, poids: null,
    cheval: r.cheval, jockey: r.jockey, entraineur: r.entraineur,
    cote: r.cote, nbPartants: r.nb_partants,
  }))
  // Écarte les courses de l'autre famille (homonyme) ; garde les lignes sans discipline.
  if (galop !== null) perfs = perfs.filter((p) => !p.discipline || isGalopDisc(p.discipline) === galop)
  return { available: true, perfs }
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
