// Statistiques calculées à partir de l'HISTORIQUE RÉEL PMU d'un cheval
// (extractHorseHistory). 100% données réelles, zéro simulation.

// Regroupe l'historique par clé et calcule {label, courses, victoires, podiums, taux}.
function groupRates(history, keyFn) {
  const m = new Map()
  for (const h of history) {
    if (h.position == null) continue
    const key = keyFn(h)
    if (!key || key === '—') continue
    const e = m.get(key) || { label: key, courses: 0, victoires: 0, podiums: 0 }
    e.courses++
    if (h.position === 1) e.victoires++
    if (h.position <= 3) e.podiums++
    m.set(key, e)
  }
  return [...m.values()]
    .map((e) => ({ ...e, taux: e.victoires / e.courses, tauxPodium: e.podiums / e.courses }))
    .sort((a, b) => b.courses - a.courses)
}

// Tranche de distance lisible (ex: 2100 -> "2000-2400m").
function distanceBucket(d) {
  if (!d) return null
  if (d < 1600) return '< 1600 m'
  if (d < 2000) return '1600-2000 m'
  if (d < 2400) return '2000-2400 m'
  if (d < 3000) return '2400-3000 m'
  return '≥ 3000 m'
}

export function horseStats(history) {
  const played = history.filter((h) => h.position != null)
  return {
    courses: played.length,
    victoires: played.filter((h) => h.position === 1).length,
    podiums: played.filter((h) => h.position <= 3).length,
    byHippodrome: groupRates(played, (h) => h.hippodrome),
    byDistance: groupRates(played, (h) => distanceBucket(h.distance)),
    byTerrain: groupRates(played, (h) => h.terrain),
    byType: groupRates(played, (h) => h.type),
    // Courbe des positions (ordre chronologique, max 20).
    positionsCurve: [...played]
      .sort((a, b) => a.iso.localeCompare(b.iso))
      .slice(-20)
      .map((h) => ({ date: h.date, position: h.position, hippodrome: h.hippodrome })),
  }
}

// Profil radar : score 0-100 par dimension = taux de podium pondéré.
export function radarProfile(stats) {
  const dim = (groups) => {
    const tot = groups.reduce((s, g) => s + g.courses, 0)
    if (!tot) return 0
    return Math.round((groups.reduce((s, g) => s + g.tauxPodium * g.courses, 0) / tot) * 100)
  }
  return [
    { axe: 'Hippodrome', score: dim(stats.byHippodrome) },
    { axe: 'Distance', score: dim(stats.byDistance) },
    { axe: 'Terrain', score: dim(stats.byTerrain) },
    { axe: 'Type', score: dim(stats.byType) },
  ]
}

// Forme récente 0-1 : moyenne pondérée des 5 dernières positions réelles.
export function formScore(history) {
  const recent = history.filter((h) => h.position != null).slice(0, 5)
  if (!recent.length) return null
  let sum = 0
  let weight = 0
  recent.forEach((h, i) => {
    const w = 5 - i
    const n = h.nbPartants || 12
    sum += w * Math.max(0, 1 - (h.position - 1) / Math.max(1, n - 1))
    weight += w
  })
  return sum / weight
}

// Musique PMU ("9p2p9p6p(25)9p") -> score de forme 0-1 (positions réelles publiées).
export function musiqueScore(musique) {
  if (!musique) return null
  const places = [...String(musique).matchAll(/(\d+|[DTAR])[a-z]/gi)].map((m) => m[1]).slice(0, 6)
  if (!places.length) return null
  let sum = 0
  let weight = 0
  places.forEach((p, i) => {
    const w = places.length - i
    // "0" = non placé (10e ou plus) ; D/T/A/R = incident.
    const pos = /^\d+$/.test(p) ? (+p === 0 ? 10 : Math.min(+p, 10)) : 10
    sum += w * (1 - (pos - 1) / 9)
    weight += w
  })
  return sum / weight
}
