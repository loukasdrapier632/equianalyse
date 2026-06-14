// Parseurs purs des pages externes (Geny, Next.js flight payload…).
// Séparés du serveur pour être testables sans démarrer Express.
import { load as cheerioLoad } from 'cheerio'

// Extrait la valeur JSON ([...] ou {...}) qui commence à `start`, en ignorant
// le contenu des chaînes. Utilisé pour découper du JSON embarqué dans du HTML/JS.
export function balancedJson(text, start) {
  const open = text[start]
  const close = open === '[' ? ']' : '}'
  if (open !== '[' && open !== '{') throw new Error('JSON embarqué mal formé')
  let depth = 0
  let inStr = false
  for (let i = start; i < text.length; i++) {
    const ch = text[i]
    if (inStr) {
      if (ch === '\\') i++
      else if (ch === '"') inStr = false
    } else if (ch === '"') inStr = true
    else if (ch === open) depth++
    else if (ch === close) {
      depth--
      if (depth === 0) return JSON.parse(text.slice(start, i + 1))
    }
  }
  throw new Error('JSON embarqué incomplet')
}

// Réassemble le payload React Server Components d'une page Next.js :
// les chunks self.__next_f.push([1,"…"]) sont des littéraux de chaîne JSON
// découpés arbitrairement ; on les décode puis on les concatène dans l'ordre.
export function nextFlightText(html) {
  const re = /self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g
  let out = ''
  let m
  while ((m = re.exec(html))) {
    try {
      out += JSON.parse('"' + m[1] + '"')
    } catch { /* chunk non décodable (autre format), ignoré */ }
  }
  return out
}

// Résultats de la recherche Geny (page /recherche?q=…) : les fiches personnes
// sont des liens popUp('fr/jockey/ID') suivis d'un <strong>Type - Nom</strong>.
export function parseGenySearch(html) {
  const re = /popUp\('fr\/(jockey|entraineur)\/(\d+)'[^>]*>\s*<strong>\s*(Jockey|Entra[iî]neur)\s*-\s*([^<]+?)\s*<\/strong>/g
  const seen = new Set()
  const results = []
  let m
  while ((m = re.exec(html))) {
    const kind = m[1]
    const id = Number(m[2])
    // Le label <strong> fait foi : Geny réutilise parfois le même id pour les
    // deux popUp ; on ne garde l'entrée que si label et lien concordent.
    if ((m[3].toLowerCase().startsWith('jockey') ? 'jockey' : 'entraineur') !== kind) continue
    const key = `${kind}:${id}`
    if (seen.has(key)) continue
    seen.add(key)
    results.push({ kind, id, nom: m[4] })
  }
  return results
}

// Fiche personne Geny (pages Next.js /fr/jockey/:id et /fr/entraineur/:id).
// Le payload flight embarque l'identité (jsonLd), les stats 12 mois
// (statistiques.all / .top5) et les ~100 dernières participations.
export function parseGenyFiche(html) {
  const flight = nextFlightText(html)

  let identity = null
  const idIdx = flight.indexOf('"jsonLd":{')
  if (idIdx >= 0) {
    try {
      const ld = balancedJson(flight, flight.indexOf('{', idIdx))
      identity = { nom: ld.name || null, metier: ld.jobTitle || null }
    } catch { /* identité absente : non bloquant */ }
  }
  if (!identity?.nom) {
    // Les fiches entraîneur n'ont pas de jsonLd : repli sur le <title>
    // « Profil Francis-Henri Graffard  - Entraîneur, stats & courses | Geny ».
    const t = html.match(/<title>\s*Profil\s+(.+?)\s+-\s+(Jockey|Entra[iî]neur)/i)
    if (t) identity = { nom: t[1].trim(), metier: t[2] }
  }

  let statistiques = null
  const stIdx = flight.indexOf('"statistiques":{')
  if (stIdx >= 0) {
    try {
      statistiques = balancedJson(flight, flight.indexOf('{', stIdx))
    } catch { /* stats absentes : non bloquant */ }
  }

  let performances = null
  const pfIdx = flight.indexOf('"performances":[')
  if (pfIdx >= 0) {
    try {
      performances = balancedJson(flight, flight.indexOf('[', pfIdx)).map(normGenyPerf)
    } catch { /* perfs absentes : non bloquant */ }
  }

  if (!identity && !statistiques && !performances) {
    throw new Error('payload Geny non reconnu (structure de page changée ?)')
  }
  return { identity, statistiques: normGenyStats(statistiques), performances }
}

// Aplati une participation Geny en ligne compacte pour le front.
function normGenyPerf(p) {
  const course = p.course || {}
  const reunion = p.reunion || {}
  return {
    date: reunion.dateReunion || null,
    heure: course.heureCourse || null,
    hippodrome: reunion.hippodrome?.nom || reunion.nomReunion || null,
    cheval: p.cheval?.nom || null,
    rang: typeof p.rang === 'number' ? p.rang : null,
    etat: p.etatParticipation || null,
    etatCourse: course.etatCourse || null,
    distance: course.distance ?? null,
    specialite: course.specialite || null,
    discipline: course.discipline || null,
    terrain: course.typeEtatTerrain || null,
    penetrometre: course.penetrometre ?? null,
    corde: course.corde || null,
    classe: course.classe || null,
    partants: course.nombrePartants ?? null,
    quinte: !!course.quintePlus,
    allocation: course.allocations?.total ?? null,
    poids: p.poids ?? p.handicapPoids ?? null,
    cote: p.cote ?? p.rapportDirect ?? null,
    numero: p.numero ?? null,
  }
}

// Ne garde des blocs statistiques que les champs que l'UI affiche.
function normGenyStats(stats) {
  if (!stats) return null
  const pick = (s) =>
    s && {
      courses: s.nbCourses ?? null,
      victoires: s.nbVictoires ?? null,
      places3: s.nbPlacesDansLes3 ?? null,
      places5: s.nbPlacesDansLes5 ?? null,
      reussiteGagne: s.reussiteGagne ?? null,
      reussitePlace3: s.reussitePlaceDansLes3 ?? null,
      reussitePlace5: s.reussitePlaceDansLes5 ?? null,
      ecartGagnant: s.ecartGagnant ?? null,
      ecartPlace3: s.ecartPlaceDansLes3 ?? null,
      rapportMoyenGagnant: s.rapportMoyenGagnant ?? null,
      rapportMoyenPlace: s.rapportMoyenPlace ?? null,
      musique: s.musique?.musiquePassee?.resume || null,
    }
  return { all: pick(stats.all), top5: pick(stats.top5) }
}

// --- TurfOStats (galop) ------------------------------------------------------
// Clé de comparaison souple pour les noms d'hippodromes (sans accents/espaces).
const tosKey = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')

// Retrouve l'id_course TurfOStats pour un hippodrome + n° de course (Cn) dans la
// page programme du jour. Structure : <reunion>Rn - Hippodrome</reunion> suivi de
// liens <a href="…id_course=ID">Cn</a>. TurfOStats ne couvre que le galop et
// numérote ses réunions différemment de PMU → appariement par hippodrome+C.
export function turfostatsCourseId(html, hippodrome, c) {
  const want = tosKey(hippodrome)
  const re = /<reunion>\s*R\d+\s*-\s*([^<]+?)\s*<\/reunion>|id_course=(\d+)[^>]*>\s*C(\d+)\s*</gi
  let m, cur = null
  while ((m = re.exec(html))) {
    if (m[1]) cur = tosKey(m[1])
    else if (cur === want && Number(m[3]) === Number(c)) return m[2]
  }
  return null
}

// "29(13)" → 29 (cote courante ; la parenthèse = cote de référence du matin).
export function parseTurfostatsCote(txt) {
  const m = String(txt).match(/([\d.]+)/)
  return m ? Number(m[1]) : null
}

// La colonne KeyR embarque un graphe Chart.js dont `data:[keyrace, reste]`
// porte l'indice Keyrace (0..1). On en extrait la 1re valeur.
export function parseTurfostatsKeyrace(txt) {
  const m = String(txt).match(/data:\s*\[\s*([\d.]+)/)
  return m ? Number(m[1]) : null
}

// --- France Galop : login Microsoft (Entra/AAD ConvergedSignIn) --------------
// La page de login embarque un gros objet JS `$Config = {…}` (pas du JSON
// strict) ; on extrait au regex les seuls champs utiles au flux : jeton de flux
// (sFT), contexte (sCtx), jeton anti-CSRF (canary) et l'URL de POST suivante.
export function parseAadConfig(html) {
  const val = (k) => {
    const m = html.match(new RegExp('"' + k + '":"((?:[^"\\\\]|\\\\.)*)"'))
    if (!m) return null
    // Les valeurs sont des chaînes JSON échappées (urlPost contient &, \/…).
    try { return JSON.parse('"' + m[1] + '"') } catch { return m[1] }
  }
  return {
    sFT: val('sFT'),
    sCtx: val('sCtx'),
    canary: val('canary'),
    apiCanary: val('apiCanary'),
    urlPost: val('urlPost'),
    urlGetCredentialType: val('urlGetCredentialType'),
    sessionId: val('sessionId'),
    correlationId: val('correlationId'),
    sErrorCode: val('sErrorCode'),
    sFTName: val('sFTName') || 'flowToken',
  }
}

// Formulaire auto-soumis renvoyé par Microsoft à la fin du login
// (<form action="…/openid-connect/sso"> avec code/state/session_state cachés).
// Renvoie { action, fields } ou null si absent.
export function extractAutoPostForm(html) {
  const $ = cheerioLoad(html)
  const form = $('form[action]').filter((_, f) => $(f).find('input[name="code"], input[name="id_token"], input[name="state"]').length).first()
  if (!form.length) return null
  const action = form.attr('action')
  const fields = {}
  form.find('input[name]').each((_, inp) => { fields[$(inp).attr('name')] = $(inp).attr('value') ?? '' })
  return action ? { action, fields } : null
}

// --- France Galop : tableau de classement (Hommes & Chevaux) -----------------
// Les pages /fr/hommes-chevaux/* rendent un <table.tablesorter> côté serveur
// (une fois authentifié) : entête = colonnes, lignes = palmarès. Parser
// générique : marche pour propriétaires / éleveurs / cravache d'or / étalons /
// chevaux sans connaître leurs colonnes à l'avance. Lève une erreur taguée AUTH
// si on est retombé sur la page de login (cookie expiré).
export function parseFgClassement(html) {
  if (/name="loginfmt"|Sign in to your account|ConvergedSignIn/.test(html)) {
    const e = new Error('non authentifié (redirigé vers le login France Galop)')
    e.code = 'AUTH'
    throw e
  }
  const $ = cheerioLoad(html)
  const table = ($('table.tablesorter').first().length ? $('table.tablesorter') : $('table')).first()
  if (!table.length) throw new Error('aucun tableau de classement trouvé')
  const columns = table.find('thead th').map((_, th) => $(th).text().replace(/\s+/g, ' ').trim()).get()
  const rows = []
  table.find('tbody tr').each((_, tr) => {
    const tds = $(tr).find('td')
    if (!tds.length) return
    // Certaines tables (étalons, chevaux) ont une cellule technique en trop en
    // fin de ligne, sans entête : on cale sur le nombre de colonnes.
    const cells = tds.map((_, td) => $(td).text().replace(/\s+/g, ' ').trim()).get().slice(0, columns.length)
    const href = $(tr).find('a[href]').first().attr('href') || null
    rows.push({ cells, href })
  })
  if (!columns.length || !rows.length) throw new Error('tableau de classement vide')
  return { columns, rows }
}
