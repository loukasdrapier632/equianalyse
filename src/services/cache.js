// Cache localStorage avec TTL par source. Jamais utilisé pour inventer des
// données : uniquement pour mémoriser des réponses réelles.
export const TTL = {
  PROGRAMME: 2 * 60e3,        // programme du jour : 2 min (polling cotes)
  RESULTS: Infinity,          // résultats définitifs : illimité
  TURFOSTATS: 24 * 3600e3,
  TURFOSTATS_COURSE: 10 * 60e3, // course galop (prono IA, keyrace, cote estimée) : 10 min
  BZH: 6 * 3600e3,
  TURFDATA: 12 * 3600e3,  // cordes : mises à jour rares
  GENY: 3600e3,           // fiches personnes : stats du jour
  MEDIA: 30 * 60e3,       // actualités/pronostics presse : 30 min
  FG_CLASSEMENT: 6 * 3600e3, // classements France Galop : bougent au plus 1×/jour
}

const PREFIX = 'ea2:'

export function cacheGet(key) {
  try {
    const raw = localStorage.getItem(PREFIX + key)
    if (!raw) return null
    const { v, exp } = JSON.parse(raw)
    if (exp !== null && Date.now() > exp) {
      localStorage.removeItem(PREFIX + key)
      return null
    }
    return v
  } catch {
    return null
  }
}

export function cacheSet(key, v, ttl) {
  const exp = ttl === Infinity ? null : Date.now() + ttl
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify({ v, exp }))
  } catch {
    // localStorage plein : purger les entrées expirables puis réessayer une fois.
    try {
      for (const k of Object.keys(localStorage)) {
        if (k.startsWith(PREFIX)) {
          const { exp: e } = JSON.parse(localStorage.getItem(k) || '{}')
          if (e !== null) localStorage.removeItem(k)
        }
      }
      localStorage.setItem(PREFIX + key, JSON.stringify({ v, exp }))
    } catch { /* tant pis, on vivra sans cache */ }
  }
}
