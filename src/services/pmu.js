// Couche service PMU Turfinfo — via notre serveur (/api/pmu), JAMAIS de mock.
// En cas d'échec réseau : on renvoie null/[] et l'UI affiche un message clair.
import { cacheGet, cacheSet, TTL } from './cache.js'

export const apiState = { online: true, lastError: null }

async function fetchJson(path, { allow404 = false } = {}) {
  try {
    const res = await fetch(`/api/pmu/${path}`, { headers: { Accept: 'application/json' } })
    if (res.status === 404) {
      if (allow404) return null
      throw new Error('404')
    }
    if (!res.ok) throw new Error('HTTP ' + res.status)
    apiState.online = true
    return await res.json()
  } catch (e) {
    if (String(e.message) !== '404') {
      apiState.online = false
      apiState.lastError = String(e.message || e)
    }
    throw e
  }
}

async function cached(key, ttl, fn) {
  const hit = cacheGet(key)
  if (hit) return hit
  const data = await fn()
  if (data) cacheSet(key, data, ttl)
  return data
}

// --- Endpoints ----------------------------------------------------------------

export function getProgramme(pmuDate, { fresh = false } = {}) {
  const key = `prog:${pmuDate}`
  if (fresh) return fetchJson(`offline/programme/${pmuDate}`).then((d) => (cacheSet(key, d, TTL.PROGRAMME), d))
  return cached(key, TTL.PROGRAMME, () => fetchJson(`offline/programme/${pmuDate}`))
}

// Lecture SYNCHRONE du programme en cache (ou null). Permet d'afficher immédiatement
// les données déjà connues au montage d'un onglet, sans flash de spinner.
export const peekProgramme = (pmuDate) => cacheGet(`prog:${pmuDate}`)

export function getCourse(pmuDate, R, C) {
  return fetchJson(`offline/programme/${pmuDate}/R${R}/C${C}`, { allow404: true }).catch(() => null)
}

// Lecture SYNCHRONE des participants en cache (ou null) : affichage instantané des
// partants au montage de la vue course quand la course a déjà été consultée — pas
// de flash de spinner (pendant que le fetch frais se fait en arrière-plan).
export const peekParticipants = (pmuDate, R, C) => cacheGet(`part:${pmuDate}:R${R}C${C}`)

export function getParticipants(pmuDate, R, C, { fresh = false } = {}) {
  const key = `part:${pmuDate}:R${R}C${C}`
  if (fresh) {
    return fetchJson(`offline/programme/${pmuDate}/R${R}/C${C}/participants`)
      .then((d) => (cacheSet(key, d, TTL.PROGRAMME), d))
      .catch(() => cacheGet(key))
  }
  return cached(key, TTL.PROGRAMME, () =>
    fetchJson(`offline/programme/${pmuDate}/R${R}/C${C}/participants`)
  ).catch(() => null)
}

export function getPerformances(pmuDate, R, C) {
  return cached(`perf:${pmuDate}:R${R}C${C}`, TTL.RESULTS, () =>
    fetchJson(`online/programme/${pmuDate}/R${R}/C${C}/performances-detaillees/pretty`)
  ).catch(() => null)
}

// L'endpoint dédié /ordreArrivee renvoie 400 : l'arrivée officielle est
// embarquée dans le détail de course une fois celle-ci terminée.
export function getOrdreArrivee(pmuDate, R, C) {
  return cached(`arr:${pmuDate}:R${R}C${C}`, TTL.RESULTS, async () => {
    const c = await fetchJson(`offline/programme/${pmuDate}/R${R}/C${C}`, { allow404: true })
    if (!c?.ordreArrivee?.length) throw new Error('arrivée non publiée') // ne pas cacher le vide
    return { ordreArrivee: c.ordreArrivee, isArriveeDefinitive: c.isArriveeDefinitive }
  }).catch(() => null)
}

export function getRapports(pmuDate, R, C) {
  return cached(`rap:${pmuDate}:R${R}C${C}`, TTL.RESULTS, () =>
    fetchJson(`offline/programme/${pmuDate}/R${R}/C${C}/rapports-definitifs?specialisation=INTERNET`, { allow404: true })
  ).catch(() => null)
}

// --- Normalisation ------------------------------------------------------------
// Piège connu : l'API PMU renvoie hippodrome/robe/pays parfois en OBJET.

export function lbl(x) {
  if (x == null) return ''
  if (typeof x === 'string') return x
  return x.libelleCourt || x.libelle || x.libelleLong || x.code || ''
}

const DISCIPLINE_LABELS = {
  ATTELE: 'Trot attelé', MONTE: 'Trot monté', PLAT: 'Plat',
  HAIES: 'Haies', STEEPLE: 'Steeple-chase', STEEPLECHASE: 'Steeple-chase',
  CROSS: 'Cross', OBSTACLE: 'Obstacle',
}

export function disciplineLabel(d) {
  return DISCIPLINE_LABELS[(d || '').toUpperCase()] || d || '—'
}

export const isGalop = (d) =>
  ['PLAT', 'HAIE', 'HAIES', 'STEEPLE', 'STEEPLECHASE', 'CROSS', 'OBSTACLE'].includes((d || '').toUpperCase())

// Aplatit le programme en réunions + liste de courses normalisées.
export function flattenProgramme(prog) {
  const reunions = prog?.programme?.reunions || []
  const courses = []
  for (const r of reunions) {
    const hippo = lbl(r.hippodrome) || '—'
    for (const c of r.courses || []) {
      courses.push({
        ...c,
        hippodrome: lbl(c.hippodrome) || hippo,
        codeHippodrome: r.hippodrome?.code || r.hippodrome?.codeHippodrome || null,
        disciplineLabel: disciplineLabel(c.discipline),
        R: r.numOfficiel,
        C: c.numOrdre,
        id: `R${r.numOfficiel}C${c.numOrdre}`,
        pays: lbl(r.pays),
      })
    }
  }
  return { reunions, courses }
}

// Vrai si la course propose le pari Quinté+ (champ paris[].codePari/typePari).
// Une seule course du programme PMU porte le Quinté+ chaque jour.
export function isQuinteCourse(course) {
  return (course?.paris || []).some((p) => /QUINTE/.test(p?.codePari || p?.typePari || ''))
}

// LA course Quinté+ du jour parmi les courses aplaties (flattenProgramme), ou null.
export function findQuinteCourse(courses) {
  return (courses || []).find(isQuinteCourse) || null
}

// Météo RÉELLE PMU (niveau réunion : prévision du bulletin de course).
export function normMeteo(m) {
  if (!m) return null
  return {
    datePrevision: m.datePrevision || null,
    cielCourt: m.nebulositeLibelleCourt || '',
    cielLong: m.nebulositeLibelleLong || '',
    code: m.nebulositeCode || '',
    temperature: m.temperature ?? null,
    vent: m.forceVent ?? null,
    directionVent: m.directionVent || '',
  }
}

// Récupère la météo de la réunion R dans un programme PMU déjà chargé.
export function reunionMeteo(prog, R) {
  const r = (prog?.programme?.reunions || []).find((x) => x.numOfficiel === R)
  return normMeteo(r?.meteo)
}

// État du terrain RÉEL (galop) : pénétromètre + type de piste, depuis le détail de course.
// En trot le pénétromètre est absent : on renvoie null si rien d'exploitable.
export function normTerrain(courseDetail) {
  if (!courseDetail) return null
  const p = courseDetail.penetrometre
  const typePiste = courseDetail.typePiste || null
  if (!p?.intitule && !typePiste) return null
  return {
    intitule: p?.intitule || null,
    valeur: p?.valeurMesure || null,
    heureMesure: p?.heureMesure || null,
    commentaire: p?.commentaire || '',
    typePiste,
    corde: courseDetail.corde || null,
  }
}

// Normalise un partant (champs hétérogènes trot/galop).
export function normParticipant(p) {
  const direct = p.dernierRapportDirect?.rapport ?? null
  const ref = p.dernierRapportReference?.rapport ?? null
  return {
    num: p.numPmu ?? p.numero,
    nom: p.nom,
    age: p.age ?? null,
    sexe: p.sexe || '',
    jockey: p.driver || p.jockey || '—',
    entraineur: p.entraineur || '—',
    proprietaire: p.proprietaire || '—',
    poids: p.handicapPoids != null ? p.handicapPoids / 10 : (p.poidsConditionMonte != null ? p.poidsConditionMonte / 10 : null),
    // Valeur handicap (rating PMU) — présente en handicap, absente en course à conditions.
    valeur: p.handicapValeur ?? null,
    corde: p.placeCorde ?? p.corde ?? null,
    cote: direct ?? ref,
    coteRef: ref,
    musique: p.musique || '',
    robe: lbl(p.robe),
    casaque: p.urlCasaque || null,
    statut: p.statut || '',
    nonPartant: p.statut === 'NON_PARTANT',
    // Équipement / changements déclarés (réels PMU).
    oeilleres: p.oeilleres || '',
    deferre: p.deferre || '',
    driverChange: !!p.driverChange,
    inedit: !!p.indicateurInedit,
    // Commentaire d'après-course PMU (source GENY) — vide tant que la course n'est pas courue.
    commentaire: p.commentaireApresCourse?.texte || '',
  }
}

// Compte rendu d'après-course PMU : commentaire de course (bandeau) + photo(s) d'arrivée.
// Renvoie null si la course n'est pas encore commentée/photographiée.
export function normRaceReport(courseDetail) {
  if (!courseDetail) return null
  const texte = courseDetail.commentaireApresCourse?.texte || ''
  const photos = Array.isArray(courseDetail.photosArrivee) ? courseDetail.photosArrivee : []
  const display =
    photos.find((p) => !p.originalSize && (p.widthSize || 0) >= 400) ||
    photos.find((p) => !p.originalSize) || photos[0] || null
  const original = photos.find((p) => p.originalSize) || display
  if (!texte && !display) return null
  return {
    commentaire: texte,
    photo: display?.url || null,
    photoOriginal: original?.url || null,
    replay: !!courseDetail.replayDisponible,
  }
}

// Libellés FR de la ferrure trot (champ `deferre` : DEFERRE/REFERRE/PROTEGE × pieds).
function prettyFerrure(v) {
  const m = String(v || '').match(/^(DEFERRE|REFERRE|PROTEGE)_(ANTERIEURS_POSTERIEURS|ANTERIEURS|POSTERIEURS)$/)
  if (!m) return null
  const verbe = { DEFERRE: 'Déferré', REFERRE: 'Referré', PROTEGE: 'Protégé' }[m[1]]
  const pieds = { ANTERIEURS: 'antérieurs', POSTERIEURS: 'postérieurs', ANTERIEURS_POSTERIEURS: '4 pieds' }[m[2]]
  return `${verbe} ${pieds}`
}

const OEILLERES_LBL = {
  OEILLERES_AUSTRALIENNES: 'Œillères australiennes',
  OEILLERES_CLASSIQUES: 'Œillères',
}

// Pastilles d'équipement / dernière minute (toutes basées sur des champs PMU réels).
// PMU ne publie pas l'historique d'équipement : on ne peut PAS affirmer "1ère fois",
// donc on montre l'état actuel + l'inédit (1er engagement) + le changement de jockey.
export function equipementChips(p) {
  const out = []
  if (p.inedit) out.push({ label: 'Inédit', title: 'Premier engagement en carrière', strong: true })
  if (p.oeilleres && p.oeilleres !== 'SANS_OEILLERES') {
    out.push({ label: OEILLERES_LBL[p.oeilleres] || 'Œillères', title: 'Port d’œillères déclaré', strong: false })
  }
  const ferr = prettyFerrure(p.deferre)
  if (ferr) out.push({ label: ferr, title: 'Ferrure déclarée', strong: /^Déferré/.test(ferr) })
  if (p.driverChange) out.push({ label: 'Chgt jockey', title: 'Changement de jockey/driver de dernière minute', strong: true })
  return out
}

// Décharge (réduction de poids accordée à l'apprenti/au jockey) DÉDUITE par course.
// PMU ne publie pas la décharge en tant que telle : en handicap, poids = valeur +
// offset constant pour toute la course. Les partants sans décharge portent donc le
// même offset, qui est aussi le plus élevé (une décharge ne fait que baisser le poids).
// décharge d'un cheval = offset de référence − son offset propre (arrondi au demi-kg).
// Renvoie une Map num -> décharge (kg) pour les seuls partants concernés (1..5 kg).
export function computeDecharges(parts) {
  const map = new Map()
  const elig = (parts || []).filter((p) => !p.nonPartant && p.valeur != null && p.poids != null)
  if (elig.length < 3) return map
  const ref = Math.max(...elig.map((p) => p.poids - p.valeur))
  for (const p of elig) {
    const d = Math.round((ref - (p.poids - p.valeur)) * 2) / 2
    if (d > 0 && d <= 5) map.set(p.num, d)
  }
  return map
}

// Place de chaque partant dans la hiérarchie des poids du handicap, en percentile
// [0..1] basé sur la VALEUR handicap (rating, insensible aux décharges) : 0 = bas du
// handicap (porte le moins), 1 = top poids. Ex-aequo = rang moyen. Map num -> pct.
// Vide hors handicap ou < 4 partants notés. Sert à juger « bien/mal engagé ».
export function handicapWeightRanks(parts) {
  const map = new Map()
  const elig = (parts || []).filter((p) => !p.nonPartant && p.valeur != null)
  if (elig.length < 4) return map
  const vals = elig.map((p) => p.valeur)
  for (const p of elig) {
    const below = vals.filter((v) => v < p.valeur).length
    const atOrBelow = vals.filter((v) => v <= p.valeur).length
    const rank = (below + atOrBelow - 1) / 2 // rang 0-based moyen des ex-aequo
    map.set(p.num, rank / (elig.length - 1))
  }
  return map
}

// Ordre d'arrivée PMU ([[1],[5],...] ou [{numPmu}…]) -> [{position, num}].
export function parseArrivee(data) {
  const arr = data?.ordreArrivee || []
  return arr.map((cell, idx) => {
    const num = Array.isArray(cell) ? cell[0] : (cell?.numPmu ?? cell)
    return { position: idx + 1, num }
  })
}

// Écart enum PMU -> libellé FR.
export function parseEcart(known) {
  if (!known) return ''
  const named = {
    DEAD_HEAT: 'Dead-heat', MEME_TEMPS: 'Même temps',
    NEZ: 'Nez', COURTE_TETE: 'Courte tête', TETE: 'Tête', ENCOLURE: 'Encolure',
    COURTE_ENCOLURE: 'Courte encolure',
    DEMI_LONGUEUR: '½ L', TROIS_QUARTS_DE_LONGUEUR: '¾ L',
    UNE_LONGUEUR: '1 L', CINQ_QUARTS_DE_LONGUEUR: '1 L ¼', TROIS_DEMI_LONGUEUR: '1 L ½',
    DISTANCE: 'Distance', LOINTAIN: 'Loin',
  }
  if (named[known]) return named[known]
  const mots = { UN: 1, DEUX: 2, TROIS: 3, QUATRE: 4, CINQ: 5, SIX: 6, SEPT: 7, HUIT: 8, NEUF: 9, DIX: 10, QUINZE: 15, VINGT: 20 }
  const m = String(known).match(/^([A-Z]+)_LONGUEURS?$/)
  if (m && mots[m[1]]) return `${mots[m[1]]} L`
  return String(known).replace(/_/g, ' ').toLowerCase()
}

// Fiche identité RÉELLE d'un cheval depuis l'endpoint participants.
export function extractIdentity(participantsData, nom) {
  const target = (nom || '').toUpperCase().trim()
  const p = (participantsData?.participants || []).find(
    (x) => (x.nom || '').toUpperCase().trim() === target
  )
  if (!p) return null
  const g = p.gainsParticipant || {}
  return {
    nom: p.nom,
    num: p.numPmu ?? p.numero ?? null,
    casaque: p.urlCasaque || null,
    age: p.age ?? null,
    sexe: p.sexe || '',
    robe: lbl(p.robe),
    race: p.race || '',
    proprietaire: p.proprietaire || '',
    entraineur: p.entraineur || '',
    jockey: p.driver || p.jockey || '',
    eleveur: p.eleveur || '',
    pays: lbl(p.pays),
    paysEntrainement: p.paysEntrainement || '',
    pere: p.nomPere || '',
    mere: p.nomMere || '',
    pereMere: p.nomPereMere || '',
    gainsCarriere: g.gainsCarriere != null ? Math.round(g.gainsCarriere / 100) : null, // centimes -> €
    gainsAnnee: g.gainsAnneeEnCours != null ? Math.round(g.gainsAnneeEnCours / 100) : null,
    nombreCourses: p.nombreCourses ?? null,
    nombreVictoires: p.nombreVictoires ?? null,
    nombrePlaces: p.nombrePlaces ?? null,
    musique: p.musique || '',
  }
}

// Historique RÉEL d'un cheval depuis performances-detaillees.
export function extractHorseHistory(perfData, nom) {
  const target = (nom || '').toUpperCase().trim()
  const entry = (perfData?.participants || []).find(
    (p) => (p.nomCheval || p.nom || '').toUpperCase().trim() === target
  )
  const courses = entry?.coursesCourues || []
  return courses.map((c, i) => {
    const me = (c.participants || []).find((x) => x.itsHim) ||
      (c.participants || []).find((x) => (x.nomCheval || '').toUpperCase().trim() === target)
    const place = me?.place?.place ?? null
    const date = c.date ? new Date(c.date) : null
    // iso en composantes LOCALES (pas toISOString/UTC qui décale d'un jour le
    // soir) — DOIT rester cohérent avec la date affichée et avec la
    // reconstruction de la date PMU dans getFullPastRace.
    const iso = date
      ? `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
      : ''
    return {
      id: `${target}-${c.date || i}`,
      date: date ? date.toLocaleDateString('fr-FR') : '—',
      iso,
      hippodrome: lbl(c.hippodrome) || '—',
      discipline: c.discipline || '',
      type: disciplineLabel(c.discipline),
      distance: c.distance || null,
      terrain: c.etatTerrain ? c.etatTerrain.charAt(0).toUpperCase() + c.etatTerrain.slice(1).toLowerCase() : '—',
      nbPartants: c.nbParticipants || (c.participants || []).length || null,
      position: place,
      corde: me?.corde ?? null,
      // Réduction kilométrique (trot/monté) — vitesse normalisée par km, par cheval.
      // Valeur brute PMU (normalisée en s/km à l'affichage). Absente au galop.
      reductionKm: me?.reductionKilometrique ?? null,
      jockey: me?.nomJockey || '—',
      ecart: place === 1 ? 'Vainqueur' : parseEcart(me?.distanceAvecPrecedent?.knownValue),
      nomPrix: c.nomPrix || '',
      // allocation = montant de la course, en EUROS (même échelle que montantPrix :
      // ex. 52000 = « Course B 52.000 » dans les conditions). PAS des centimes.
      allocation: c.allocation != null ? c.allocation : null,
      // Arrivée complète réelle de cette course passée.
      field: (c.participants || [])
        .map((x) => ({
          place: x.place?.place ?? null,
          num: x.numPmu,
          nom: x.nomCheval,
          jockey: x.nomJockey || '',
          poids: x.poidsJockey != null ? x.poidsJockey / 10 : null,
          corde: x.corde ?? null,
          casaque: x.urlCasaque || null,
          ecart: x.place?.place === 1 ? 'Vainqueur' : parseEcart(x.distanceAvecPrecedent?.knownValue),
          itsHim: !!x.itsHim,
        }))
        .sort((a, b) => (a.place ?? 99) - (b.place ?? 99)),
    }
  })
}

// Clé de comparaison souple (accents/espaces/ponctuation ignorés).
const normKey = (s) =>
  (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '')

// Arrivée COMPLÈTE d'une course passée. PMU `performances-detaillees` ne renvoie
// que ~5 partants par course (les premiers + le cheval consulté) ; on reconstruit
// la liste entière en retrouvant la course dans le programme PMU de sa date, puis
// en lisant tous les participants + l'ordre d'arrivée. Renvoie null si introuvable.
export async function getFullPastRace(race) {
  if (!race?.iso) return null
  const pmuDate = race.iso.split('-').reverse().join('') // YYYY-MM-DD -> JJMMAAAA
  // Cheval consulté : sert à VALIDER qu'on tombe sur la bonne course (un même
  // hippodrome peut avoir plusieurs courses de même distance le même jour).
  const self = (race.field || []).find((f) => f.itsHim) || (race.field || [])[0]
  const selfKey = normKey(self?.nom)
  try {
    const prog = await getProgramme(pmuDate)
    const { courses } = flattenProgramme(prog)
    const targetHippo = normKey(race.hippodrome)
    const here = courses.filter((c) => {
      const k = normKey(c.hippodrome)
      return k && targetHippo && (k.includes(targetHippo) || targetHippo.includes(k))
    })
    const pool = here.length ? here : courses
    // Candidats ordonnés du plus probable au moins probable (nom de prix, puis
    // distance+discipline, puis distance). On retient le premier qui contient
    // RÉELLEMENT le cheval consulté.
    const rank = (c) => {
      if (race.nomPrix && normKey(c.libelle) === normKey(race.nomPrix)) return 0
      if (c.distance === race.distance && race.discipline && c.discipline === race.discipline) return 1
      if (c.distance === race.distance) return 2
      return 3
    }
    const ranked = [...pool].sort((a, b) => rank(a) - rank(b))

    const known = {}
    ;(race.field || []).forEach((f) => { known[normKey(f.nom)] = f })

    for (const match of ranked) {
      const pData = await getParticipants(pmuDate, match.R, match.C)
      const parts = pData?.participants || []
      if (!parts.length) continue
      // Valide : la course doit contenir le cheval consulté (un cheval ne court
      // qu'une fois par hippodrome et par jour, donc le nom suffit à trancher).
      if (selfKey && !parts.some((p) => normKey(p.nom) === selfKey)) continue

      const arr = await getOrdreArrivee(pmuDate, match.R, match.C)
      const order = {}
      parseArrivee(arr).forEach((a) => { order[a.num] = a.position })
      // Compte rendu (commentaire de course + photo d'arrivée) depuis le détail de course.
      const report = normRaceReport(await getCourse(pmuDate, match.R, match.C))

      const field = parts.map(normParticipant).map((p) => {
        const o = known[normKey(p.nom)]
        const place = order[p.num] ?? null
        return {
          place,
          num: p.num,
          nom: p.nom,
          jockey: p.jockey,
          poids: p.poids,
          corde: p.corde,
          casaque: p.casaque,
          nonPartant: p.nonPartant,
          commentaire: p.commentaire,
          itsHim: o?.itsHim || normKey(p.nom) === selfKey,
          ecart: place === 1 ? 'Vainqueur' : (o?.ecart || ''),
        }
      })
      field.sort((a, b) => (a.place ?? 999) - (b.place ?? 999) || (a.num ?? 999) - (b.num ?? 999))
      return { field, report, ref: { pmuDate, R: match.R, C: match.C, code: match.codeHippodrome } }
    }
    return null
  } catch {
    return null
  }
}
