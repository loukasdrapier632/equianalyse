// Adapter de stockage des données personnelles (suivis, notes, journal, notations).
// Écrit dans localStorage (synchrone/rapide) et réplique vers Supabase en arrière-plan.
// syncFromSupabase() à appeler au démarrage pour rapatrier les données de tous les appareils.
import { createClient } from '@supabase/supabase-js'

const PREFIX = 'ea2:user:'
const TABLE = 'ea2_user_data'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY
const sb = supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null

// On n'autorise les ÉCRITURES cloud qu'APRÈS une première réconciliation réussie
// (syncFromSupabase) : tant que le local peut être un sous-ensemble du cloud, le
// pousser écraserait des données (un appareil « pauvre » effaçait les 664 chevaux
// d'un autre). Une fois la sync faite, local ⊇ cloud → pousser est sans perte.
let syncReady = false

// Évince le cache de DONNÉES (régénérable depuis les API) pour libérer de la place.
// Ne touche JAMAIS aux données perso (ea2:user:). `aggressive` retire aussi les
// entrées sans expiration (résultats définitifs, TTL Infini) qui sont le gros du
// remplissage. Sert à garantir que les données perso ont toujours la priorité.
function evictCache(aggressive) {
  for (const k of Object.keys(localStorage)) {
    if (!k.startsWith('ea2:') || k.startsWith(PREFIX)) continue // garde ea2:user:*
    if (aggressive) { localStorage.removeItem(k); continue }
    try {
      const { exp } = JSON.parse(localStorage.getItem(k) || '{}')
      if (exp === undefined || exp === null || Date.now() > exp) localStorage.removeItem(k)
    } catch { localStorage.removeItem(k) }
  }
}

// Écrit en localStorage en garantissant la place aux données perso : si le quota
// est plein, on purge le cache (d'abord l'expirable, puis tout) et on réessaie.
function safeSetItem(fullKey, str) {
  try { localStorage.setItem(fullKey, str); return true } catch { /* plein */ }
  evictCache(false)
  try { localStorage.setItem(fullKey, str); return true } catch { /* encore plein */ }
  evictCache(true)
  try { localStorage.setItem(fullKey, str); return true }
  catch (e) { console.warn('storage:quota', fullKey, e?.name || e); return false }
}

export function loadUser(key, fallback) {
  try {
    const raw = localStorage.getItem(PREFIX + key)
    return raw ? JSON.parse(raw) : fallback
  } catch {
    return fallback
  }
}

// Stores trop volumineux pour tenir dans UNE ligne jsonb (l'upsert anon échoue
// silencieusement) → répartis en N « buckets » côté cloud sous les clés "key#i".
// horsesDB (mémoire de recherche) en fait partie : c'est ce qui empêchait sa sync.
const CHUNKED = { horsesDB: 32 }

// Hash stable d'une clé d'entrée (nom de cheval) → bucket déterministe.
const strHash = (s) => { let h = 0; for (let i = 0; i < String(s).length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0; return Math.abs(h) }

// Répartit un objet { entrée: valeur } en n buckets.
export function bucketize(obj, n) {
  const buckets = Array.from({ length: n }, () => ({}))
  for (const k of Object.keys(obj || {})) buckets[strHash(k) % n][k] = obj[k]
  return buckets
}

const lastBucketJson = {} // { "horsesDB#3": "<json poussé>" } — n'envoie que ce qui change
const pendingChunk = {}   // { horsesDB: valeurLaPlusRécente }
const flushTimers = {}

function flushChunks(key) {
  const value = pendingChunk[key]
  if (!sb || !syncReady || value === undefined) return
  const n = CHUNKED[key]
  const buckets = bucketize(value, n)
  const rows = []
  for (let i = 0; i < n; i++) {
    const rk = `${key}#${i}`
    const json = JSON.stringify(buckets[i])
    if (lastBucketJson[rk] === json) continue // bucket inchangé → pas de push
    lastBucketJson[rk] = json
    rows.push({ key: rk, value: buckets[i], updated_at: new Date().toISOString() })
  }
  if (rows.length) {
    sb.from(TABLE).upsert(rows, { onConflict: 'key' })
      .then(({ error }) => { if (error) console.warn('storage:chunks', error.message) })
  }
}

// Débounce : navigation = beaucoup d'écritures horsesDB ; on regroupe (4 s) et on
// ne pousse que les buckets modifiés (souvent 1 seul). Flush aussi à la fermeture.
function scheduleChunkFlush(key, value) {
  pendingChunk[key] = value
  clearTimeout(flushTimers[key])
  flushTimers[key] = setTimeout(() => flushChunks(key), 4000)
}

if (typeof window !== 'undefined') {
  const flushAll = () => { for (const key of Object.keys(pendingChunk)) { clearTimeout(flushTimers[key]); flushChunks(key) } }
  window.addEventListener('pagehide', flushAll)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushAll() })
}

export function saveUser(key, value) {
  safeSetItem(PREFIX + key, JSON.stringify(value))
  if (!sb || !syncReady) return // pas de push tant que le cloud n'a pas été fusionné en local
  if (CHUNKED[key]) {
    scheduleChunkFlush(key, value)
  } else {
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
    // Réassemble : les lignes "key#i" (buckets) sont recomposées en un seul objet
    // sous la clé de base ; les autres clés restent telles quelles.
    const remote = {}
    for (const row of data ?? []) {
      const h = row.key.indexOf('#')
      if (h >= 0) {
        const base = row.key.slice(0, h)
        remote[base] = Object.assign(remote[base] || {}, row.value || {})
      } else if (CHUNKED[row.key]) {
        remote[row.key] = Object.assign(remote[row.key] || {}, row.value || {}) // ancienne ligne unique éventuelle
      } else {
        remote[row.key] = row.value
      }
    }
    const keys = new Set([...KEYS, ...Object.keys(remote)])
    for (const key of keys) {
      // Isolation par clé : une clé qui plante ne doit JAMAIS empêcher les autres
      // (notamment horsesDB) de se restaurer.
      try {
        const merged = mergeValue(readLocal(key), remote[key])
        if (merged === undefined) continue

        if (CHUNKED[key]) {
          // Nettoie d'éventuelles clés chunk parasites laissées EN LOCAL par une
          // ancienne version (les buckets ne vivent QUE dans le cloud).
          for (let i = 0; i < CHUNKED[key]; i++) localStorage.removeItem(`${PREFIX}${key}#${i}`)
        }
        safeSetItem(PREFIX + key, JSON.stringify(merged))

        if (CHUNKED[key]) {
          // Pousse les buckets dont le contenu fusionné diffère du distant.
          const n = CHUNKED[key]
          const remoteB = bucketize(remote[key] || {}, n)
          const mergedB = bucketize(merged || {}, n)
          const rows = []
          for (let i = 0; i < n; i++) {
            const rk = `${key}#${i}`
            const mjson = JSON.stringify(mergedB[i])
            lastBucketJson[rk] = mjson // état cloud connu après push
            if (JSON.stringify(remoteB[i]) !== mjson) rows.push({ key: rk, value: mergedB[i], updated_at: new Date().toISOString() })
          }
          if (rows.length) {
            sb.from(TABLE).upsert(rows, { onConflict: 'key' })
              .then(({ error }) => { if (error) console.warn('sync:chunks', error.message) })
          }
        } else if (JSON.stringify(merged) !== JSON.stringify(remote[key] ?? null)) {
          sb.from(TABLE)
            .upsert({ key, value: merged, updated_at: new Date().toISOString() }, { onConflict: 'key' })
            .then(({ error }) => { if (error) console.warn('sync:push', error.message) })
        }
      } catch (e) {
        console.warn('sync:key', key, e?.message || e)
      }
    }
    // Réconciliation réussie : le local contient désormais au moins tout le cloud,
    // on peut autoriser les écritures cloud sans risque d'écrasement.
    syncReady = true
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
