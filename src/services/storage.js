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

// Toutes les clés de données perso gérées par l'app.
const KEYS = ['watchlist', 'journal', 'ratings', 'horsesDB', 'odds', 'papier']

// Lit la valeur brute en localStorage (ou undefined si absente).
function readLocal(key) {
  try {
    const raw = localStorage.getItem(PREFIX + key)
    return raw ? JSON.parse(raw) : undefined
  } catch { return undefined }
}

// Horodatage d'un sous-objet (note suivie, notation, pari…) pour départager.
function tsOf(v) {
  const t = v?.updatedAt || v?.settledAt || v?.placedAt || v?.addedAt || v?.derniereVue || v?.ts
  return t ? new Date(t).getTime() || 0 : 0
}

// Fusionne valeur locale et distante sans rien perdre :
// - tableaux (journal) : union par id, la version la plus récente gagne ;
// - objets (watchlist/ratings/horsesDB/odds) : union par clé, plus récent gagne ;
// - sinon : on garde la valeur définie.
export function mergeValue(local, remote) {
  if (remote === undefined || remote === null) return local
  if (local === undefined || local === null) return remote
  if (Array.isArray(local) && Array.isArray(remote)) {
    const by = new Map()
    for (const x of remote) by.set(x?.id ?? JSON.stringify(x), x)
    for (const x of local) {
      const k = x?.id ?? JSON.stringify(x)
      const prev = by.get(k)
      if (!prev || tsOf(x) >= tsOf(prev)) by.set(k, x)
    }
    return [...by.values()]
  }
  if (typeof local === 'object' && typeof remote === 'object') {
    const out = { ...remote }
    for (const k of Object.keys(local)) {
      const lv = local[k], rv = remote[k]
      out[k] = rv === undefined ? lv : (tsOf(lv) >= tsOf(rv) ? lv : rv)
    }
    return out
  }
  return local
}

// Réconciliation bidirectionnelle PC <-> Supabase <-> iPhone : on fusionne local
// et distant clé par clé, on réécrit le résultat fusionné en local ET on le
// repousse dans Supabase pour que tous les appareils convergent.
// (Ne supprime jamais : un appareil vide n'efface pas les données du cloud.)
export async function syncFromSupabase() {
  if (!sb) return
  try {
    const { data, error } = await sb.from(TABLE).select('key, value')
    if (error) { console.warn('sync:supabase', error.message); return }
    const remote = new Map((data ?? []).map((r) => [r.key, r.value]))
    const keys = new Set([...KEYS, ...remote.keys()])
    for (const key of keys) {
      const merged = mergeValue(readLocal(key), remote.get(key))
      if (merged === undefined) continue
      const mergedStr = JSON.stringify(merged)
      try { localStorage.setItem(PREFIX + key, mergedStr) } catch {}
      // Repousse vers le cloud seulement si la fusion change le distant.
      if (mergedStr !== JSON.stringify(remote.get(key) ?? null)) {
        sb.from(TABLE)
          .upsert({ key, value: merged, updated_at: new Date().toISOString() }, { onConflict: 'key' })
          .then(({ error }) => { if (error) console.warn('sync:push', error.message) })
      }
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

// Importe une sauvegarde (objet { clé: valeur }) en la FUSIONNANT avec l'existant
// local (mergeValue : rien n'est écrasé/perdu) puis en repoussant vers Supabase.
// Sert de filet de sécurité fiable quand la sync cloud échoue sur un gros store
// (ex. horsesDB) : export sur un appareil → import sur l'autre. Renvoie le nb de
// clés importées. NB : recharger la page ensuite pour ré-hydrater les services.
export function importAll(data) {
  if (!data || typeof data !== 'object') return 0
  let n = 0
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined) continue
    const merged = mergeValue(readLocal(key), value)
    try { localStorage.setItem(PREFIX + key, JSON.stringify(merged)) } catch (e) { console.error('import:local', e) }
    if (sb) {
      sb.from(TABLE)
        .upsert({ key, value: merged, updated_at: new Date().toISOString() }, { onConflict: 'key' })
        .then(({ error }) => { if (error) console.warn('import:push', error.message) })
    }
    n++
  }
  return n
}
