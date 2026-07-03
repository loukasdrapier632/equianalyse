// « Débuts à fort potentiel » : radar des INÉDITS du jour classés par potentiel
// GÉNÉTIQUE. On combine les signaux d'élevage déjà produits par l'analyse et le
// cache permanent — la lignée (note origines), le nicking (croisement père × père
// de mère), la souche maternelle (black-type de la mère) et l'« étalon du moment »
// (père le plus performant sur les analyses archivées) — en une note composite.
// C'est là où le marché est le plus aveugle (aucune ligne de courses) et où les
// signaux d'élevage pèsent le plus. 100 % données réelles / déjà en cache, aucun
// appel réseau (lit le disque comme bilan.mjs / etalons.mjs). FONCTION PURE.
import { readAllAnalyses } from './bilan.mjs'
import { getResult } from './results.mjs'
import { computeEtalons } from './etalons.mjs'
import { docGet } from './cache.mjs'
import { nickKey } from './nicks.mjs'
import { normName } from './parsers.mjs'

const clamp100 = (x) => Math.max(0, Math.min(100, x))

// Pondération des axes du potentiel génétique. Renormalisée sur les seuls axes
// DISPONIBLES pour un partant donné (un inédit sans nick noté n'est pas pénalisé,
// sa note se répartit sur ses autres signaux). La lignée (origines) prime.
const WEIGHTS = { lignee: 0.4, nick: 0.25, souche: 0.2, etalon: 0.15 }

// Cœur PUR : `analyses` = objets analyse complets ; `resultOf(a)` -> résultat
// archivé (ou null) pour valider a posteriori ; `stores` = caches d'élevage
// (nicks.json, dams.json) + classement étalons. Ne garde que les partants d'algo
// « inedits » ayant AU MOINS UN signal génétique (sinon rien à mettre sur le radar).
export function computeDebuts(analyses, resultOf, { nicks = {}, dams = {}, etalons = { sires: [] } } = {}) {
  // Père normalisé -> « étalon du moment » (réussite top-3 sur les analyses jugées).
  const etalonBy = new Map()
  for (const s of etalons.sires || []) {
    etalonBy.set(normName(s.nom), {
      score: clamp100(Math.round((s.top3Rate ?? 0) * 100)),
      roi: s.roi ?? null, top3Rate: s.top3Rate ?? null, winRate: s.winRate ?? null, partants: s.partants ?? 0,
    })
  }

  const debuts = []
  for (const a of analyses) {
    if (a.algo !== 'inedits') continue
    const res = resultOf(a)
    const arrivee = res?.arrivee || []
    for (const p of a.partants || []) {
      const axes = {}

      // Lignée (origines) : note 0-100 déjà calculée par l'analyse (scoreOrigines).
      const lig = p.criteres?.origines?.score
      axes.lignee = Number.isFinite(lig)
        ? { score: clamp100(lig), detail: p.criteres?.origines?.detail || null }
        : null

      // Nicking : note du croisement père × père de mère (0-5) mise en cache.
      const nk = nickKey(p.pere, p.pereMere)
      const nrec = nk ? nicks[nk] : null
      axes.nick = nrec && typeof nrec.note === 'number'
        ? { score: clamp100(nrec.note * 20), note: nrec.note, distance: nrec.distance || null, resume: nrec.resume || null }
        : null

      // Souche maternelle : black-type de la mère (0-5) mis en cache.
      const drec = dams[normName(p.mere)] || null
      const bt = drec && typeof drec.blackType === 'number' ? drec.blackType : null
      axes.souche = bt != null
        ? { score: clamp100(bt * 20), blackType: bt, precocite: drec.precocite ?? null, resume: drec.resume || null }
        : null

      // Étalon du moment : le père tient-il la forme sur les analyses jugées ?
      const et = etalonBy.get(normName(p.pere)) || null
      axes.etalon = et
        ? { score: et.score, roi: et.roi, top3Rate: et.top3Rate, winRate: et.winRate, partants: et.partants }
        : null

      // Composite pondéré sur les seuls axes disponibles.
      let sw = 0
      let sv = 0
      for (const k of Object.keys(WEIGHTS)) {
        if (axes[k]) { sw += WEIGHTS[k]; sv += WEIGHTS[k] * axes[k].score }
      }
      if (sw === 0) continue // aucun signal génétique : rien à hiérarchiser
      const potentiel = Math.round(sv / sw)

      const idx = arrivee.indexOf(p.numPmu)
      debuts.push({
        date: a.date, reunion: a.reunion, course: a.course,
        hippodrome: a.hippodrome || null, libelle: a.libelle || null,
        distance: a.distance ?? null, heureDepart: a.heureDepart || null, terrain: a.terrain || null,
        numPmu: p.numPmu, nom: p.nom,
        pere: p.pere || null, mere: p.mere || null, pereMere: p.pereMere || null,
        jockey: p.jockey || null, entraineur: p.entraineur || null,
        score: p.score ?? null,
        potentiel, axes, signaux: Object.values(axes).filter(Boolean).length,
        rang: idx >= 0 ? idx + 1 : null, juge: idx >= 0,
      })
    }
  }
  // Plus fort potentiel d'abord ; à égalité, le meilleur score global de l'analyse.
  debuts.sort((x, y) => y.potentiel - x.potentiel || (y.score ?? 0) - (x.score ?? 0))
  const juges = debuts.filter((d) => d.juge)
  return {
    debuts,
    n: debuts.length,
    courses: new Set(debuts.map((d) => `${d.reunion}c${d.course}`)).size,
    juges: juges.length,
  }
}

// Radar des débuts pour une date (ISO) à partir du disque. L'« étalon du moment »
// s'apprécie sur TOUT l'historique archivé (momentum global), pas seulement le jour.
// Aucun réseau. Renvoie { date, debuts, n, courses, juges }.
export function buildDebuts(date) {
  const all = readAllAnalyses()
  const analyses = date ? all.filter((a) => a.date === date) : all
  const resultOf = (a) => getResult(a.date, a.reunion, a.course)
  const etalons = computeEtalons(all, resultOf, { minRunners: 4 })
  return {
    date: date || null,
    ...computeDebuts(analyses, resultOf, {
      nicks: docGet('nicks.json', {}),
      dams: docGet('dams.json', {}),
      etalons,
    }),
    genereLe: new Date().toISOString(),
  }
}
