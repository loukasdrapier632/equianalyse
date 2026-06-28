// Parseurs purs des pages Geny (HTML + payload flight Next.js) et helper de
// normalisation des noms (rapprochement PMU ↔ Geny).

// Extrait la valeur JSON ([...] ou {...}) qui commence à `start`, en ignorant
// le contenu des chaînes.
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

// Réassemble le payload React Server Components d'une page Next.js (Geny).
export function nextFlightText(html) {
  const re = /self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g
  let out = ''
  let m
  while ((m = re.exec(html))) {
    try {
      out += JSON.parse('"' + m[1] + '"')
    } catch { /* chunk non décodable, ignoré */ }
  }
  return out
}

// Normalisation des noms : PMU (MAJUSCULES) ↔ Geny (Title Case).
export function normName(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()
}

// --- Recherche personnes (jockey / entraîneur) ---------------------------------
export function parseGenySearch(html) {
  const re =
    /popUp\('fr\/(jockey|entraineur)\/(\d+)'[^>]*>\s*<strong>\s*(Jockey|Entra[iî]neur)\s*-\s*([^<]+?)\s*<\/strong>/g
  const seen = new Set()
  const results = []
  let m
  while ((m = re.exec(html))) {
    const kind = m[1]
    const id = Number(m[2])
    if ((m[3].toLowerCase().startsWith('jockey') ? 'jockey' : 'entraineur') !== kind) continue
    const key = `${kind}:${id}`
    if (seen.has(key)) continue
    seen.add(key)
    results.push({ kind, id, nom: m[4] })
  }
  return results
}

// --- Programme du jour Geny : liens vers les pages partants --------------------
// Liens : /partants-pmu/2026-06-13-compiegne-pmu-prix-des-hamadryades_c1659169
export function parseGenyDay(html) {
  const re = /href="(\/partants-pmu\/(\d{4}-\d{2}-\d{2})-([a-z0-9-]+?)-pmu-([a-z0-9-]+)_c(\d+))"/g
  const out = []
  const seen = new Set()
  let m
  while ((m = re.exec(html))) {
    if (seen.has(m[5])) continue
    seen.add(m[5])
    out.push({ url: m[1], date: m[2], hippoSlug: m[3], prixSlug: m[4], genyCourseId: Number(m[5]) })
  }
  return out
}

// --- Page partants Geny : id Geny de chaque cheval ------------------------------
// doubleFichePopUps('/cheval/slug_cX_hY','/fr/cheval/Y/course/X',...)> Nom</a>
export function parseGenyPartants(html) {
  const re = /doubleFichePopUps\('[^']*','\/fr\/cheval\/(\d+)\/course\/(\d+)'[^)]*\)[^>]*>\s*([^<]+?)\s*</g
  const out = []
  const seen = new Set()
  let m
  while ((m = re.exec(html))) {
    const id = Number(m[1])
    if (seen.has(id)) continue
    seen.add(id)
    out.push({ genyChevalId: id, genyCourseId: Number(m[2]), nom: m[3].trim() })
  }
  return out
}

// --- Fiche cheval Geny (/fr/cheval/:id/course/:cid) -----------------------------
// Le flight embarque l'identité (pere/mere) et les participations passées avec
// terrain, pénétromètre, typeCourse (→ flag 1er handicap) et classe.
export function parseGenyCheval(html, genyCourseId) {
  const flight = nextFlightText(html)

  let cheval = null
  const chIdx = flight.indexOf('"cheval":{')
  if (chIdx >= 0) {
    try {
      const c = balancedJson(flight, flight.indexOf('{', chIdx))
      const nameOf = (v) => (typeof v === 'string' ? v : v?.nom || null)
      cheval = {
        nom: nameOf(c.nom) || c.nom || null,
        pere: nameOf(c.pere),
        mere: nameOf(c.mere),
        pereMere: nameOf(c.pereMere ?? c.perMere ?? c.grandPereMaternel),
        sexe: c.sexe || null,
        age: c.age ?? null,
        proprietaire: nameOf(c.proprietaire),
        eleveur: nameOf(c.eleveur),
      }
    } catch { /* identité absente : non bloquant */ }
  }

  let performances = null
  const pfIdx = flight.indexOf('"performances":[')
  if (pfIdx >= 0) {
    try {
      performances = balancedJson(flight, flight.indexOf('[', pfIdx)).map(normGenyPerfCheval)
    } catch { /* perfs absentes : non bloquant */ }
  }

  // Course du jour si déjà renseignée dans le payload (terrain annoncé).
  let courseDuJour = null
  if (genyCourseId) {
    const cIdx = flight.indexOf(`"course":{"id":${genyCourseId}`)
    if (cIdx >= 0) {
      try {
        const c = balancedJson(flight, flight.indexOf('{', cIdx))
        courseDuJour = {
          terrain: c.typeEtatTerrain || null,
          penetrometre: c.penetrometre ?? null,
          allocation: c.allocations?.total ?? null,
        }
      } catch { /* non bloquant */ }
    }
  }

  if (!cheval && !performances) throw new Error('fiche cheval Geny non reconnue')
  return { cheval, performances: performances || [], courseDuJour }
}

function normGenyPerfCheval(p) {
  const course = p.course || {}
  const reunion = p.reunion || {}
  return {
    date: reunion.dateReunion || null,
    hippodrome: reunion.hippodrome?.nom || reunion.nomReunion || null,
    rang: typeof p.rang === 'number' ? p.rang : null,
    etat: p.etatParticipation || null,
    distance: course.distance ?? null,
    specialite: course.specialite || null,
    discipline: course.discipline || null,
    terrain: course.typeEtatTerrain || null,
    penetrometre: course.penetrometre ?? null,
    surface: course.surface || course.revetement || null,
    classe: course.classe || null,
    typeCourse: course.typeCourse || null,
    nomPrix: course.nomPrix || null,
    partants: course.nombrePartants ?? null,
    allocation: course.allocations?.total ?? null,
    poids: p.poids ?? p.handicapPoids ?? null,
    jockey: p.jockey ? `${p.jockey.prenom || ''} ${p.jockey.nom || ''}`.trim() : null,
    cote: p.cote ?? p.rapportDirect ?? null,
  }
}

// --- Fiche personne Geny (jockey / entraîneur) ----------------------------------
export function parseGenyFichePersonne(html) {
  const flight = nextFlightText(html)

  let identity = null
  const t = html.match(/<title>\s*Profil\s+(.+?)\s+-\s+(Jockey|Entra[iî]neur)/i)
  if (t) identity = { nom: t[1].trim(), metier: t[2] }

  let statistiques = null
  const stIdx = flight.indexOf('"statistiques":{')
  if (stIdx >= 0) {
    try {
      const s = balancedJson(flight, flight.indexOf('{', stIdx))
      const pick = (x) =>
        x && {
          courses: x.nbCourses ?? null,
          victoires: x.nbVictoires ?? null,
          places3: x.nbPlacesDansLes3 ?? null,
          reussiteGagne: x.reussiteGagne ?? null,
          reussitePlace3: x.reussitePlaceDansLes3 ?? null,
        }
      statistiques = { all: pick(s.all), top5: pick(s.top5) }
    } catch { /* stats absentes : non bloquant */ }
  }

  let performances = null
  const pfIdx = flight.indexOf('"performances":[')
  if (pfIdx >= 0) {
    try {
      performances = balancedJson(flight, flight.indexOf('[', pfIdx)).map((p) => {
        const course = p.course || {}
        const reunion = p.reunion || {}
        return {
          date: reunion.dateReunion || null,
          rang: typeof p.rang === 'number' ? p.rang : null,
          etat: p.etatParticipation || null,
          cheval: p.cheval?.nom || null,
          discipline: course.discipline || null,
          specialite: course.specialite || null,
          partants: course.nombrePartants ?? null,
          classe: course.classe || null,
          typeCourse: course.typeCourse || null,
        }
      })
    } catch { /* perfs absentes : non bloquant */ }
  }

  if (!identity && !statistiques && !performances) throw new Error('fiche personne Geny non reconnue')
  return { identity, statistiques, performances: performances || [] }
}
