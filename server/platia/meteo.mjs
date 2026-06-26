// Terrain « météo du jour » : filet de repli quand le pénétromètre officiel PMU
// n'est pas (encore) publié. La source principale du terrain reste la mesure
// pénétrométrique PMU (cf. analyse.mjs) ; ce module n'intervient que pour les
// courses sur gazon (typePiste HERBE) françaises sans mesure, en estimant le
// « going » à partir des précipitations récentes via Open-Meteo (API gratuite,
// sans clé). Toute défaillance laisse le terrain inconnu (jamais une valeur fausse).
import { fetchExt } from './fetchext.mjs'
import { diskGet, diskSet } from './cache.mjs'

// Coordonnées des hippodromes français, clé = code PMU. La grille Open-Meteo fait
// ~10 km : la position de la ville voisine suffit largement pour la pluviométrie.
// Les codes absents retombent sur le géocodage Open-Meteo (mis en cache).
const HIPPO_COORDS = {
  AGE: [44.21, 0.62], AIX: [45.69, 5.92], AMI: [49.91, 2.27], AVI: [43.95, 4.82],
  BOL: [44.28, 4.75], BOR: [43.26, 5.38], BRA: [48.66, 6.15], CAE: [49.20, -0.37],
  CHA: [49.19, 2.47], CHB: [47.72, -1.38], CHE: [49.64, -1.62], CHR: [48.43, 1.51],
  CLA: [49.34, 0.09], COM: [49.42, 2.82], CRA: [47.85, -0.95], CRO: [50.67, 3.13],
  DEA: [49.36, 0.07], DI2: [49.92, 1.08], DIE: [49.92, 1.08], ENG: [48.97, 2.30],
  FEU: [45.74, 4.23], GAL: [45.60, 4.31], GRA: [49.24, -1.18], HYE: [43.12, 6.15],
  LAT: [44.63, -1.14], LAV: [48.07, -0.77], LIS: [49.15, 0.23], LSO: [46.50, -1.78],
  LYO: [45.71, 4.90], MAR: [43.89, -0.50], PET: [47.18, -1.55], PON: [43.27, 5.42],
  REI: [49.25, 4.05], SAI: [48.84, 2.22], SSS: [47.84, -0.34], VIC: [46.11, 3.43],
  VIN: [48.84, 2.43],
  // Grands hippodromes pas encore croisés dans les données mais courants.
  LON: [48.86, 2.23], AUT: [48.85, 2.25], MLF: [48.95, 2.14], CAG: [43.66, 7.15],
  PAU: [43.29, -0.37], TOU: [43.62, 1.43], STR: [48.55, 7.79], FON: [48.42, 2.70],
}

const slug = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-')

// Résout les coordonnées d'un hippodrome : table interne, puis géocodage Open-Meteo
// (résultat — y compris négatif — mis en cache disque définitivement).
export async function hippoCoords(code, libelle) {
  if (code && HIPPO_COORDS[code]) {
    const [lat, lon] = HIPPO_COORDS[code]
    return { lat, lon }
  }
  const key = `geo:${code || ''}:${slug(libelle)}`
  const cached = diskGet('meteo', key)
  if (cached) return cached.coords
  try {
    const r = await fetchExt(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(libelle)}&count=1&country=FR&language=fr&format=json`,
      { json: true }
    )
    const hit = r.results?.[0]
    const coords = hit ? { lat: hit.latitude, lon: hit.longitude } : null
    diskSet('meteo', key, { coords }) // permanent (les hippodromes ne bougent pas)
    return coords
  } catch {
    return null
  }
}

// --- Estimation du terrain à partir de la pluie -----------------------------------
// Constantes calibrées pour le gazon, volontairement simples et ajustables :
// la piste retient surtout la pluie des dernières 72 h, en partie séchée par
// l'évapotranspiration (forte en été, faible en hiver).
const RAIN_W = [1, 1, 0.6, 0.3] // poids des jours J, J-1, J-2, J-3
const DRY = 0.5 // fraction de l'ET0 retranchée (capacité de séchage de la piste)
const SEUIL_SOUPLE = 5 // mm nets : en deçà → bon
const SEUIL_LOURD = 22 // mm nets : au-delà → lourd

const iso = (d) => d.toISOString().slice(0, 10)

async function dailyPrecip(lat, lon, startISO, endISO) {
  // Endpoint forecast pour le présent/futur proche (gère aussi quelques jours de
  // passé) ; archive (réanalyse) pour les dates plus anciennes (backtest).
  const recent = Date.parse(endISO) >= Date.now() - 6 * 24 * 3600e3
  const base = recent
    ? 'https://api.open-meteo.com/v1/forecast'
    : 'https://archive-api.open-meteo.com/v1/archive'
  const url =
    `${base}?latitude=${lat}&longitude=${lon}` +
    `&daily=precipitation_sum,et0_fao_evapotranspiration` +
    `&start_date=${startISO}&end_date=${endISO}&timezone=Europe%2FParis`
  const r = await fetchExt(url, { json: true })
  const t = r.daily?.time || []
  const rain = r.daily?.precipitation_sum || []
  const et0 = r.daily?.et0_fao_evapotranspiration || []
  const map = new Map()
  for (let i = 0; i < t.length; i++) map.set(t[i], { rain: rain[i], et0: et0[i] })
  return map
}

// Estime le bucket terrain (bon/souple/lourd) pour une course sur gazon.
// Renvoie null si la donnée météo est indisponible.
export async function terrainMeteo({ lat, lon, dateISO, code }) {
  const cacheKey = `going:${code || `${lat},${lon}`}:${dateISO}`
  const hit = diskGet('meteo', cacheKey)
  if (hit) return hit.info

  const D = new Date(`${dateISO}T12:00:00Z`)
  const start = new Date(D.getTime() - 3 * 24 * 3600e3)
  let map
  try {
    map = await dailyPrecip(lat, lon, iso(start), iso(D))
  } catch {
    return null
  }

  let rainW = 0
  let et0W = 0
  let nDays = 0
  let rain72 = 0
  for (let off = 0; off < RAIN_W.length; off++) {
    const day = iso(new Date(D.getTime() - off * 24 * 3600e3))
    const rec = map.get(day)
    if (!rec || rec.rain == null) continue
    nDays++
    rainW += rec.rain * RAIN_W[off]
    rain72 += rec.rain
    if (rec.et0 != null) et0W += rec.et0 * RAIN_W[off]
  }
  if (!nDays) return null

  const net = Math.max(0, rainW - DRY * et0W)
  const bucket = net > SEUIL_LOURD ? 'lourd' : net > SEUIL_SOUPLE ? 'souple' : 'bon'
  const info = {
    bucket,
    source: 'open-meteo',
    mm72h: Math.round(rain72),
    mmNet: Math.round(net),
    detail:
      `Estimé météo : ${Math.round(rain72)} mm de pluie sur 72 h ` +
      `(${Math.round(net)} mm nets après séchage) → terrain ${bucket}`,
  }
  // Cache court : la prévision se précise à l'approche de la course.
  diskSet('meteo', cacheKey, { info }, 6 * 3600e3)
  return info
}
