// Notation des CROISEMENTS père × père de mère (« nicking ») par Claude avec
// recherche web, mise en cache définitive dans data/nicks.json : chaque couple
// (étalon, père de mère) n'est évalué qu'une seule fois.
//
// Le nicking est un signal d'ordre supérieur aux géniteurs pris isolément : une
// même lignée d'étalon « clique » plus ou moins bien selon la lignée du père de
// mère (ex. Galileo sur juments par Danehill). On note la QUALITÉ du croisement
// (produit-il des gagnants / du black-type) et sa tendance terrain/distance.
// Pendant des modules sires.mjs / dams.mjs, mais sur le couple plutôt que sur un
// seul géniteur. Consommé par scoreOrigines (sires.mjs).
import { docGet, docSet } from './cache.mjs'
import { runClaude, extractJson } from './claude.mjs'
import { normName } from './parsers.mjs'

const DOC = 'nicks.json'

// Clé de cache d'un croisement : "<père normalisé>|<père de mère normalisé>".
// Renvoie null si l'un des deux géniteurs manque (un croisement exige les deux).
export function nickKey(sire, damsire) {
  const s = normName(sire)
  const d = normName(damsire)
  return s && d ? `${s}|${d}` : null
}

export async function batchNickRatings(pairs) {
  const store = docGet(DOC, {})
  // Dédup des couples valides (les deux géniteurs présents) par clé normalisée.
  const wanted = new Map() // clé -> { sire, damsire }
  for (const { sire, damsire } of pairs || []) {
    const k = nickKey(sire, damsire)
    if (k && !wanted.has(k)) wanted.set(k, { sire, damsire })
  }
  const manquants = [...wanted.entries()].filter(([k]) => !store[k])

  if (manquants.length) {
    const liste = manquants
      .map(([, { sire, damsire }]) => `${sire} × ${damsire}`)
      .join(' | ')
    const prompt = `Tu es un expert en élevage de pur-sang et en croisements de pedigrees (« nicking ») de courses plates françaises et européennes.
Pour chaque CROISEMENT « <étalon père> × <père de mère> » de la liste ci-dessous, évalue la qualité du croisement de ces deux LIGNÉES (pas le palmarès individuel de chaque géniteur) :
- qualité globale du croisement (0 = croisement quelconque/sans réussite connue, 5 = nick réputé, produit régulièrement des gagnants / des chevaux de black-type)
- tendance des produits de ce croisement par état du terrain (0 = inadapté, 5 = excellent)
- distance de prédilection des produits de ce croisement
- confiance dans ton évaluation (0 = croisement obscur ou trop peu de produits, 5 = croisement très documenté façon TrueNicks)

Utilise la recherche web si un croisement t'est inconnu (cherche par ex. "<étalon> <père de mère> nick", "<étalon> over <damsire> mares", France Sire / Jour de Galop / TrueNicks). Un croisement précis produit peu de chevaux : si tu ne trouves rien de fiable, mets confiance 0 ou 1 et des notes neutres (2-3) — n'invente JAMAIS un croisement réputé.

Croisements (père × père de mère) : ${liste}

Réponds UNIQUEMENT avec un tableau JSON, un objet par croisement, format strict :
[{"pere": "...", "pereMere": "...", "note": 0-5, "terrain": {"bon": 0-5, "souple": 0-5, "lourd": 0-5, "psf": 0-5}, "distance": "ex: 1600-2000m", "confiance": 0-5, "resume": "une phrase sur ce croisement"}]`

    const result = await runClaude(prompt, { webSearch: true })
    const arr = extractJson(result)
    for (const item of arr) {
      const k = nickKey(item.pere, item.pereMere)
      if (k) store[k] = { ...item, evalueLe: new Date().toISOString().slice(0, 10) }
    }
    docSet(DOC, store)
  }

  const out = {}
  for (const k of wanted.keys()) out[k] = store[k] || null
  return out
}

// Lecture SEULE du cache des croisements (AUCUN appel Claude) : sert à repérer en
// amont, dans les engagements France Galop, les chevaux dont le nick père × père de
// mère a déjà été évalué (lors d'analyses d'inédits passées). Renvoie un tableau
// aligné sur `pairs` : { sire, damsire, nick } où nick est la note du croisement
// ou null si ce couple n'a encore jamais été évalué. Sûr en prod (pas de réseau).
export function lookupNickRatings(pairs) {
  const store = docGet(DOC, {})
  return (pairs || []).map(({ sire, damsire }) => {
    const k = nickKey(sire, damsire)
    return { sire, damsire, nick: (k && store[k]) || null }
  })
}
