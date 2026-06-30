// Notation des poulinières (mères) par Claude avec recherche web, mise en cache
// définitive dans data/dams.json : chaque mère n'est évaluée qu'une seule fois.
// Pendant du module sires.mjs, mais côté maternel : on note l'aptitude que la
// jument transmet (sa propre carrière + ce que produisent ses poulains).
import { docGet, docSet } from './cache.mjs'
import { runClaude, extractJson } from './claude.mjs'
import { normName } from './parsers.mjs'

const DOC = 'dams.json'

export async function batchDamRatings(noms) {
  const store = docGet(DOC, {})
  const cles = [...new Set(noms.filter(Boolean).map(normName))]
  const manquants = cles.filter((k) => !store[k])

  if (manquants.length) {
    const prompt = `Tu es un expert en élevage de pur-sang et en pedigrees de courses plates françaises et européennes.
Pour chaque POULINIÈRE (jument mère) de la liste ci-dessous, évalue l'aptitude qu'elle TRANSMET à ses produits, à partir de deux sources :
- sa propre carrière de courses (terrains et distances où ELLE s'exprimait le mieux) ;
- le palmarès de ses produits déjà connus en course (sa "famille maternelle").
Donne :
- aptitude transmise par état du terrain (0 = inadapté, 5 = excellent)
- distance de prédilection de sa lignée
- précocité de ses produits (0 = tardifs, 5 = très précoces, gagnants à 2 ans)
- blackType : qualité de la SOUCHE MATERNELLE, c.-à-d. la densité de chevaux de "black-type" (gagnants ou placés de courses Groupe / Listed) parmi ses propres produits, ses frères et sœurs et sa famille proche (0 = souche anonyme sans black-type, 5 = souche d'élite truffée de gagnants de Groupe 1)
- confiance dans ton évaluation (0 = jument obscure/inconnue, 5 = lignée maternelle très documentée)

Utilise la recherche web si un nom t'est inconnu (cherche "jument <nom> poulinière produits" ou le site France Sire / pedigreequery). Une poulinière produit peu : si tu ne trouves rien de fiable, mets confiance 0 ou 1 et des notes neutres (2-3), blackType 0 — n'invente JAMAIS un black-type.

Poulinières : ${manquants.join(' | ')}

Réponds UNIQUEMENT avec un tableau JSON, un objet par jument, format strict :
[{"nom": "...", "terrain": {"bon": 0-5, "souple": 0-5, "lourd": 0-5, "psf": 0-5}, "distance": "ex: 1600-2000m", "precocite": 0-5, "blackType": 0-5, "confiance": 0-5, "resume": "une phrase sur la lignée maternelle"}]`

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

// Indice « black-type » de la souche maternelle pour affichage : { note, label }
// où note = blackType 0-5 (qualité de la famille maternelle, gagnants de Groupe /
// Listed), ou null si la mère n'est pas notée ou si la note manque (vieilles
// entrées de cache d'avant ce champ — dégradation gracieuse). On ne pose un label
// honorifique qu'au-delà de 4/5, et seulement si la confiance est suffisante (≥2)
// pour ne pas pavoiser sur une souche obscure. FONCTION PURE.
export function lineageBadge(damRating) {
  const note = damRating?.blackType
  if (typeof note !== 'number') return null
  const fiable = (damRating.confiance ?? 0) >= 2
  const label = note >= 4 && fiable ? 'Souche black-type' : null
  return { note, label }
}
