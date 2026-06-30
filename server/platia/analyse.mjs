// Orchestrateur : assemble PMU + Geny + critères déterministes + synthèse Claude
// pour une course, et persiste le résultat sur disque (cache permanent).
import { diskGet, diskSet } from './cache.mjs'
import { getProgramme, getParticipants, getPerformances } from './pmu.mjs'
import { dayCourses, matchCourse, coursePartants, ficheCheval, statsPersonne } from './geny.mjs'
import { detectType } from './detect.mjs'
import { normName } from './parsers.mjs'
import { runClaude, extractJson } from './claude.mjs'
import { batchSireRatings, scoreOrigines, terrainParLignee } from './sires.mjs'
import { batchDamRatings, lineageBadge } from './dams.mjs'
import { batchNickRatings, nickKey } from './nicks.mjs'
import { batchInbreeding, inbreedingKey, inbreedingBadge } from './inbreeding.mjs'
import {
  formePersonne, dernieresPerfs, aptitudeTerrain, reussiteHippodrome,
  valeurHandicap, lignesReference, musiqueScore, premierHandicap,
  scoreGlobal, terrainBucket, descenteCategorie, dynamiqueForme,
} from './criteres.mjs'
import { bilanResume } from './bilan.mjs'
import { fiabiliteTrot, aptitudeTrot } from './criteres-trot.mjs'
import { experienceObstacle, fiabiliteObstacle } from './criteres-obstacle.mjs'
import { hippoCoords, terrainMeteo } from './meteo.mjs'

// Poids des critères par algo (renormalisés sur les critères présents).
// Valeurs initiales raisonnées — à affiner sur des courses réelles.
const POIDS = {
  inedits: { origines: 40, entraineur: 35, jockey: 25 },
  handicap: { dernieresPerfs: 22, valeur: 16, terrain: 13, lignes: 11, dynamique: 7, hippodrome: 8, entraineur: 11, jockey: 7, musique: 6 },
  conditions: { dernieresPerfs: 26, lignes: 16, terrain: 13, descente: 9, dynamique: 7, hippodrome: 7, entraineur: 12, jockey: 9, musique: 7 },
  trot: { dernieresPerfs: 24, musique: 11, fiabilite: 15, aptitude: 11, dynamique: 7, hippodrome: 9, entraineur: 13, jockey: 10 },
  obstacle: { dernieresPerfs: 24, musique: 11, fiabilite: 15, experience: 11, dynamique: 7, terrain: 9, hippodrome: 7, entraineur: 9, jockey: 6 },
}

const LABELS = {
  origines: 'Origines (lignée)', dernieresPerfs: 'Dernières perfs', valeur: 'Valeur handicap',
  terrain: 'Aptitude terrain', lignes: 'Lignes de référence', hippodrome: 'Hippodrome du jour',
  entraineur: 'Forme entraîneur', jockey: 'Forme jockey', musique: 'Musique',
  fiabilite: 'Fiabilité', aptitude: 'Aptitude trot', experience: 'Expérience obstacle',
  descente: 'Descente de catégorie', dynamique: 'Dynamique de forme',
}

// Cote PMU du partant (dernier rapport direct, repli sur le rapport de référence).
function coteOf(p) {
  return p.dernierRapportDirect?.rapport ?? p.dernierRapportReference?.rapport ?? null
}

// Mot de la discipline pour le prompt IA.
const DISC_MOT = { plat: 'plat', trot: 'trot', obstacle: 'obstacle (haies/steeple)' }

const keyOf = (d, R, C) => `${d}_r${R}c${C}`

export function getAnalyse(dateISO, R, C) {
  return diskGet('analyses', keyOf(dateISO, R, C))
}

export async function analyseCourse(dateISO, R, C, { terrain = null, force = false, ia = true } = {}) {
  if (!force) {
    const hit = getAnalyse(dateISO, R, C)
    if (hit) return hit
  }

  // --- 1. Données PMU ---------------------------------------------------------
  const prog = await getProgramme(dateISO)
  const reunion = (prog.programme?.reunions || []).find((r) => r.numOfficiel === Number(R))
  if (!reunion) throw new Error(`Réunion R${R} introuvable le ${dateISO}`)
  const course = (reunion.courses || []).find((c) => c.numOrdre === Number(C))
  if (!course) throw new Error(`Course C${C} introuvable en R${R}`)

  const partData = await getParticipants(dateISO, R, C)
  const partants = (partData.participants || []).filter((p) => p.statut !== 'NON_PARTANT')
  const perfsPmu = await getPerformances(dateISO, R, C)
  const type = detectType(course, partData.participants || [])

  // --- 2. Données Geny (fiches chevaux + course du jour) -----------------------
  const hippoLib = reunion.hippodrome?.libelleCourt || reunion.hippodrome?.libelleLong || ''
  let genyParts = new Map()
  let genyCourseId = null
  try {
    const gCourses = await dayCourses(dateISO)
    const gc = matchCourse(gCourses, hippoLib, course.libelle)
    if (gc) {
      genyCourseId = gc.genyCourseId
      for (const gp of await coursePartants(gc.url)) genyParts.set(normName(gp.nom), gp)
    }
  } catch { /* Geny indisponible : les critères concernés seront null */ }

  // Pénétromètre officiel PMU : mesure du terrain publiée par l'hippodrome.
  // C'est la source automatique la plus fiable (l'intitulé « Bon souple »,
  // « PSF rapide »… se range dans nos buckets exactement comme les courses passées).
  const penetro = course.penetrometre?.intitule ? course.penetrometre : null
  const terrainPenetro = penetro ? terrainBucket(penetro.intitule, null) : null

  const fiches = new Map()
  let terrainAuto = null
  let allocAuto = null // dotation de la course du jour (Geny) : sert à la descente de catégorie
  for (const p of partants) {
    const gp = genyParts.get(normName(p.nom))
    if (!gp) continue
    try {
      const fiche = await ficheCheval(gp.genyChevalId, genyCourseId)
      fiches.set(p.numPmu, fiche)
      if (!terrainAuto && fiche.courseDuJour?.terrain) {
        terrainAuto = terrainBucket(fiche.courseDuJour.terrain, null)
      }
      if (!allocAuto && fiche.courseDuJour?.allocation) allocAuto = fiche.courseDuJour.allocation
    } catch { /* fiche manquante : non bloquant */ }
  }

  // Précédence : saisie manuelle > pénétromètre PMU > terrain scrapé Geny > météo.
  let bucketCible = terrain || terrainPenetro || terrainAuto || null
  let terrainSource = terrain ? 'manuel' : terrainPenetro ? 'penetrometre' : terrainAuto ? 'geny' : null

  // Repli « météo du jour » : uniquement si le terrain reste inconnu, sur une
  // course de gazon française concernée par le terrain (pas le trot). Estime le
  // going à partir des précipitations récentes ; échec silencieux → terrain inconnu.
  let meteoInfo = null
  if (!bucketCible && course.typePiste === 'HERBE' && reunion.pays?.code === 'FRA' && type.family !== 'trot') {
    try {
      const coords = await hippoCoords(reunion.hippodrome?.code, hippoLib)
      if (coords) {
        meteoInfo = await terrainMeteo({ ...coords, dateISO, code: reunion.hippodrome?.code })
        if (meteoInfo?.bucket) {
          bucketCible = meteoInfo.bucket
          terrainSource = 'meteo'
        }
      }
    } catch { /* météo indisponible : terrain reste inconnu */ }
  }

  // --- 3. Fiches personnes (dédupliquées sur la course) -------------------------
  const persons = new Map()
  async function personne(kind, nom) {
    const k = `${kind}:${normName(nom)}`
    if (!persons.has(k)) persons.set(k, await statsPersonne(kind, nom))
    return persons.get(k)
  }

  // --- 4. Notes géniteurs (algo inédits uniquement, cache définitif) ------------
  // Étalons (père + père de mère) et poulinières (mère) sont notés séparément puis
  // fusionnés dans une seule table indexée par nom, exploitée par scoreOrigines.
  let origRatings = {}
  let nickRatings = {}
  let inbRatings = {}
  let sireError = null
  if (type.algo === 'inedits' && ia) {
    const siresNoms = []
    const damsNoms = []
    const nickPairs = []
    const inbHorses = []
    for (const p of partants) {
      const f = fiches.get(p.numPmu)
      const pere = f?.cheval?.pere || p.nomPere
      const mere = f?.cheval?.mere || p.nomMere
      const pereMere = f?.cheval?.pereMere || p.nomPereMere
      siresNoms.push(pere, pereMere)
      damsNoms.push(mere)
      nickPairs.push({ sire: pere, damsire: pereMere })
      inbHorses.push({ nom: p.nom, pere, mere, pereMere })
    }
    try {
      const [sireRatings, damRatings, nicks, inb] = await Promise.all([
        batchSireRatings(siresNoms),
        batchDamRatings(damsNoms),
        batchNickRatings(nickPairs),
        batchInbreeding(inbHorses),
      ])
      origRatings = { ...sireRatings, ...damRatings }
      nickRatings = nicks
      inbRatings = inb
    } catch (e) {
      sireError = String(e.message || e)
    }
  }

  // --- 4bis. Repli pedigree pour le terrain (algos à aptitude terrain) ------------
  // Un cheval qui DÉBUTE sur le terrain du jour n'a pas d'aptitude terrain mesurable.
  // On charge alors les notes de ses géniteurs (cache définitif) pour estimer cette
  // aptitude par la lignée. Borné aux SEULS débutants sur ce terrain → coût Claude
  // maîtrisé (les chevaux déjà éprouvés sur le going ne déclenchent aucun appel).
  if (ia && bucketCible && type.algo !== 'inedits' && type.family !== 'trot') {
    const sires = []
    const dams = []
    for (const p of partants) {
      const f = fiches.get(p.numPmu)
      if (aptitudeTerrain(f?.performances || [], bucketCible).score != null) continue
      const pere = f?.cheval?.pere || p.nomPere
      const mere = f?.cheval?.mere || p.nomMere
      const pereMere = f?.cheval?.pereMere || p.nomPereMere
      if (pere) sires.push(pere)
      if (pereMere) sires.push(pereMere)
      if (mere) dams.push(mere)
    }
    if (sires.length || dams.length) {
      try {
        const [sr, dr] = await Promise.all([batchSireRatings(sires), batchDamRatings(dams)])
        origRatings = { ...origRatings, ...sr, ...dr }
      } catch (e) { if (!sireError) sireError = String(e.message || e) }
    }
  }

  // --- 5. Critères par partant ----------------------------------------------------
  const nomsDuJour = partants.map((p) => p.nom)
  const lignes = []
  for (const p of partants) {
    const fiche = fiches.get(p.numPmu)
    const gPerfs = fiche?.performances || []
    const entr = await personne('entraineur', p.entraineur)
    const jock = await personne('jockey', p.driver)

    const criteres = {
      entraineur: formePersonne(entr, 90, `Entraîneur ${p.entraineur || '?'}`),
      jockey: formePersonne(jock, 30, `Jockey ${p.driver || '?'}`),
    }
    let flags = []
    if (p.indicateurInedit) flags.push('Inédit')

    if (type.family === 'trot') {
      criteres.dernieresPerfs = dernieresPerfs(gPerfs)
      criteres.musique = musiqueScore(p.musique)
      criteres.fiabilite = fiabiliteTrot(p.musique, gPerfs)
      criteres.aptitude = aptitudeTrot(p.musique, gPerfs, course.specialite || course.discipline)
      criteres.dynamique = dynamiqueForme(gPerfs)
      criteres.hippodrome = reussiteHippodrome(gPerfs, hippoLib)
      if ((criteres.fiabilite.disqRate ?? 0) >= 0.34) flags.push('Sujet à la faute')
    } else if (type.family === 'obstacle') {
      criteres.dernieresPerfs = dernieresPerfs(gPerfs)
      criteres.musique = musiqueScore(p.musique)
      criteres.fiabilite = fiabiliteObstacle(p.musique, gPerfs)
      criteres.experience = experienceObstacle(p.musique, gPerfs)
      criteres.terrain = aptitudeTerrain(gPerfs, bucketCible)
      criteres.dynamique = dynamiqueForme(gPerfs)
      criteres.hippodrome = reussiteHippodrome(gPerfs, hippoLib)
      if (criteres.experience.inedit) flags.push('Débute en obstacle')
      if ((criteres.fiabilite.fallRate ?? 0) >= 0.34) flags.push('Sujet à la chute')
    } else if (type.algo === 'inedits') {
      const pere = fiche?.cheval?.pere || p.nomPere
      const mere = fiche?.cheval?.mere || p.nomMere
      const pereMere = fiche?.cheval?.pereMere || p.nomPereMere
      const nick = nickRatings[nickKey(pere, pereMere)] || null
      const inb = inbRatings[inbreedingKey(p.nom)] || null
      criteres.origines = scoreOrigines({ pere, mere, pereMere }, origRatings, bucketCible, nick, inb)
      if (!p.indicateurInedit) {
        // Course d'inédits mais ce cheval a déjà couru : sa musique compte.
        criteres.musique = musiqueScore(p.musique)
      }
    } else {
      criteres.dernieresPerfs = dernieresPerfs(gPerfs)
      criteres.terrain = aptitudeTerrain(gPerfs, bucketCible)
      criteres.hippodrome = reussiteHippodrome(gPerfs, hippoLib)
      criteres.musique = musiqueScore(p.musique)
      criteres.dynamique = dynamiqueForme(gPerfs)
      const myCourses = (perfsPmu?.participants || []).find(
        (x) => normName(x.nomCheval || x.nom) === normName(p.nom)
      )?.coursesCourues
      criteres.lignes = lignesReference(myCourses, p.nom, nomsDuJour)
      if (type.algo === 'handicap') {
        criteres.valeur = valeurHandicap(p.handicapValeur, gPerfs)
        const ph = premierHandicap(gPerfs, !!fiche)
        if (ph.flag) flags.push(ph.detail || '1er handicap')
      } else {
        // Conditions / listed / groupe : la descente de catégorie est un signal fort.
        criteres.descente = descenteCategorie(gPerfs, allocAuto)
        if ((criteres.descente.ratio ?? 1) <= 0.6) flags.push('Descend de catégorie')
      }
    }

    // Repli « première fois sur le terrain » : si l'aptitude terrain est inconnue
    // (cheval qui débute sur ce going) mais que ses origines sont notées, on estime
    // l'aptitude par la lignée et on pose un flag honnête. Couvre handicap /
    // conditions / obstacle (les seuls algos portant un critère « terrain »).
    if (bucketCible && criteres.terrain && criteres.terrain.score == null && criteres.terrain.resume) {
      const pere = fiche?.cheval?.pere || p.nomPere
      const mere = fiche?.cheval?.mere || p.nomMere
      const pereMere = fiche?.cheval?.pereMere || p.nomPereMere
      const nbT = criteres.terrain.resume[bucketCible]?.courses || 0
      const lignee = terrainParLignee({ pere, mere, pereMere }, origRatings, bucketCible)
      if (lignee.score != null) {
        criteres.terrain = {
          ...criteres.terrain,
          score: lignee.score,
          detail: `${nbT === 0 ? `Débute sur ${bucketCible}` : `Peu couru sur ${bucketCible}`} — aptitude estimée par la lignée (${lignee.detail})`,
          parLignee: true,
        }
      }
      flags.push(nbT === 0 ? `1re fois sur ${bucketCible}` : `${nbT} sortie(s) sur ${bucketCible}`)
    }

    lignes.push({
      numPmu: p.numPmu,
      nom: p.nom,
      jockey: p.driver || null,
      entraineur: p.entraineur || null,
      proprietaire: p.proprietaire || null,
      poids: p.handicapPoids != null ? p.handicapPoids / 10 : p.poidsConditionMonte != null ? p.poidsConditionMonte / 10 : null,
      musique: p.musique || '',
      pere: fiche?.cheval?.pere || p.nomPere || null,
      mere: fiche?.cheval?.mere || p.nomMere || null,
      pereMere: fiche?.cheval?.pereMere || p.nomPereMere || null,
      // Signaux génétiques complémentaires (algo inédits) : consanguinité
      // (ancêtre dupliqué père×mère) et qualité black-type de la souche maternelle.
      consanguinite: inbRatings[inbreedingKey(p.nom)] || null,
      souche: lineageBadge(origRatings[normName(fiche?.cheval?.mere || p.nomMere)]),
      handicapValeur: p.handicapValeur ?? null,
      cote: coteOf(p),
      flags,
      genyTrouve: !!fiche,
      criteres: Object.fromEntries(
        Object.entries(criteres).map(([id, c]) => [id, { label: LABELS[id] || id, ...c }])
      ),
      ...scoreGlobal(criteres, POIDS[type.algo]),
    })
  }
  lignes.sort((a, b) => (b.score ?? -1) - (a.score ?? -1))

  const analyse = {
    date: dateISO, reunion: Number(R), course: Number(C),
    hippodrome: hippoLib,
    libelle: course.libelle,
    distance: course.distance,
    heureDepart: course.heureDepart,
    discipline: course.discipline,
    famille: type.family,
    quinte: (course.paris || []).some((x) => /QUINTE/.test(x?.codePari || x?.typePari || '')),
    algo: type.algo,
    badge: type.badge,
    terrain: bucketCible,
    terrainSource,
    penetrometre: penetro
      ? { intitule: penetro.intitule, valeur: penetro.valeurMesure ?? null, mesureLe: penetro.heureMesure ?? null }
      : null,
    meteo: meteoInfo,
    genyOk: genyParts.size > 0,
    sireError,
    poids: POIDS[type.algo],
    partants: lignes,
    ia: null,
    iaError: null,
    analyseLe: new Date().toISOString(),
  }

  // --- 6. Presse + synthèse par Claude (un appel pour toute la course) ------------
  if (ia) {
    try {
      // Boucle d'apprentissage : on rappelle à Claude le taux de réussite RÉEL
      // passé de cet algo pour qu'il calibre sa confiance (null si trop peu de
      // recul). Best-effort, ne bloque jamais l'analyse.
      const recul = bilanResume(type.algo)
      const res = await runClaude(promptCourse(analyse, recul), { webSearch: true })
      const parsed = extractJson(res)
      analyse.ia = {
        avis: parsed.avis || null,
        partants: Object.fromEntries((parsed.partants || []).map((x) => [x.num, x])),
      }
    } catch (e) {
      analyse.iaError = String(e.message || e)
    }
  }

  diskSet('analyses', keyOf(dateISO, R, C), analyse)
  return analyse
}

function promptCourse(a, recul = null) {
  const dateFr = a.date.split('-').reverse().join('/')
  const liste = a.partants
    .map((p) => {
      const crits = Object.values(p.criteres)
        .map((c) => `${c.label}: ${c.score ?? 'n/c'}${c.detail ? ` (${c.detail})` : ''}`)
        .join(' | ')
      return `N°${p.numPmu} ${p.nom} (${p.jockey || '?'} / ${p.entraineur || '?'})${p.flags.length ? ' [' + p.flags.join(', ') + ']' : ''} — score calculé ${p.score ?? 'n/c'}/100 — ${crits}`
    })
    .join('\n')

  const terrainTxt = a.terrain
    ? `${a.terrain}${
        a.terrainSource === 'penetrometre' && a.penetrometre
          ? ` (pénétromètre ${a.penetrometre.valeur ?? '?'} « ${a.penetrometre.intitule} »)`
          : a.terrainSource === 'meteo' && a.meteo
            ? ` (${a.meteo.detail})`
            : a.terrainSource === 'geny'
              ? ' (annoncé Geny)'
              : a.terrainSource === 'manuel'
                ? ' (saisi)'
                : ''
      }`
    : 'non encore publié'
  return `Tu es journaliste hippique spécialiste du ${DISC_MOT[a.famille] || 'plat'} français. Course : "${a.libelle}" (${a.badge}), ${a.distance}m, ${a.hippodrome}, le ${dateFr}. Terrain : ${terrainTxt}.

Des scores DÉTERMINISTES ont déjà été calculés à partir des données PMU et Geny (ne les recalcule pas, ne les contredis pas sans raison sourcée) :
${liste}
${recul ? `\nRecul historique sur la fiabilité de cet algo (pour calibrer ta confiance, ne le cite pas tel quel au lecteur) : ${recul}\n` : ''}

Ton travail, en deux temps :
1. PRESSE : fais 2 à 4 recherches web ciblées maximum sur cette course (ex: "${a.libelle} ${a.hippodrome} partants pronostic", déclarations des entraîneurs cités, "Paris-Turf" / "Equidia" / "Jour de Galop" + nom du cheval pour les favoris). Récupère : déclarations entraîneurs/jockeys, intentions de course, absences/incidents récents. Si tu ne trouves rien sur un cheval, écris null — n'invente JAMAIS une déclaration.
2. SYNTHÈSE : pour chaque partant, 1 à 3 phrases en français croisant ses scores calculés et la presse trouvée.

Réponds UNIQUEMENT avec ce JSON :
{"avis": "3-5 phrases : lecture globale de la course, chevaux en vue, piège éventuel",
 "partants": [{"num": <numPmu>, "presse": "déclaration/info sourcée ou null", "synthese": "1-3 phrases"}]}`
}
