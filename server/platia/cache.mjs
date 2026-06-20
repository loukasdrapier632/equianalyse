// Cache disque par namespace : un fichier JSON par clé, TTL optionnel.
// Les analyses (ttl=0) sont permanentes jusqu'à une ré-analyse forcée.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
// Modules Plat IA et leurs données vivent côte à côte dans server/platia/.
export const DATA_DIR = path.join(__dirname, 'data')

function fileFor(ns, key) {
  const safe = String(key).toLowerCase().replace(/[^a-z0-9_-]+/g, '_').slice(0, 150)
  const dir = path.join(DATA_DIR, ns)
  fs.mkdirSync(dir, { recursive: true })
  return path.join(dir, safe + '.json')
}

export function diskGet(ns, key) {
  try {
    const { exp, val } = JSON.parse(fs.readFileSync(fileFor(ns, key), 'utf8'))
    if (exp && Date.now() > exp) return null
    return val
  } catch {
    return null
  }
}

export function diskSet(ns, key, val, ttlMs = 0) {
  fs.writeFileSync(fileFor(ns, key), JSON.stringify({ exp: ttlMs ? Date.now() + ttlMs : 0, val }))
}

export function diskDel(ns, key) {
  try { fs.unlinkSync(fileFor(ns, key)) } catch { /* déjà absent */ }
}

// Lecture/écriture d'un document JSON nommé (ex: data/sires.json).
export function docGet(name, fallback) {
  try { return JSON.parse(fs.readFileSync(path.join(DATA_DIR, name), 'utf8')) } catch { return fallback }
}

export function docSet(name, val) {
  fs.mkdirSync(DATA_DIR, { recursive: true })
  fs.writeFileSync(path.join(DATA_DIR, name), JSON.stringify(val, null, 1))
}
