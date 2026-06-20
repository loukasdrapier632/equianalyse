// Appariement « presse ↔ partants du jour » : croise les titres d'articles
// scrapés (Média) avec les noms de chevaux et de jockeys réellement engagés
// aujourd'hui. Tout est local et déterministe — on ne fabrique aucune donnée :
// un article n'apparaît que si un nom du jour figure VRAIMENT dans son titre.

// Normalise un texte pour l'appariement : minuscules, accents retirés, tout ce
// qui n'est pas alphanumérique réduit à une espace, espaces compactés. On encadre
// d'espaces pour pouvoir tester l'appartenance par mot entier (` clé `).
export function normText(s) {
  return (
    ' ' +
    String(s || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim() +
    ' '
  )
}

// Clé d'appariement d'un nom (sans les espaces de garde, juste tokens compactés).
const keyOf = (s) => normText(s).trim()

// Nom de famille d'un jockey/driver pour l'appariement : on retire initiales
// (« A. »), particules courtes et titres (Mlle/Mme/M), puis on garde le plus long
// token restant — c'est lui que la presse cite (« monté par Lemaire »).
const TITRES = new Set(['mlle', 'mme', 'm', 'mr'])
const PARTICULES = new Set(['de', 'du', 'la', 'le', 'van', 'von', 'da', 'di'])
export function surnameKey(jockey) {
  const toks = keyOf(jockey)
    .split(' ')
    .filter((t) => t.length > 1 && !TITRES.has(t) && !PARTICULES.has(t))
  if (!toks.length) return ''
  // Le patronyme est en général le token le plus long (les prénoms sont souvent
  // abrégés en initiale, déjà filtrés ci-dessus).
  return toks.reduce((a, b) => (b.length >= a.length ? b : a), '')
}

// Roster vide : deux index nom-normalisé → { nom affiché, courses référencées }.
export function emptyRoster() {
  return { horses: new Map(), jockeys: new Map() }
}

// Ajoute les partants d'une course (déjà normalisés via normParticipant) au roster.
// courseRef = { R, C, hippodrome, heure, discipline } pour l'info-bulle / la nav.
export function addParticipants(roster, parts, courseRef) {
  for (const p of parts || []) {
    if (p.nonPartant) continue
    if (p.nom) {
      const k = keyOf(p.nom)
      // Clés trop courtes = trop de faux positifs dans des titres (« Star », « As »…).
      if (k.replace(/ /g, '').length >= 5) {
        const e = roster.horses.get(k) || { nom: p.nom, courses: [] }
        e.courses.push(courseRef)
        roster.horses.set(k, e)
      }
    }
    if (p.jockey && p.jockey !== '—') {
      const k = surnameKey(p.jockey)
      if (k.length >= 4) {
        const e = roster.jockeys.get(k) || { nom: p.jockey, courses: [] }
        e.courses.push(courseRef)
        roster.jockeys.set(k, e)
      }
    }
  }
  return roster
}

// Teste l'appartenance d'une clé (mots) dans un texte déjà normalisé+encadré.
const hasWord = (normTitle, key) => normTitle.includes(' ' + key + ' ')

// Croise une liste d'articles avec le roster. Renvoie uniquement les articles dont
// le titre cite au moins un cheval ou un jockey du jour, enrichis de
// { matchedHorses:[{nom,courses}], matchedJockeys:[{nom,courses}] }.
export function matchArticles(articles, roster) {
  const out = []
  for (const a of articles || []) {
    const norm = normText(`${a.titre || ''} ${a.titreOrig || ''}`)
    const matchedHorses = []
    for (const [k, e] of roster.horses) {
      if (hasWord(norm, k)) matchedHorses.push(e)
    }
    const matchedJockeys = []
    for (const [k, e] of roster.jockeys) {
      if (hasWord(norm, k)) matchedJockeys.push(e)
    }
    if (matchedHorses.length || matchedJockeys.length) {
      out.push({ ...a, matchedHorses, matchedJockeys })
    }
  }
  return out
}
