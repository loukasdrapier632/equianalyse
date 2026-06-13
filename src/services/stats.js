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
export function distanceBucket(d) {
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

// Profil du cheval croisé avec les conditions de LA course du jour : on compte,
// dans son historique réel PMU, ses sorties sur le même hippodrome et sur la même
// tranche de distance. Renvoie {hippodrome, distance} avec {runs, wins, podiums}
// ou null par dimension si aucune sortie comparable. 100 % réel.
export function courseProfile(history, { hippodrome, distance } = {}) {
  const played = (history || []).filter((h) => h.position != null)
  if (!played.length) return null
  const tally = (pred) => {
    const sub = played.filter(pred)
    if (!sub.length) return null
    return {
      runs: sub.length,
      wins: sub.filter((h) => h.position === 1).length,
      podiums: sub.filter((h) => h.position <= 3).length,
    }
  }
  const bucket = distanceBucket(distance)
  const norm = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '')
  const targetHippo = norm(hippodrome)
  const out = {
    hippodrome: targetHippo ? tally((h) => norm(h.hippodrome) === targetHippo) : null,
    distance: bucket ? tally((h) => distanceBucket(h.distance) === bucket) : null,
    bucket,
  }
  return out.hippodrome || out.distance ? out : null
}

// Familles de terrain (galop herbe + PSF) pour apparier l'historique réel du
// cheval au terrain du jour. L'ordre compte : « lourd » avant « souple » car
// « très souple » est un terrain gras (famille lourd), pas la famille souple.
const TERRAIN_FAMILIES = [
  { key: 'lourd', label: 'terrain lourd', re: /lourd|collant|tres ?souple|tr[eè]s ?souple/i },
  { key: 'souple', label: 'terrain souple', re: /souple/i },
  { key: 'bon', label: 'bon terrain', re: /bon|l[ée]ger/i },
  { key: 'psf', label: 'PSF', re: /psf|standard|sable|fibre/i },
]
export function terrainFamily(s) {
  const t = (s || '').toString().trim()
  if (!t || t === '—') return null
  for (const f of TERRAIN_FAMILIES) if (f.re.test(t)) return f
  return null
}

// Rendement du cheval sur la FAMILLE de terrain du jour, depuis son historique
// réel PMU. Renvoie null si terrain inconnu ou < 2 sorties comparables (honnête).
export function terrainAffinity(history, todayTerrain) {
  const fam = terrainFamily(todayTerrain)
  if (!fam) return null
  const played = (history || []).filter(
    (h) => h.position != null && terrainFamily(h.terrain)?.key === fam.key
  )
  if (played.length < 2) return null
  const wins = played.filter((h) => h.position === 1).length
  const podiums = played.filter((h) => h.position <= 3).length
  return { key: fam.key, label: fam.label, runs: played.length, wins, podiums, tauxPodium: podiums / played.length }
}

// Affinité « forte » digne d'une pastille : assez de sorties et bon rendement.
export function isAffinityStrong(a) {
  return !!a && a.runs >= 2 && (a.tauxPodium >= 0.5 || a.wins >= 1)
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

// Détection de réapparition (« rentrée ») : nombre de jours depuis la dernière
// course réelle avant raceDateIso (YYYY-MM-DD), + bilan du cheval sur ses
// précédentes rentrées. 100% calculé sur l'historique PMU réel.
const SEUIL_RENTREE = 60 // jours sans courir au-delà desquels on parle de rentrée

export function layoffInfo(history, raceDateIso) {
  const played = (history || []).filter((h) => h.iso)
  if (!played.length || !raceDateIso) return null
  const ref = new Date(raceDateIso)
  const past = played
    .filter((h) => new Date(h.iso) < ref)
    .sort((a, b) => b.iso.localeCompare(a.iso))
  if (!past.length) return null
  const days = Math.round((ref - new Date(past[0].iso)) / 864e5)
  // Bilan sur les rentrées passées : course dont le précédent écart dépasse le seuil.
  const chrono = [...played].sort((a, b) => a.iso.localeCompare(b.iso))
  let runs = 0, wins = 0, podiums = 0
  for (let i = 1; i < chrono.length; i++) {
    const gap = Math.round((new Date(chrono[i].iso) - new Date(chrono[i - 1].iso)) / 864e5)
    if (gap > SEUIL_RENTREE && chrono[i].position != null) {
      runs++
      if (chrono[i].position === 1) wins++
      if (chrono[i].position <= 3) podiums++
    }
  }
  return {
    days,
    lastDate: past[0].date,
    isReappearance: days > SEUIL_RENTREE,
    record: runs ? { runs, wins, podiums } : null,
  }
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
