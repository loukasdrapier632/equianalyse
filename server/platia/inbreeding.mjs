// Détection de la CONSANGUINITÉ (« inbreeding » / line-breeding) d'un cheval par
// Claude avec recherche web, mise en cache définitive dans data/inbreeding.json :
// chaque cheval n'est évalué qu'une seule fois. Signal génétique « classique »
// complémentaire du nicking père × père de mère : on cherche un ANCÊTRE COMMUN
// dupliqué côté père ET côté mère sur 4-5 générations (ex. Sadler's Wells 4×3),
// que le pedigree PMU (père / mère / père de mère seulement) ne permet pas de
// voir — d'où le recours à Claude + recherche web (comme sires/dams/nicks).
import { docGet, docSet } from './cache.mjs'
import { runClaude, extractJson } from './claude.mjs'
import { normName } from './parsers.mjs'

const DOC = 'inbreeding.json'

// Clé de cache d'un cheval : son nom normalisé (les noms de pur-sang sont uniques
// dans la base PMU). null si le nom manque.
export function inbreedingKey(nom) {
  return normName(nom) || null
}

// Libellé court du schéma de consanguinité le plus marquant, pour un badge :
// « Sadler's Wells 4×3 » (ancêtre + motif générationnel). null si aucun schéma
// notable n'a été relevé. FONCTION PURE.
export function inbreedingBadge(rating) {
  const c = rating?.consanguinites?.[0]
  if (!c?.ancetre) return null
  return c.motif ? `${c.ancetre} ${c.motif}` : c.ancetre
}

export async function batchInbreeding(horses) {
  const store = docGet(DOC, {})
  // Dédup des chevaux valides (nom présent) par clé normalisée, en gardant les
  // géniteurs connus pour aider Claude à retrouver le bon pedigree.
  const wanted = new Map() // clé -> { nom, pere, mere, pereMere }
  for (const h of horses || []) {
    const k = inbreedingKey(h?.nom)
    if (k && !wanted.has(k)) wanted.set(k, { nom: h.nom, pere: h.pere || null, mere: h.mere || null, pereMere: h.pereMere || null })
  }
  const manquants = [...wanted.entries()].filter(([k]) => !store[k])

  if (manquants.length) {
    const liste = manquants
      .map(([, h]) => {
        const orig = [h.pere && `père ${h.pere}`, h.mere && `mère ${h.mere}`, h.pereMere && `père de mère ${h.pereMere}`]
          .filter(Boolean).join(', ')
        return orig ? `${h.nom} (${orig})` : h.nom
      })
      .join(' | ')
    const prompt = `Tu es un expert en élevage de pur-sang et en analyse de pedigrees (consanguinité / line-breeding) de courses plates françaises et européennes.
Pour chaque CHEVAL de la liste ci-dessous, analyse son pedigree sur 4 à 5 générations et repère la CONSANGUINITÉ : un même ancêtre présent à la fois côté père ET côté mère (ex. "Sadler's Wells 4×3" = Sadler's Wells en 4e génération côté père et 3e côté mère). Donne :
- la liste des ancêtres dupliqués notables (au plus 3, du plus rapproché au plus lointain) avec leur motif générationnel (ex. "4×3", "5×4")
- intensite : à quel point ce cheval est consanguin sur un ancêtre marquant (0 = pedigree ouvert/aucune duplication notable, 5 = line-breeding serré sur un grand ancêtre)
- note : intérêt RÉPUTÉ de ce schéma de consanguinité (0 = consanguinité quelconque ou défavorable, 5 = line-breeding réputé porteur sur une grande influence, façon analyses de pedigree)
- confiance : 0 = pedigree introuvable/obscur, 5 = pedigree très documenté (pedigreequery, France Sire)

Utilise la recherche web (pedigreequery.com, France Sire) si tu ne connais pas le pedigree. Si tu ne trouves rien de fiable, mets confiance 0 ou 1, intensite 0, une liste vide et une note neutre (2) — n'invente JAMAIS une duplication d'ancêtre.

Chevaux : ${liste}

Réponds UNIQUEMENT avec un tableau JSON, un objet par cheval, format strict :
[{"nom": "...", "consanguinites": [{"ancetre": "...", "motif": "4x3"}], "intensite": 0-5, "note": 0-5, "confiance": 0-5, "resume": "une phrase sur la consanguinité de ce cheval"}]`

    const result = await runClaude(prompt, { webSearch: true })
    const arr = extractJson(result)
    for (const item of arr) {
      const k = inbreedingKey(item.nom)
      if (k) store[k] = { ...item, evalueLe: new Date().toISOString().slice(0, 10) }
    }
    docSet(DOC, store)
  }

  const out = {}
  for (const k of wanted.keys()) out[k] = store[k] || null
  return out
}

// Lecture SEULE du cache (AUCUN appel Claude) : renvoie un tableau aligné sur
// `noms`, { nom, inbreeding } où inbreeding est l'évaluation mise en cache ou null.
// Sûr en prod (pas de réseau), comme lookupNickRatings.
export function lookupInbreeding(noms) {
  const store = docGet(DOC, {})
  return (noms || []).map((nom) => {
    const k = inbreedingKey(nom)
    return { nom, inbreeding: (k && store[k]) || null }
  })
}
