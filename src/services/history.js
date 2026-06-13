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

// Historique profond d'une personne/cheval depuis l'index PMU.
// Renvoie { available, perfs[] } ; perfs au format attendu par perfBreakdown.
export async function deepHistory(kind, pmuName) {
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
  const perfs = (data || []).map((r) => ({
    etat: 'PARTANT', rang: r.rang, date: r.date,
    hippodrome: r.hippodrome, distance: r.distance, discipline: r.discipline,
    terrain: null, poids: null,
    cheval: r.cheval, jockey: r.jockey, entraineur: r.entraineur,
    cote: r.cote, nbPartants: r.nb_partants,
  }))
  return { available: true, perfs }
}
