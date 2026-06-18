// Parsing du PDF « Statistiques Tracking » France Galop / McLloyd (sectionnels).
// On exploite le PDF officiel (cf. /api/tracking) au lieu de juste le lier : la
// page 1 est un tableau récapitulatif dont les colonnes sont à des positions x
// stables (gabarit fixe). On reconstruit la grille via les coordonnées des tokens
// (pdfjs) plutôt que le flux texte (qui sort en colonnes, illisible).
//
// Chaque cheval occupe DEUX lignes : la principale (n°, cheval, arrivée, vitesse
// max, temps officiel, derniers 600m, parcouru vs 1er) et une sous-ligne ((corde),
// jockey). Colonnes utiles (centres x observés) : n°≈22, cheval/jockey≈48,
// arrivée≈189, vitesse max≈230, temps officiel≈632, derniers 600m≈744, parcouru≈805.
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'

// "00:33.60" (mm:ss.cc) ou "1'03\"79" -> secondes. null si non parsable.
export function timeToSec(str) {
  if (!str) return null
  let m = /^(\d+):(\d{2})\.(\d{1,2})$/.exec(str)
  if (m) return +m[1] * 60 + +m[2] + +`0.${m[3]}`
  m = /^(\d+)'(\d{2})"(\d{1,2})$/.exec(str)
  if (m) return +m[1] * 60 + +m[2] + +`0.${m[3]}`
  return null
}

// Regroupe les tokens d'une page en lignes (tolérance verticale), triées de haut
// en bas, cellules triées de gauche à droite.
function toRows(items, tol = 3) {
  const list = items
    .filter((i) => i.str && i.str.trim())
    .map((i) => ({ x: i.transform[4], y: i.transform[5], s: i.str.trim() }))
    .sort((a, b) => b.y - a.y || a.x - b.x)
  const rows = []
  let cur = null
  for (const it of list) {
    if (!cur || Math.abs(cur.y - it.y) > tol) { cur = { y: it.y, cells: [] }; rows.push(cur) }
    cur.cells.push(it)
  }
  return rows
}

// Première cellule dont x ∈ [min,max] (et qui matche un motif optionnel).
function pick(cells, min, max, re) {
  for (const c of cells) if (c.x >= min && c.x < max && (!re || re.test(c.s))) return c.s
  return null
}

const NUM_RE = /^\d{1,2}$/
const CORDE_RE = /^\((\d{1,2})\)$/
const TIME_RE = /^\d+:\d{2}\.\d{1,2}$/
const REDK_RE = /^\d+'\d{2}"\d{1,2}$/
const SPEED_RE = /^\d{2,3},\d{1,2}$/
const SIGNED_RE = /^-?\d{1,2},\d{1,2}$/

// Parse le buffer PDF -> { available, course, runners, leaderSplits }.
// runners: [{ num, corde, cheval, jockey, rang, vitesseMax, tempsOfficielSec,
//             derniers600mSec, derniers600m, parcouruVs1er }]
export async function parseTrackingPdf(buf) {
  const doc = await getDocument({ data: new Uint8Array(buf), useSystemFonts: false }).promise
  const page = await doc.getPage(1)
  const tc = await page.getTextContent()
  const rows = toRows(tc.items)

  // En-tête course : la ligne "C1 - PRIX ... - 1100m" et le redk du 1er.
  const flat = rows.map((r) => r.cells.map((c) => c.s).join(' '))
  const titreLine = flat.find((l) => /^C\d+\s*-/.test(l)) || ''
  const distance = (() => { const m = /(\d{3,4})\s*m\b/.exec(titreLine); return m ? +m[1] : null })()
  const titre = titreLine.replace(/\s*-\s*\d{3,4}\s*m.*$/, '').replace(/^C\d+\s*-\s*/, '').trim()
  const hippodrome = (flat.find((l) => /Statistiques Tracking/i.test(l)) ? flat[flat.findIndex((l) => /Statistiques Tracking/i.test(l)) + 1] : '') || ''
  const redkLine = flat.find((l) => /Redk du 1er/i.test(l)) || ''
  const redk1er = (REDK_RE.exec(redkLine.replace(/.*:\s*/, '')) || [])[0] || null

  // Index des lignes principales (n° entier en tête) + appairage à la sous-ligne.
  const runners = []
  for (let i = 0; i < rows.length; i++) {
    const main = rows[i]
    const num = pick(main.cells, 14, 35, NUM_RE)
    const cheval = pick(main.cells, 40, 170)
    // Une ligne principale a un n° à gauche ET un nom de cheval (pas une "(corde)").
    if (!num || !cheval || /^\(/.test(cheval) || !/[A-Za-zÀ-ÿ]/.test(cheval)) continue
    const sub = rows[i + 1]
    const corde = sub ? (CORDE_RE.exec(pick(sub.cells, 12, 35, CORDE_RE) || '') || [])[1] : null
    const jockey = sub ? pick(sub.cells, 40, 170) : null
    if (!corde && !/[A-Za-z]/.test(jockey || '')) continue // pas une vraie paire cheval/jockey

    const np = /NON ?PARTANT/i.test(jockey || '')
    const rangStr = pick(main.cells, 178, 208, NUM_RE)
    const vMax = pick(main.cells, 220, 248, SPEED_RE)
    const tOff = pick(main.cells, 622, 648, TIME_RE)
    const d600 = pick(main.cells, 730, 765, TIME_RE)
    const parc = pick(main.cells, 790, 822, SIGNED_RE)

    runners.push({
      num: +num,
      corde: corde ? +corde : null,
      cheval,
      jockey: np ? null : (jockey || null),
      np,
      rang: rangStr ? +rangStr : null,
      vitesseMax: vMax ? +vMax.replace(',', '.') : null,
      tempsOfficiel: tOff || null,
      tempsOfficielSec: timeToSec(tOff),
      derniers600m: d600 || null,
      derniers600mSec: timeToSec(d600),
      parcouruVs1er: parc != null ? +parc.replace(',', '.') : null,
    })
    i++ // on a consommé la sous-ligne
  }

  await doc.destroy()
  return annotate({
    available: runners.length > 0,
    course: { titre, hippodrome: hippodrome.trim(), distance, redk1er },
    runners,
  })
}

// Profil de TRAIN de la course, déduit des sectionnels du VAINQUEUR (rang 1) :
// on compare sa vitesse sur les 600 derniers mètres à sa vitesse sur le reste du
// parcours. Un finish nettement plus rapide que le début = course lancée
// lentement (« petit train », sit-and-sprint) qui flatte les finisseurs ; un
// finish plus lent ou égal = train soutenu/honnête, où finir fort a une vraie
// valeur. Renvoie null si les données nécessaires manquent (distance de la
// course, temps officiel et dernier 600m du 1er). Pur, testable.
export function computePace(parsed) {
  const D = parsed.course?.distance
  const leader = (parsed.runners || []).find((r) => !r.np && r.rang === 1)
  const T = leader?.tempsOfficielSec
  const L = leader?.derniers600mSec
  if (!D || D <= 600 || !T || !L || T - L <= 0) return null
  const finishSpeed = 600 / L // m/s sur les 600 derniers mètres
  const earlySpeed = (D - 600) / (T - L) // m/s sur le reste du parcours
  const ratio = finishSpeed / earlySpeed
  // Le début est toujours un peu lent (départ), donc un léger négatif-split est
  // normal : on ne parle de « petit train » qu'au-delà de +6 %, et de train
  // « soutenu » que si le finish est plus lent que le début (split positif).
  const profile = ratio >= 1.06 ? 'lent' : ratio <= 0.99 ? 'rapide' : 'regulier'
  return {
    profile,
    ratio: Math.round(ratio * 1000) / 1000,
    finishSpeed: Math.round(finishSpeed * 100) / 100,
    earlySpeed: Math.round(earlySpeed * 100) / 100,
    leaderNum: leader.num,
  }
}

// Ajoute les signaux dérivés (pur, testable) : classement de la vitesse de fin
// (dernier 600m) et flag « à racheter » = a fini nettement plus vite que ne le dit
// son rang (finisseur enfermé / lancé trop tard). On classe sur le dernier 600m
// croissant (le plus rapide = pointe de fin n°1).
export function annotate(parsed) {
  const ran = parsed.runners.filter((r) => !r.np && r.derniers600mSec != null)
  const byFinish = [...ran].sort((a, b) => a.derniers600mSec - b.derniers600mSec)
  byFinish.forEach((r, i) => { r.finishSpeedRank = i + 1 })
  const bestVmax = Math.max(0, ...ran.map((r) => r.vitesseMax || 0))
  for (const r of parsed.runners) {
    r.topSpeed = r.vitesseMax != null && r.vitesseMax === bestVmax
    // Écart entre rang à l'arrivée et rang de vitesse de fin (>0 = a fini plus
    // fort que classé). « À racheter » si pointe de fin dans le top 3, rang ≥ 4,
    // et au moins 3 places gagnées par la vitesse de fin.
    if (r.rang != null && r.finishSpeedRank != null) {
      r.finishSpeedGain = r.rang - r.finishSpeedRank
      r.closer = r.finishSpeedRank <= 3 && r.rang >= 4 && r.finishSpeedGain >= 3
    } else {
      r.finishSpeedGain = null
      r.closer = false
    }
  }
  // Train de la course + qualité du finish des « closers » au regard du train :
  // finir fort dans un train soutenu/régulier = vraie valeur (« fort ») ; dans un
  // petit train, la pointe de fin est flattée par le sit-and-sprint (« nuance »).
  // closerQuality = null si le train est inconnu (données insuffisantes).
  parsed.pace = computePace(parsed)
  const paceProfile = parsed.pace?.profile
  for (const r of parsed.runners) {
    r.closerQuality = r.closer && paceProfile ? (paceProfile === 'lent' ? 'nuance' : 'fort') : null
  }
  parsed.closers = parsed.runners.filter((r) => r.closer).map((r) => r.num)
  return parsed
}
