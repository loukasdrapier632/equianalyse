// Données géographiques pour la carte des réunions du jour. Le contour de la France
// ET les hippodromes sont exprimés en (lat, lon) réels et projetés par la MÊME
// fonction → les points tombent toujours au bon endroit sur la silhouette, sans
// dépendance externe (pas de lib de carto, bundle léger).

// Contour métropolitain simplifié (lat, lon), tracé dans le sens horaire depuis la
// pointe bretonne. Volontairement basse résolution : c'est une silhouette repère.
export const FRANCE_OUTLINE = [
  [48.7, -4.8], [48.6, -2.0], [49.7, -1.9], [49.4, -0.2], [50.1, 1.6], [51.0, 2.5],
  [50.3, 4.8], [49.5, 6.1], [48.6, 7.8], [47.6, 7.6], [46.4, 6.9], [45.9, 7.0],
  [44.1, 7.5], [43.7, 7.5], [43.3, 6.6], [43.3, 5.4], [43.5, 4.0], [42.9, 3.0],
  [42.5, 1.9], [43.0, -1.4], [43.4, -1.8], [44.6, -1.2], [45.6, -1.0], [46.5, -1.8],
  [47.3, -2.5], [47.6, -3.4], [48.0, -4.7],
]

// Hippodromes français réguliers : { match (sous-chaînes normalisées du libellé
// PMU), lat, lon }. Le matching est tolérant (inclusion dans un sens ou l'autre).
const HIPPODROMES = [
  { match: ['vincennes'], lat: 48.83, lon: 2.43 },
  { match: ['enghien'], lat: 48.97, lon: 2.30 },
  { match: ['longchamp'], lat: 48.86, lon: 2.23 },
  { match: ['auteuil'], lat: 48.85, lon: 2.25 },
  { match: ['saint-cloud', 'st-cloud', 'cloud'], lat: 48.84, lon: 2.21 },
  { match: ['chantilly'], lat: 49.19, lon: 2.47 },
  { match: ['maisons-laffitte', 'laffitte'], lat: 48.95, lon: 2.14 },
  { match: ['compiegne'], lat: 49.42, lon: 2.82 },
  { match: ['rambouillet'], lat: 48.64, lon: 1.83 },
  { match: ['fontainebleau'], lat: 48.42, lon: 2.70 },
  { match: ['chartres'], lat: 48.45, lon: 1.49 },
  { match: ['deauville'], lat: 49.36, lon: 0.07 },
  { match: ['clairefontaine'], lat: 49.35, lon: 0.10 },
  { match: ['cabourg'], lat: 49.28, lon: -0.12 },
  { match: ['caen'], lat: 49.20, lon: -0.34 },
  { match: ['lisieux'], lat: 49.15, lon: 0.23 },
  { match: ['argentan'], lat: 48.74, lon: -0.02 },
  { match: ['graignes'], lat: 49.23, lon: -1.13 },
  { match: ['vire'], lat: 48.84, lon: -0.89 },
  { match: ['cherbourg'], lat: 49.64, lon: -1.62 },
  { match: ['croise', 'laroche', 'marcq'], lat: 50.68, lon: 3.13 },
  { match: ['amiens'], lat: 49.92, lon: 2.30 },
  { match: ['la capelle', 'capelle'], lat: 49.97, lon: 3.92 },
  { match: ['mauquenchy'], lat: 49.63, lon: 1.38 },
  { match: ['reims'], lat: 49.25, lon: 4.03 },
  { match: ['nancy'], lat: 48.69, lon: 6.18 },
  { match: ['strasbourg', 'hoerdt'], lat: 48.70, lon: 7.79 },
  { match: ['lyon-parilly', 'parilly'], lat: 45.71, lon: 4.90 },
  { match: ['lyon-la-soie', 'la soie', 'la-soie'], lat: 45.77, lon: 4.93 },
  { match: ['vichy'], lat: 46.11, lon: 3.45 },
  { match: ['moulins'], lat: 46.57, lon: 3.33 },
  { match: ['bourbon-lancy', 'bourbon'], lat: 46.62, lon: 3.77 },
  { match: ['saint-galmier', 'galmier'], lat: 45.59, lon: 4.32 },
  { match: ['feurs'], lat: 45.74, lon: 4.22 },
  { match: ['divonne'], lat: 46.36, lon: 6.14 },
  { match: ['aix-les-bains', 'aix les bains'], lat: 45.69, lon: 5.92 },
  { match: ['marseille-borely', 'borely'], lat: 43.26, lon: 5.38 },
  { match: ['marseille-vivaux', 'vivaux'], lat: 43.27, lon: 5.41 },
  { match: ['cagnes'], lat: 43.66, lon: 7.16 },
  { match: ['hyeres'], lat: 43.12, lon: 6.15 },
  { match: ['salon'], lat: 43.64, lon: 5.10 },
  { match: ['avignon'], lat: 43.95, lon: 4.82 },
  { match: ['toulouse'], lat: 43.58, lon: 1.40 },
  { match: ['tarbes'], lat: 43.23, lon: 0.07 },
  { match: ['pau'], lat: 43.32, lon: -0.37 },
  { match: ['dax'], lat: 43.71, lon: -1.05 },
  { match: ['mont-de-marsan', 'marsan'], lat: 43.89, lon: -0.50 },
  { match: ['agen'], lat: 44.20, lon: 0.62 },
  { match: ['bordeaux', 'bouscat'], lat: 44.86, lon: -0.61 },
  { match: ['nantes'], lat: 47.25, lon: -1.52 },
  { match: ['angers', 'eventard'], lat: 47.54, lon: -0.55 },
  { match: ['le lion', 'lion-d'], lat: 47.63, lon: -0.71 },
  { match: ['le mans', 'mans'], lat: 48.00, lon: 0.20 },
  { match: ['laval'], lat: 48.07, lon: -0.77 },
  { match: ['craon'], lat: 47.85, lon: -0.95 },
  { match: ['meslay'], lat: 47.95, lon: -0.55 },
  { match: ['chateaubriant'], lat: 47.72, lon: -1.37 },
  { match: ['senonnes', 'pouance'], lat: 47.79, lon: -1.18 },
  { match: ['pornichet', 'la baule', 'baule'], lat: 47.27, lon: -2.34 },
  { match: ['pontchateau'], lat: 47.44, lon: -2.09 },
  { match: ['cordemais'], lat: 47.28, lon: -1.88 },
  { match: ['machecoul'], lat: 46.99, lon: -1.82 },
  { match: ['la roche', 'roche-sur-yon'], lat: 46.67, lon: -1.43 },
  { match: ['les sables', 'sables'], lat: 46.50, lon: -1.78 },
  { match: ['saint-brieuc', 'brieuc'], lat: 48.51, lon: -2.77 },
  { match: ['chatelaillon', 'la rochelle'], lat: 46.07, lon: -1.09 },
  { match: ['royan'], lat: 45.63, lon: -1.03 },
  { match: ['lignieres'], lat: 46.75, lon: 2.18 },
]

const norm = (s) =>
  String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim()

// Coordonnées (lat, lon) d'un hippodrome depuis son libellé PMU, ou null si inconnu.
export function hippoCoords(name) {
  const n = norm(name)
  if (!n) return null
  for (const h of HIPPODROMES) {
    if (h.match.some((m) => n.includes(m) || m.includes(n))) return { lat: h.lat, lon: h.lon }
  }
  return null
}

// Projection (lat, lon) -> plan, à mettre à l'échelle ensuite. cos(46.5°) corrige
// le resserrement des longitudes aux latitudes françaises (silhouette non écrasée).
const COS_MID = Math.cos((46.5 * Math.PI) / 180)
export const project = (lat, lon) => ({ x: lon * COS_MID, y: -lat })

// Construit une fonction de mise à l'échelle vers une viewBox W×H (padding pad),
// cadrée sur le contour fourni. Renvoie (lat, lon) -> { x, y } en pixels.
export function makeFitter(outline, W, H, pad = 12) {
  const pts = outline.map(([la, lo]) => project(la, lo))
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y)
  const minX = Math.min(...xs), maxX = Math.max(...xs)
  const minY = Math.min(...ys), maxY = Math.max(...ys)
  const sx = (W - 2 * pad) / (maxX - minX)
  const sy = (H - 2 * pad) / (maxY - minY)
  const s = Math.min(sx, sy)
  const offX = pad + ((W - 2 * pad) - s * (maxX - minX)) / 2
  const offY = pad + ((H - 2 * pad) - s * (maxY - minY)) / 2
  return (lat, lon) => {
    const p = project(lat, lon)
    return { x: offX + (p.x - minX) * s, y: offY + (p.y - minY) * s }
  }
}
