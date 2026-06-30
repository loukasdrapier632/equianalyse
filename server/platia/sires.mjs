// Notation des étalons (aptitude terrain/distance de la production) par Claude
// avec recherche web, mise en cache définitive dans data/sires.json : chaque
// étalon n'est évalué qu'une seule fois, quel que soit le nombre de courses.
import { docGet, docSet } from './cache.mjs'
import { runClaude, extractJson } from './claude.mjs'
import { normName } from './parsers.mjs'

const DOC = 'sires.json'

export async function batchSireRatings(noms) {
  const store = docGet(DOC, {})
  const cles = [...new Set(noms.filter(Boolean).map(normName))]
  const manquants = cles.filter((k) => !store[k])

  if (manquants.length) {
    const prompt = `Tu es un expert en élevage de pur-sang et en pedigrees de courses plates françaises et européennes.
Pour chaque étalon (père ou père de mère) de la liste ci-dessous, évalue sa PRODUCTION (ses produits en course, pas son propre palmarès) :
- aptitude des produits par état du terrain (0 = inadapté, 5 = excellent)
- distance de prédilection des produits
- précocité (0 = tardifs, 5 = très précoces, gagnants à 2 ans)
- confiance dans ton évaluation (0 = étalon obscur/inconnu, 5 = production très documentée)

Utilise la recherche web si un nom t'est inconnu (cherche "étalon <nom> production aptitude" ou le site France Sire / Jour de Galop). Si tu ne trouves rien de fiable, mets confiance 0 ou 1 et des notes neutres (2-3).

Étalons : ${manquants.join(' | ')}

Réponds UNIQUEMENT avec un tableau JSON, un objet par étalon, format strict :
[{"nom": "...", "terrain": {"bon": 0-5, "souple": 0-5, "lourd": 0-5, "psf": 0-5}, "distance": "ex: 1600-2000m", "precocite": 0-5, "confiance": 0-5, "resume": "une phrase sur la production"}]`

    const result = await runClaude(prompt, { webSearch: true })
    const arr = extractJson(result)
    for (const item of arr) {
      const k = normName(item.nom)
      if (k) store[k] = { ...item, evalueLe: new Date().toISOString().slice(0, 10) }
    }
    docSet(DOC, store)
  }

  const out = {}
  for (const k of cles) out[k] = store[k] || null
  return out
}

// Score « origines » d'un cheval pour un terrain cible, à partir des notes des
// géniteurs (père ×2, mère ×2, père de mère ×1), du CROISEMENT père × père de mère
// (« nicking », ×2) et, si un ancêtre est réellement dupliqué, de la CONSANGUINITÉ
// (« line-breeding », ×1) — déterministe une fois le cache rempli. `ratings` fusionne
// les notes étalons (batchSireRatings) et poulinières (batchDamRatings), indexées par
// nom normalisé. `nick` est la note du croisement (batchNickRatings) propre à ce
// cheval ; `inbreeding` est son évaluation de consanguinité (batchInbreeding) — l'un
// comme l'autre null si non évalué.
export function scoreOrigines({ pere, mere, pereMere }, ratings, bucketCible, nick = null, inbreeding = null) {
  const note = (nom) => (nom ? ratings[normName(nom)] : null)
  const rPere = note(pere)
  const rMere = note(mere)
  const rPM = note(pereMere)
  // La consanguinité ne compte QUE si un ancêtre est réellement dupliqué père × mère :
  // un pedigree ouvert ne doit ni booster ni pénaliser le score (composante absente).
  const inb = inbreeding?.consanguinites?.length ? inbreeding : null
  if (!rPere && !rMere && !rPM && !nick && !inb) return { score: null, detail: 'Origines non évaluées' }

  const parts = []
  let tot = 0
  let totW = 0
  for (const [r, w, label] of [
    [rPere, 2, `père ${pere}`],
    [rMere, 2, `mère ${mere}`],
    [rPM, 1, `père de mère ${pereMere}`],
    [nick, 2, `croisement ${pere} × ${pereMere}`],
  ]) {
    if (!r) continue
    const t = bucketCible && r.terrain?.[bucketCible] != null ? r.terrain[bucketCible] : moyTerrain(r.terrain)
    const fiab = (r.confiance ?? 2) / 5
    // Note terrain /5 → /100, pondérée par la confiance (origine obscure ≈ neutre 50).
    const s = Math.round((t / 5) * 100 * fiab + 50 * (1 - fiab))
    tot += s * w
    totW += w
    parts.push(`${label} : ${r.resume || 'n/c'} (terrain ${bucketCible || 'global'} ${t}/5, confiance ${r.confiance ?? '?'}/5)`)
  }
  // Consanguinité : composante à note PLATE (pas de terrain), poids faible. Un
  // line-breeding réputé porteur (note haute) tire vers le haut, une duplication
  // sur une non-influence tire vers le bas ; pondérée par la confiance comme le reste.
  if (inb) {
    const fiab = (inb.confiance ?? 2) / 5
    const s = Math.round(((inb.note ?? 2) / 5) * 100 * fiab + 50 * (1 - fiab))
    tot += s * 1
    totW += 1
    const motif = inb.consanguinites[0]
    const etiq = motif.motif ? `${motif.ancetre} ${motif.motif}` : motif.ancetre
    parts.push(`consanguinité ${etiq} : ${inb.resume || 'n/c'} (note ${inb.note ?? '?'}/5, confiance ${inb.confiance ?? '?'}/5)`)
  }
  return { score: Math.round(tot / totW), detail: parts.join(' — ') }
}

// Aptitude terrain ESTIMÉE par la lignée, pour un cheval qui débute sur le terrain
// du jour (son historique ne dit rien de son aptitude). Réutilise scoreOrigines
// pondéré sur le terrain cible, puis escompte vers le neutre (50) : une lignée est
// un indice plus FAIBLE qu'une aptitude prouvée en course. Renvoie { score, detail }
// (score null si aucun géniteur n'est noté). FONCTION PURE.
export function terrainParLignee(parents, ratings, bucketCible, escompte = 0.6) {
  const prox = scoreOrigines(parents, ratings, bucketCible)
  if (prox.score == null) return { score: null, detail: prox.detail }
  return { score: Math.round(50 + (prox.score - 50) * escompte), detail: prox.detail }
}

function moyTerrain(t) {
  const vals = ['bon', 'souple', 'lourd', 'psf'].map((k) => t?.[k]).filter((v) => v != null)
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 2.5
}
