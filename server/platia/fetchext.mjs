// Fetch externe : throttle par hôte (politesse Geny/PMU) + cache disque TTL.
// Un appel qui échoue laisse le critère concerné à null en amont, jamais 0.
import { diskGet, diskSet } from './cache.mjs'

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36'

const queues = new Map()
const DELAYS = { 'www.geny.com': 400 } // Geny ban vite : on espace les requêtes.

function throttled(host, fn) {
  const prev = queues.get(host) || Promise.resolve()
  const next = prev
    .catch(() => {})
    .then(() => new Promise((r) => setTimeout(r, DELAYS[host] || 100)))
    .then(fn)
  queues.set(host, next)
  return next
}

export async function fetchExt(url, { json = true, ttlMs = 0, ns = 'http' } = {}) {
  if (ttlMs) {
    const hit = diskGet(ns, url)
    if (hit != null) return hit
  }
  const host = new URL(url).host
  const res = await throttled(host, () =>
    fetch(url, {
      headers: {
        'User-Agent': UA,
        Accept: json ? 'application/json' : 'text/html,*/*',
        'Accept-Language': 'fr-FR,fr;q=0.9',
      },
      signal: AbortSignal.timeout(20000),
    })
  )
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status} sur ${url}`)
    err.status = res.status
    throw err
  }
  const body = json ? await res.json() : await res.text()
  if (ttlMs) diskSet(ns, url, body, ttlMs)
  return body
}
