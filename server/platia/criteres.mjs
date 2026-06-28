// Critères de scoring déterministes. Chaque fonction renvoie
// { score: 0-100 | null, detail: string, ...données pour l'UI }.
// score=null = critère non évaluable (donnée absente) : il est exclu de la
// moyenne pondérée, jamais compté comme 0.
import { normName } from './parsers.mjs'

const DAY = 24 * 3600e3

function daysAgo(dateStr) {
  const t = Date.parse(dateStr)
  return Number.isFinite(t) ? (Date.now() - t) / DAY : null
}

const ran = (p) => p.etat === 'PARTANT' && typeof p.rang === 'number' && p.rang > 0

// Points d'une place : 1er=100, 2e=78, 3e=62, puis dégressif selon la taille du champ.
function placePoints(rang, partants) {
  if (rang === 1) return 100
  if (rang === 2) return 78
  if (rang === 3) return 62
  if (!partants || partants < 2) return rang <= 5 ? 40 : 15
  const rel = (rang - 1) / (partants - 1)
  return Math.max(5, Math.round(55 * (1 - rel)))
}

// --- Forme d'une personne (jockey / entraîneur) sur fenêtre glissante -----------
export function formePersonne(fiche, jours, label) {
  if (!fiche) {
    return { score: null, detail: `${label} : fiche Geny introuvable` }
  }
  if (!fiche.performances?.length) {
    return { score: null, detail: `${label} : aucune participation récente publiée par Geny` }
  }
  const fen = fiche.performances.filter((p) => ran(p) && daysAgo(p.date) != null && daysAgo(p.date) <= jours)
  if (fen.length < 3) {
    // Trop peu de sorties récentes : repli sur les stats 12 mois Geny si présentes.
    const s = fiche.statistiques?.all
    if (s?.courses) {
      const pctV = s.reussiteGagne ?? Math.round(((s.victoires || 0) / s.courses) * 100)
      const pctP = s.reussitePlace3 ?? Math.round(((s.places3 || 0) / s.courses) * 100)
      return {
        score: clamp(pctV * 2.5 + pctP),
        detail: `${label} : ${fen.length} sortie(s) sur ${jours} j — repli 12 mois : ${pctV}% de victoires, ${pctP}% placé`,
        pctV, pctP, courses: s.courses, fenetre: '12 mois',
      }
    }
    return { score: null, detail: `${label} : seulement ${fen.length} sortie(s) sur ${jours} j, stats indisponibles` }
  }
  const v = fen.filter((p) => p.rang === 1).length
  const p3 = fen.filter((p) => p.rang <= 3).length
  const pctV = Math.round((v / fen.length) * 100)
  const pctP = Math.round((p3 / fen.length) * 100)
  let score = clamp(pctV * 2.5 + pctP)
  if (fen.length < 8) score = Math.round(score * 0.85) // petit volume : prudence
  return {
    score,
    detail: `${label} : ${v} victoire(s) et ${p3} top-3 sur ${fen.length} courses (${jours} j) — ${pctV}% V, ${pctP}% placé`,
    pctV, pctP, courses: fen.length, fenetre: `${jours} j`,
  }
}

// --- Dernières performances du cheval (3 à 5 dernières, pondérées récence) ------
export function dernieresPerfs(perfsGeny, n = 5) {
  const past = (perfsGeny || []).filter(ran).slice(0, n)
  if (!past.length) return { score: null, detail: 'Aucune course courue (inédit ?)' }
  let totW = 0
  let tot = 0
  const lignes = past.map((p, i) => {
    const w = [1.0, 0.85, 0.7, 0.55, 0.45][i] ?? 0.4
    totW += w
    tot += w * placePoints(p.rang, p.partants)
    return `${p.rang}e/${p.partants ?? '?'} ${p.hippodrome || ''} ${fmtDate(p.date)}${p.terrain ? ' (' + low(p.terrain) + ')' : ''}`
  })
  return {
    score: Math.round(tot / totW),
    detail: lignes.join(' · '),
    courses: past.length,
  }
}

// --- Aptitude au terrain ---------------------------------------------------------
// Buckets de terrain : Geny publie typeEtatTerrain par course passée.
export function terrainBucket(terrain, surface) {
  const s = String(surface || '').toUpperCase()
  if (s && s !== 'GAZON' && s !== 'HERBE') return 'psf'
  const t = String(terrain || '').toUpperCase()
  if (!t) return null
  if (t.includes('LOURD')) return 'lourd'
  if (t.includes('SOUPLE') || t.includes('COLLANT')) return 'souple'
  if (t.includes('BON') || t.includes('LEGER') || t.includes('SEC') || t.includes('DUR')) return 'bon'
  if (t.includes('STANDARD') || t.includes('PSF') || t.includes('FIBRE')) return 'psf'
  return null
}

export function aptitudeTerrain(perfsGeny, bucketCible) {
  const past = (perfsGeny || []).filter(ran)
  const parBucket = { bon: [], souple: [], lourd: [], psf: [] }
  for (const p of past) {
    const b = terrainBucket(p.terrain, p.surface)
    if (b) parBucket[b].push(p)
  }
  const resume = {}
  for (const [b, arr] of Object.entries(parBucket)) {
    if (!arr.length) continue
    const pts = Math.round(arr.reduce((s, p) => s + placePoints(p.rang, p.partants), 0) / arr.length)
    resume[b] = { courses: arr.length, score: pts, top3: arr.filter((p) => p.rang <= 3).length }
  }
  if (!bucketCible) {
    return { score: null, detail: 'Terrain du jour non publié — voir répartition par terrain', resume }
  }
  const cible = resume[bucketCible]
  if (!cible || cible.courses < 2) {
    return {
      score: null,
      detail: `Jamais (ou une seule fois) couru sur terrain ${bucketCible} — aptitude inconnue`,
      resume,
    }
  }
  return {
    score: cible.score,
    detail: `Sur ${bucketCible} : ${cible.top3} top-3 en ${cible.courses} courses`,
    resume,
  }
}

// --- Réussite sur l'hippodrome du jour --------------------------------------------
export function reussiteHippodrome(perfsGeny, hippodromeLibelle) {
  const cible = normName(hippodromeLibelle)
  const past = (perfsGeny || []).filter(ran).filter((p) => {
    const h = normName(p.hippodrome)
    return h && (h === cible || h.includes(cible) || cible.includes(h))
  })
  if (!past.length) return { score: null, detail: `Jamais couru à ${hippodromeLibelle}`, courses: 0 }
  const pts = Math.round(past.reduce((s, p) => s + placePoints(p.rang, p.partants), 0) / past.length)
  const top3 = past.filter((p) => p.rang <= 3).length
  return {
    score: pts,
    detail: `${top3} top-3 en ${past.length} sortie(s) sur ce tracé`,
    courses: past.length, top3,
  }
}

// --- Valeur handicap ---------------------------------------------------------------
// handicapValeur (PMU) + compétitivité dans les handicaps déjà courus
// (Geny typeCourse=HANDICAP) + tendance du poids attribué.
export function valeurHandicap(handicapValeur, perfsGeny) {
  const hands = (perfsGeny || []).filter(ran).filter((p) => String(p.typeCourse || '').includes('HANDICAP'))
  if (!hands.length) {
    return {
      score: null,
      detail: handicapValeur != null
        ? `Valeur ${handicapValeur} — premier handicap, aucune référence`
        : 'Premier handicap, valeur non publiée',
      valeur: handicapValeur ?? null,
      premierHandicap: true,
    }
  }
  const rec = hands.slice(0, 4)
  const pts = Math.round(rec.reduce((s, p) => s + placePoints(p.rang, p.partants), 0) / rec.length)
  const poidsList = rec.map((p) => p.poids).filter((x) => x != null)
  const evol = poidsList.length >= 2 ? poidsList[0] - poidsList[poidsList.length - 1] : null
  const evolTxt = evol == null ? '' : evol > 0
    ? ` — poids en hausse de ${evol.toFixed(1)} kg sur ses derniers handicaps (le handicapeur l'a repris)`
    : evol < 0
      ? ` — poids en baisse de ${Math.abs(evol).toFixed(1)} kg (il descend dans l'échelle)`
      : ' — poids stable'
  return {
    score: pts,
    detail: `Valeur ${handicapValeur ?? '?'} — ${rec.filter((p) => p.rang <= 3).length} top-3 sur ses ${rec.length} derniers handicaps${evolTxt}`,
    valeur: handicapValeur ?? null,
    premierHandicap: false,
    evolutionPoids: evol,
  }
}

// --- Lignes de référence : confrontations directes avec les partants du jour -------
// Source : performances-detaillees PMU (champ complet de chaque course passée).
export function lignesReference(coursesCourues, nomCheval, nomsDuJour) {
  const moi = normName(nomCheval)
  const jour = new Map(nomsDuJour.map((n) => [normName(n), n]))
  const confrontations = []
  for (const course of coursesCourues || []) {
    const parts = course.participants || []
    const me = parts.find((p) => p.itsHim || normName(p.nomCheval) === moi)
    if (!me || !me.place?.place) continue
    for (const adv of parts) {
      if (adv === me) continue
      const nomAdv = jour.get(normName(adv.nomCheval))
      if (!nomAdv || !adv.place?.place) continue
      confrontations.push({
        adversaire: nomAdv,
        date: course.date ? new Date(course.date).toISOString().slice(0, 10) : null,
        course: course.nomPrix || null,
        hippodrome: course.hippodrome?.libelleCourt || course.hippodrome?.libelleLong || null,
        maPlace: me.place.place,
        saPlace: adv.place.place,
        battu: me.place.place < adv.place.place,
      })
    }
  }
  if (!confrontations.length) {
    return { score: null, detail: 'Aucune confrontation directe avec les partants du jour', confrontations: [] }
  }
  const wins = confrontations.filter((c) => c.battu).length
  const score = clamp(Math.round(50 + ((wins - (confrontations.length - wins)) / confrontations.length) * 40))
  return {
    score,
    detail: `${wins}/${confrontations.length} confrontation(s) gagnée(s) contre des partants du jour`,
    confrontations,
  }
}

// --- Musique PMU (repli quand Geny est muet) ---------------------------------------
export function musiqueScore(musique) {
  const tokens = String(musique || '').match(/(\d{1,2}|[ADTR])[a-z]/g) || []
  if (!tokens.length) return { score: null, detail: 'Musique vide' }
  const pts = tokens.slice(0, 6).map((t) => {
    const v = t.slice(0, -1)
    if (v === '1') return 100
    if (v === '2') return 78
    if (v === '3') return 62
    if (v === '4') return 48
    if (v === '5') return 40
    if (/^[ADTR]$/.test(v)) return 5
    if (v === '0') return 10
    return Math.max(8, 40 - Number(v) * 3)
  })
  return {
    score: Math.round(pts.reduce((a, b) => a + b, 0) / pts.length),
    detail: `Musique : ${String(musique || '').slice(0, 24)}`,
  }
}

// --- Descente / montée de catégorie -------------------------------------------------
// Compare l'allocation (dotation) de la course du jour à celle des courses
// récentes du cheval. Source UNIQUE : Geny (allocations) côté course du jour ET
// côté historique → comparaison cohérente, jamais de mélange d'unités. Un cheval
// qui descend nettement de catégorie retrouve des rivaux plus faibles (favorable).
export function descenteCategorie(perfsGeny, allocationActuelle) {
  if (!allocationActuelle) {
    return { score: null, detail: 'Dotation de la course du jour inconnue (Geny)' }
  }
  const past = (perfsGeny || []).filter(ran).map((p) => p.allocation).filter((x) => x > 0).slice(0, 5)
  if (past.length < 2) {
    return { score: null, detail: 'Pas assez de références de dotation pour situer la catégorie' }
  }
  const ref = median(past)
  const ratio = allocationActuelle / ref
  // ratio < 1 : course moins dotée que d'habitude = descente (favorable).
  if (ratio <= 0.6) return mk(82, `Grosse descente de catégorie (dotation ${pctTxt(ratio)} de l'habituel)`, ratio)
  if (ratio <= 0.85) return mk(66, `Légère descente de catégorie (${pctTxt(ratio)} de l'habituel)`, ratio)
  if (ratio < 1.2) return mk(50, `Même niveau de catégorie qu'à l'accoutumée`, ratio)
  if (ratio < 1.8) return mk(38, `Montée de catégorie (dotation ${pctTxt(ratio)} de l'habituel)`, ratio)
  return mk(28, `Grosse montée de catégorie (${pctTxt(ratio)} de l'habituel)`, ratio)
}
const mk = (score, detail, ratio) => ({ score, detail, ratio: Math.round(ratio * 100) / 100 })
const pctTxt = (r) => `${Math.round(r * 100)} %`
const median = (arr) => {
  const s = [...arr].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

// --- Dynamique de forme : le cheval progresse-t-il ou décline-t-il ? ----------------
// Pente des dernières performances (du plus ancien au plus récent) : on compare la
// moyenne de points des 2 sorties les plus récentes à celle des précédentes.
// Reconstruit honnêtement à partir des classements (pas de données de passage en
// course chez Geny → aucun profil meneur/attentiste inventé).
export function dynamiqueForme(perfsGeny) {
  const past = (perfsGeny || []).filter(ran).slice(0, 5)
  if (past.length < 3) return { score: null, detail: 'Trop peu de sorties pour juger la dynamique' }
  const pts = past.map((p) => placePoints(p.rang, p.partants)) // [récent … ancien]
  const recents = pts.slice(0, 2)
  const avant = pts.slice(2)
  const moyR = recents.reduce((a, b) => a + b, 0) / recents.length
  const moyA = avant.reduce((a, b) => a + b, 0) / avant.length
  const delta = moyR - moyA
  const score = clamp(50 + delta * 0.8)
  const tendance = delta >= 12 ? 'en nette progression' : delta >= 4 ? 'en progrès' : delta <= -12 ? 'en net recul' : delta <= -4 ? 'en repli' : 'stable'
  return { score, detail: `Forme ${tendance} sur ses ${past.length} dernières sorties`, delta: Math.round(delta) }
}

// --- Flag premier handicap -----------------------------------------------------------
export function premierHandicap(perfsGeny, genyDispo = true) {
  // Pas de fiche Geny pour ce cheval : impossible de distinguer un vrai inédit
  // d'une simple absence de données → on ne pose pas de flag.
  if (!genyDispo) return { flag: false, detail: null }
  const past = (perfsGeny || []).filter(ran)
  if (!past.length) return { flag: true, detail: 'Inédit — premier handicap' }
  const dejaCouru = past.some((p) => String(p.typeCourse || '').includes('HANDICAP'))
  return dejaCouru
    ? { flag: false, detail: null }
    : { flag: true, detail: `1er handicap (sort de ${low(past[0].typeCourse || past[0].classe || 'conditions')})` }
}

// --- Agrégation ------------------------------------------------------------------------
// Moyenne pondérée sur les critères présents, puis rappel vers 50 proportionnel
// à la couverture : un cheval noté sur 2 critères sur 7 ne doit pas écraser un
// cheval bien documenté.
export function scoreGlobal(criteres, poids) {
  let tot = 0
  let totW = 0
  let totalPoids = 0
  for (const [id, w] of Object.entries(poids)) {
    totalPoids += w
    const c = criteres[id]
    if (c && typeof c.score === 'number') {
      tot += c.score * w
      totW += w
    }
  }
  if (totW === 0) return { score: null, couverture: 0 }
  const brut = tot / totW
  const couverture = totW / totalPoids
  return {
    score: Math.round(50 + (brut - 50) * couverture),
    couverture: Math.round(couverture * 100),
  }
}

const clamp = (x) => Math.max(0, Math.min(100, Math.round(x)))
const low = (s) => String(s || '').toLowerCase().replaceAll('_', ' ')
const fmtDate = (d) => {
  if (!d) return ''
  const [y, m, day] = String(d).slice(0, 10).split('-')
  return day && m ? `${day}/${m}` : String(d)
}
