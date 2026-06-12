// Adapter de stockage des données personnelles (suivis, notes, journal, notations).
// Écrit dans localStorage (synchrone/rapide) et réplique vers Supabase en arrière-plan.
// syncFromSupabase() à appeler au démarrage pour rapatrier les données de tous les appareils.
import { createClient } from '@supabase/supabase-js'

const PREFIX = 'ea2:user:'
const TABLE = 'ea2_user_data'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY
const sb = supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null

export function loadUser(key, fallback) {
  try {
    const raw = localStorage.getItem(PREFIX + key)
    return raw ? JSON.parse(raw) : fallback
  } catch {
    return fallback
  }
}

export function saveUser(key, value) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value))
  } catch (e) {
    console.error('storage:local', e)
  }
  if (sb) {
    sb.from(TABLE)
      .upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: 'key' })
      .then(({ error }) => { if (error) console.error('storage:supabase', error.message) })
  }
}

// Tire toutes les clés depuis Supabase et les écrit dans localStorage.
// Supabase gagne en cas de conflit (source de vérité pour le multi-appareils).
export async function syncFromSupabase() {
  if (!sb) return
  try {
    const { data, error } = await sb.from(TABLE).select('key, value')
    if (error) { console.warn('sync:supabase', error.message); return }
    for (const row of data ?? []) {
      try { localStorage.setItem(PREFIX + row.key, JSON.stringify(row.value)) } catch {}
    }
  } catch (e) {
    console.warn('sync:supabase', e.message)
  }
}

export function exportAll() {
  const out = {}
  for (const k of Object.keys(localStorage)) {
    if (k.startsWith(PREFIX)) out[k.slice(PREFIX.length)] = JSON.parse(localStorage.getItem(k))
  }
  return out
}
