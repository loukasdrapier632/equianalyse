// Lecture des résumés de course générés par IA en local (server/summarize.mjs)
// et stockés dans Supabase (table course_summary). L'app NE génère rien et
// n'appelle aucun LLM : elle lit seulement (clé anon, select public). Si Supabase
// n'est pas configuré ou si le résumé n'existe pas encore → available:false →
// la section est masquée proprement. 100 % conforme à « pas de coût token ».
import { createClient } from '@supabase/supabase-js'
import { pmuToIso } from '../utils/dates.js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_ANON_KEY
const sb = url && key ? createClient(url, key, { auth: { persistSession: false } }) : null

export const summaryConfigured = () => !!sb

// Résumé IA d'une course, s'il a été généré. pmuDate au format JJMMAAAA.
export async function courseSummary(pmuDate, R, C) {
  if (!sb) return { available: false, reason: 'Supabase non configuré' }
  const { data, error } = await sb
    .from('course_summary')
    .select('summary, model, created_at')
    .eq('date', pmuToIso(pmuDate))
    .eq('r', R)
    .eq('c', C)
    .maybeSingle()
  if (error) return { available: false, reason: error.message }
  if (!data) return { available: false, reason: 'pas encore généré' }
  return { available: true, summary: data.summary, model: data.model, createdAt: data.created_at }
}
