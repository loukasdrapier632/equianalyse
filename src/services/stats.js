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

// « Bête noire » / hippodrome fétiche : compare le rendement du cheval SUR cet
// hippodrome à son rendement AILLEURS (reste de sa carrière) pour repérer un écart
// NET (il y adore ou déteste courir). Distinct de courseProfile, qui ne regarde que
// la performance absolue sur place. Renvoie null si échantillon insuffisant pour une
// comparaison honnête (≥ 3 sorties sur place ET ≥ 3 ailleurs).
export function hippodromeAffinity(history, hippodrome) {
  const norm = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '')
  const target = norm(hippodrome)
  if (!target) return null
  const played = (history || []).filter((h) => h.position != null)
  const here = played.filter((h) => norm(h.hippodrome) === target)
  const elsewhere = played.filter((h) => norm(h.hippodrome) !== target)
  if (here.length < 3 || elsewhere.length < 3) return null
  const placeRate = (a) => a.filter((h) => h.position <= 3).length / a.length
  const hereRate = placeRate(here)
  const baseline = placeRate(elsewhere)
  const edge = hereRate - baseline
  let verdict = null
  if (edge >= 0.2 && hereRate >= 0.5) verdict = 'love'
  else if (edge <= -0.25 && hereRate <= 0.25) verdict = 'hate'
  return {
    runs: here.length,
    wins: here.filter((h) => h.position === 1).length,
    podiums: here.filter((h) => h.position <= 3).length,
    hereRate,
    baseline,
    edge,
    verdict,
  }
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

const familyByKey = (k) => TERRAIN_FAMILIES.find((f) => f.key === k) || null
// Échelle du plus sec au plus lourd (PSF exclu : piste synthétique peu sensible).
const TERRAIN_LADDER = ['bon', 'souple', 'lourd']
const shortTerrain = (fam) => (fam?.label || '').replace(/^terrain /, '')

// Évolution PRÉDITE du terrain à partir de la météo prévue (nébulosité PMU) et de
// l'état actuel : pluie annoncée → le terrain se dégrade d'un cran vers le lourd ;
// temps sec/ensoleillé → il s'assèche d'un cran. Renvoie null si terrain PSF,
// inconnu, déjà à l'extrémité, ou aucun signal météo exploitable. 100% données réelles.
export function terrainOutlook(meteo, todayTerrain) {
  const fam = terrainFamily(todayTerrain)
  if (!fam || fam.key === 'psf') return null
  const i = TERRAIN_LADDER.indexOf(fam.key)
  if (i < 0) return null
  const ciel = `${meteo?.cielLong || ''} ${meteo?.cielCourt || ''}`.toLowerCase()
  const rain = /orage|pluie|averse|bruine|neige/.test(ciel)
  const dry = /soleil|d[ée]gag|ensoleill|clair/.test(ciel)
  if (rain && i < TERRAIN_LADDER.length - 1) {
    const to = familyByKey(TERRAIN_LADDER[i + 1])
    return { dir: 'worse', from: fam, to, toShort: shortTerrain(to), ciel: meteo?.cielCourt || '' }
  }
  if (dry && i > 0) {
    const to = familyByKey(TERRAIN_LADDER[i - 1])
    return { dir: 'better', from: fam, to, toShort: shortTerrain(to), ciel: meteo?.cielCourt || '' }
  }
  return null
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

// Médiane d'un tableau de nombres (null si vide).
function median(arr) {
  const a = [...arr].sort((x, y) => x - y)
  const n = a.length
  if (!n) return null
  return n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2
}

const normHippo = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '')

// Conditions de prédilection : modalité (tranche de distance / famille de terrain /
// hippodrome) où le cheval réussit le MIEUX, calculée sur son historique réel PMU.
// Renvoie {distance, terrain, hippodrome} ; chaque entrée = {label, runs, wins, podiums, tauxPodium} ou null.
export function preferredConditions(stats) {
  if (!stats) return null
  const best = (groups, minRuns) => {
    const elig = (groups || []).filter((g) => g.courses >= minRuns && g.tauxPodium > 0)
    if (!elig.length) return null
    const top = [...elig].sort((a, b) => b.tauxPodium - a.tauxPodium || b.courses - a.courses)[0]
    return { label: top.label, runs: top.courses, wins: top.victoires, podiums: top.podiums, tauxPodium: top.tauxPodium }
  }
  return {
    distance: best(stats.byDistance, 2),
    terrain: best(stats.byTerrain, 2),
    hippodrome: best(stats.byHippodrome, 2),
  }
}

// Verdict des conditions de LA course du jour vs l'historique réel du cheval.
// Pour chaque dimension fournie (distance/terrain/hippodrome) : compare le taux de
// podium du cheval dans cette condition à sa moyenne, et signale si c'est sa
// modalité de prédilection. Renvoie null si trop peu d'historique pour juger.
// status : 'ideal' (✅ sa meilleure) · 'good' (à l'aise) · 'bad' (⚠️ défavorable)
//          · 'neutral' (sans préférence) · 'unknown' (jamais couru dans ces conditions).
export function conditionVerdicts(history, cond = {}) {
  const played = (history || []).filter((h) => h.position != null)
  if (played.length < 4) return null
  const baseline = played.filter((h) => h.position <= 3).length / played.length

  const verdict = (subset, isBest) => {
    if (!subset.length) return { status: 'unknown', runs: 0 }
    const podiums = subset.filter((h) => h.position <= 3).length
    const wins = subset.filter((h) => h.position === 1).length
    const rate = podiums / subset.length
    let status = 'neutral'
    if (subset.length >= 2) {
      if (isBest && rate >= Math.max(baseline, 0.34)) status = 'ideal'
      else if (rate >= baseline + 0.12) status = 'good'
      else if (rate <= baseline - 0.15) status = 'bad'
    }
    return { status, runs: subset.length, wins, podiums, rate }
  }

  const out = []

  if (cond.distance) {
    const bucket = distanceBucket(cond.distance)
    if (bucket) {
      const here = played.filter((h) => distanceBucket(h.distance) === bucket)
      const groups = groupRates(played, (h) => distanceBucket(h.distance)).filter((g) => g.courses >= 2)
      const top = groups.sort((a, b) => b.tauxPodium - a.tauxPodium)[0]
      const isBest = !!top && top.label === bucket && top.tauxPodium > baseline
      out.push({ dim: 'distance', label: 'Distance', value: bucket, ...verdict(here, isBest) })
    }
  }

  if (cond.terrain) {
    const fam = terrainFamily(cond.terrain)
    if (fam) {
      const here = played.filter((h) => terrainFamily(h.terrain)?.key === fam.key)
      const fams = {}
      played.forEach((h) => { const f = terrainFamily(h.terrain); if (f) (fams[f.key] ||= []).push(h) })
      const ranked = Object.entries(fams)
        .filter(([, a]) => a.length >= 2)
        .map(([k, a]) => ({ k, rate: a.filter((h) => h.position <= 3).length / a.length }))
        .sort((a, b) => b.rate - a.rate)
      const isBest = !!ranked[0] && ranked[0].k === fam.key && ranked[0].rate > baseline
      out.push({ dim: 'terrain', label: 'Terrain', value: fam.label, ...verdict(here, isBest) })
    }
  }

  if (cond.hippodrome) {
    const target = normHippo(cond.hippodrome)
    if (target) {
      const here = played.filter((h) => normHippo(h.hippodrome) === target)
      const groups = groupRates(played, (h) => h.hippodrome).filter((g) => g.courses >= 2)
      const top = groups.sort((a, b) => b.tauxPodium - a.tauxPodium)[0]
      const isBest = !!top && normHippo(top.label) === target && top.tauxPodium > baseline
      out.push({ dim: 'hippodrome', label: 'Hippodrome', value: cond.hippodrome, ...verdict(here, isBest) })
    }
  }

  return out.length ? { baseline, verdicts: out } : null
}

// Montée / descente de catégorie : compare l'allocation (€) de la course du jour à
// la médiane des allocations des dernières sorties réelles du cheval. 100% PMU.
// dir : 'up' (≥ +40 % : course plus relevée) · 'down' (≤ −28 % : plus faible) · 'stable'.
export function classMove(history, courseAllocation) {
  const alloc = Number(courseAllocation)
  if (!alloc || alloc <= 0) return null
  const recent = (history || []).filter((h) => h.position != null && h.allocation > 0).slice(0, 5)
  if (recent.length < 2) return null
  const ref = median(recent.map((h) => h.allocation))
  if (!ref) return null
  const ratio = alloc / ref
  let dir = 'stable'
  if (ratio >= 1.4) dir = 'up'
  else if (ratio <= 0.72) dir = 'down'
  return { dir, ratio, allocation: alloc, reference: ref, n: recent.length }
}

// « Bien engagé » / « surchargé » en handicap : confronte la forme récente du
// cheval (form ∈ [0,1], cf. formScore) à sa place dans la hiérarchie des poids
// (weightPct ∈ [0,1] : 0 = bas du handicap, 1 = top poids, cf. handicapWeightRanks).
// edge = form − weightPct : positif = court mieux que son poids ne le suggère.
//   'bien' (🟢) edge ≥ +0,30  ·  'sur' (🔴) edge ≤ −0,30  ·  null sinon.
export function engagementHandicap(form, weightPct) {
  if (form == null || weightPct == null) return null
  const edge = form - weightPct
  let status = null
  if (edge >= 0.3) status = 'bien'
  else if (edge <= -0.3) status = 'sur'
  return { status, edge, form, weightPct }
}

// --- Analyse des commentaires d'après-course PMU (source GENY) -----------------
// Détecte les chevaux « battus mais à suivre » : malchanceux (gênés, enfermés,
// privés de parcours) ou qui ont bien terminé malgré tout. 100% texte réel PMU.
const TROUBLE_RE = /bloqu[ée]|coinc[ée]|enferm[ée]|encombr[ée]|g[êe]n[ée]|bouscul[ée]|[àa] l[' ]?[ée]troit|priv[ée]e? de parcours|course [àa] refaire|n[' ]?a (?:pas |jamais )?(?:pu|r[ée]ussi)?\s*(?:[àa]\s*)?(?:se d[ée]gager|s[' ]?extraire|sortir|s[' ]?exprimer)|sans (?:parcours|r[ée]ussite dans le parcours)|manqu[ée]e? de place|mal (?:parti|plac[ée])|chev[ao]ux? devant (?:elle|lui)|trop de (?:retard|terrain)|attend\w* (?:une |l[' ]?)?ouverture/i
const RANON_RE = /bien (?:fini|termin|prolong|revenu|repris|acc[ée]l[ée]r)|fin(?:i|it|issait)?\s+(?:fort|en force)|belle?\s+(?:fin de course|acc[ée]l[ée]ration|pointe)|terminait? bien|bon finish|reven(?:ait|u)\s+(?:bien|fort)|perdu sur le fil|[ée]chou\w*\s+de peu|battu de peu|de peu pour|n[' ]?a pas d[ée]m[ée]rit|m[ée]ritait mieux|encourageant|avec (?:des|du)\s+(?:ressources|r[ée]pondant|moyens|reste)/i
const NEGATIVE_RE = /jamais (?:dans le coup|en course|inqui[ée]t[ée])|sans (?:r[ée]action|acc[ée]l[ée]ration|moyens)|tr[èe]s d[ée]cev|a d[ée][çc]u|d[ée]cevant|n[' ]?a rien montr[ée]|aucun(?:e)? r[ée]action/i

export function unluckyRun(comment) {
  const t = (comment || '').toString().trim()
  if (!t) return null
  const trouble = TROUBLE_RE.test(t)
  const ranOn = RANON_RE.test(t)
  const negative = NEGATIVE_RE.test(t)
  if (!trouble && !ranOn) return null
  // À suivre : malchanceux (la malchance prime sur un verdict négatif), ou bien
  // fini sans commentaire franchement négatif par ailleurs.
  const follow = trouble || (ranOn && !negative)
  const reasons = []
  if (trouble) reasons.push('malchanceux dans le parcours')
  if (ranOn) reasons.push('a bien terminé')
  return { trouble, ranOn, negative, follow, reasons }
}

// --- Style de course (meneur / suiveur / finisseur) ---------------------------
// Déduit le style de course depuis le commentaire d'après-course (source Geny).
// PMU n'expose AUCUNE position de passage structurée : le seul signal de style
// est le texte du commentaire, qui est ~chronologique et décrit d'abord la
// position de DÉPART du cheval (« Vite aux avant-postes », « Patiente à l'arrière
// du peloton », « Vite pointée à mi-peloton »). On classe sur cette 1re position.
//
// MILIEU est testé AVANT AVANT : « au contact des animatrices » = collé aux
// meneurs (suiveur), pas meneur — sinon le mot « animat… » le ferait basculer
// meneur à tort.
const STYLE_AVANT_RE = /\ben t[êe]te\b|avant[- ]?poste|animat(?:eur|rice|rices|eurs)|de bout en bout|t[êe]te de course|pris(?:e)? la t[êe]te|fait la course en t[êe]te|impos[ée] (?:son|le) train|command(?:é|ait|e)\b/i
const STYLE_MILIEU_RE = /mi[- ]?peloton|milieu de (?:peloton|bande)|dans le peloton|au sein du peloton|[àa] hauteur|au contact|bien plac[ée]|en bonne place|[ée]pous[ée] le train|dans le sillage|sage dans/i
const STYLE_ARRIERE_RE = /[àa] l[' ]?arri[èe]re|en queue|queue d[eu]\s+\w+|\bdernie?r[es]?\b|patien(?:t|te|té|ce)|attentiste|temporis|en fin de peloton|dans les profondeurs|en retrait|peu press[ée]/i

function classifyStyleText(str) {
  const t = (str || '').toString()
  if (STYLE_MILIEU_RE.test(t)) return 'suiveur'
  if (STYLE_AVANT_RE.test(t)) return 'meneur'
  if (STYLE_ARRIERE_RE.test(t)) return 'finisseur'
  return null
}

// Renvoie 'meneur' | 'suiveur' | 'finisseur' | null pour UN commentaire.
// On privilégie la 1re proposition (avant la première virgule) = position de
// départ ; à défaut on scanne tout le texte.
export function runningStyle(comment) {
  const t = (comment || '').toString().trim()
  if (!t) return null
  const head = t.split(',')[0]
  return classifyStyleText(head) || classifyStyleText(t)
}

// Agrège les styles d'un lot de commentaires (l'historique d'un cheval).
// `dominant` = style le plus fréquent ; `mixed` si égalité en tête (polyvalent).
export function aggregateStyle(comments) {
  const counts = { meneur: 0, suiveur: 0, finisseur: 0 }
  let classified = 0
  for (const c of comments || []) {
    const s = runningStyle(c)
    if (s) { counts[s] += 1; classified += 1 }
  }
  const entries = Object.entries(counts).filter(([, n]) => n > 0)
  entries.sort((a, b) => b[1] - a[1])
  const dominant = entries.length ? entries[0][0] : null
  const mixed = entries.length > 1 && entries[0][1] === entries[1][1]
  return { n: (comments || []).length, classified, counts, dominant, mixed }
}

// --- Indice de vitesse / chronos ----------------------------------------------
// Réduction kilométrique (trot/monté) normalisée en SECONDES/km. PMU la livre en
// millisecondes en direct (~75800) et en centièmes dans l'historique (~7580).
export function reductionKmSeconds(v) {
  const n = Number(v)
  if (!n || n <= 0) return null
  return n > 20000 ? n / 1000 : n / 100
}

// Secondes/km -> chrono lisible « 1'15"8 ».
export function fmtReductionKm(sec) {
  if (sec == null) return null
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  const d = Math.round((sec - Math.floor(sec)) * 10)
  return `${m}'${String(s).padStart(2, '0')}"${d}`
}

// Indice de vitesse trot 0-100 (indicatif) : ~68 s/km = très rapide (100),
// ~85 s/km = lent (≈40). Permet une lecture/couleur rapide ; la réduction brute
// reste la donnée de référence (déjà comparable d'une distance à l'autre).
export function trotSpeedIndex(sec) {
  if (sec == null) return null
  return Math.max(0, Math.min(100, Math.round(100 - (sec - 68) * 3.5)))
}

// Vitesse moyenne du 1er depuis le temps total (ms) et la distance (m) : sert à
// comparer le « niveau chronométrique » d'une course (galop : pas de temps/cheval).
export function raceSpeed(durationMs, distanceM) {
  const ms = Number(durationMs), d = Number(distanceM)
  if (!ms || ms <= 0 || !d || d <= 0) return null
  const mps = d / (ms / 1000)
  return { mps, kmh: mps * 3.6, secPerKm: 1000 / mps }
}

// --- « À pardonner » : excuse de la dernière sortie ---------------------------
// Repère un INCIDENT (et non un vrai classement) à la PLUS RÉCENTE ligne de
// musique : D = disqualifié · T = tombé · A = arrêté · R = a refusé/rétrogradé.
// La mauvaise « place » affichée ne reflète alors pas la valeur du cheval : la
// ligne est à oublier. 100 % basé sur la musique PMU réelle (1er token = + récent).
const INCIDENT_LBL = { D: 'Disqualifié', T: 'Tombé', A: 'Arrêté', R: 'A refusé / rétrogradé' }

export function lastRunExcuse(musique) {
  if (!musique) return null
  // 1er token = course la plus récente : <position|incident><lettre de discipline>.
  // Un marqueur d'année « (25) » n'est pas suivi d'une lettre, donc il est ignoré.
  const m = String(musique).match(/(\d+|[DTAR])[a-z]/i)
  if (!m) return null
  const code = m[1].toUpperCase()
  if (!INCIDENT_LBL[code]) return null // une vraie place (chiffre) n'est pas une excuse
  return { code, label: INCIDENT_LBL[code] }
}

// --- « Écurie qui lance bien » : réussite de l'entraîneur avec ses débutants ----
// À partir des stats de premières sorties de l'entraîneur (calculées par l'index
// PMU : 1ʳᵉ apparition de chaque cheval, cf. RPC trainer_debut_stats), dit si
// l'écurie lance MIEUX que le hasard ses chevaux qui débutent. Échantillon mini
// requis (sinon bruit) ; seuils nettement au-dessus du hasard (place top 3 ~25-30 %
// au hasard sur un peloton, victoire ~7-10 %). Pure & testable.
export function debutVerdict(s) {
  if (!s || !s.debuts || s.debuts < 8) return null
  const place = s.podiums / s.debuts
  const win = s.wins / s.debuts
  if (win < 0.15 && place < 0.4) return null
  return { debuts: s.debuts, win, place, strong: win >= 0.2 || place >= 0.5 }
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

// --- Résumé de carrière (fratrie utérine) -------------------------------------
// Condense les perfs d'index PMU d'un cheval (deepHistory : { rang, distance,
// terrain, hippodrome, date }) en un a priori direct pour comparer des frères et
// sœurs : volume, meilleure performance, tranche de distance et famille de terrain
// de prédilection (celles qui rassemblent le plus de podiums). PURE & testable.
export function careerSummary(perfs) {
  const runs = (perfs || []).filter((h) => h.rang != null)
  if (!runs.length) return { courses: 0, wins: 0, podiums: 0, best: null, distance: null, terrain: null, lastDate: null }
  const wins = runs.filter((h) => h.rang === 1).length
  const podiums = runs.filter((h) => h.rang <= 3).length
  // Meilleure perf : plus petit rang ; à rang égal, la plus récente.
  const best = [...runs].sort((a, b) => a.rang - b.rang || String(b.date || '').localeCompare(String(a.date || '')))[0]
  // Prédilection : la clé (distance/terrain) qui rassemble le plus de podiums, à
  // défaut le plus de courses ; on ne retient que ce qui a produit ≥ 1 top-3.
  const prefBy = (keyFn) => {
    const m = new Map()
    for (const h of runs) {
      const k = keyFn(h)
      if (!k) continue
      const e = m.get(k) || { key: k, courses: 0, podiums: 0 }
      e.courses++
      if (h.rang <= 3) e.podiums++
      m.set(k, e)
    }
    const rows = [...m.values()].filter((r) => r.podiums > 0)
    if (!rows.length) return null
    rows.sort((a, b) => b.podiums - a.podiums || b.courses - a.courses)
    return rows[0]
  }
  const lastDate = runs.map((h) => h.date).filter(Boolean).sort().slice(-1)[0] || null
  return {
    courses: runs.length,
    wins,
    podiums,
    best: { rang: best.rang, hippodrome: best.hippodrome || null, distance: best.distance || null, date: best.date || null },
    distance: prefBy((h) => distanceBucket(h.distance)),
    terrain: prefBy((h) => { const f = terrainFamily(h.terrain); return f ? f.label.replace(/\bterrain\b/i, '').trim() : null }),
    lastDate,
  }
}
