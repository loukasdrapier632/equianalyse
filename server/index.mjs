// Serveur EquiAnalyse : proxy PMU + scrapers stats + front statique en prod.
// Conçu pour Render.com : PORT fourni par l'env, ACCESS_TOKEN = lien secret.
import express from 'express'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { load as cheerioLoad } from 'cheerio'
import { balancedJson, parseGenySearch, parseGenyFiche } from './parsers.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const app = express()
const PORT = process.env.PORT || 8787
const PROD = process.env.NODE_ENV === 'production'
const ACCESS_TOKEN = process.env.ACCESS_TOKEN || ''

// --- Lien secret : si ACCESS_TOKEN est défini, exiger ?token=... une fois,
// puis le mémoriser via cookie. En local (token vide) : accès libre.
app.use((req, res, next) => {
  if (!ACCESS_TOKEN) return next()
  const cookie = (req.headers.cookie || '').split(';').map((s) => s.trim())
  const hasCookie = cookie.includes(`ea_token=${ACCESS_TOKEN}`)
  const hasQuery = req.query.token === ACCESS_TOKEN
  if (hasQuery && !hasCookie) {
    res.setHeader('Set-Cookie', `ea_token=${ACCESS_TOKEN}; Path=/; HttpOnly; Max-Age=31536000; SameSite=Lax`)
  }
  if (hasCookie || hasQuery) return next()
  res.status(403).send('Accès refusé — lien invalide.')
})

// --- Outils communs ----------------------------------------------------------

// File d'attente par hôte : 1 requête / seconde max vers PMU.
const queues = new Map()
function throttled(host, fn) {
  const prev = queues.get(host) || Promise.resolve()
  const next = prev
    .catch(() => {})
    .then(() => new Promise((r) => setTimeout(r, 1000)))
    .then(fn)
  queues.set(host, next)
  return next
}

// Cache mémoire TTL (le serveur Render redémarre souvent : cache court).
const memCache = new Map()
function cacheGet(key) {
  const e = memCache.get(key)
  if (!e) return null
  if (Date.now() > e.exp) { memCache.delete(key); return null }
  return e.val
}
function cacheSet(key, val, ttlMs) {
  if (memCache.size > 2000) memCache.clear()
  memCache.set(key, { val, exp: Date.now() + ttlMs })
}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36'

async function fetchUpstream(url, { json = true, ttl = 0, headers = {} } = {}) {
  const key = `up:${url}`
  if (ttl) {
    const hit = cacheGet(key)
    if (hit) return hit
  }
  const host = new URL(url).host
  const res = await throttled(host, () =>
    fetch(url, {
      headers: { 'User-Agent': UA, Accept: json ? 'application/json' : 'text/html,*/*', 'Accept-Language': 'fr-FR,fr;q=0.9', ...headers },
      signal: AbortSignal.timeout(15000),
    })
  )
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status}`)
    err.status = res.status
    throw err
  }
  const body = json ? await res.json() : await res.text()
  if (ttl) cacheSet(key, body, ttl)
  return body
}

// --- Proxy PMU Turfinfo ------------------------------------------------------
const PMU_OFFLINE = 'https://offline.turfinfo.api.pmu.fr/rest/client/7'
const PMU_ONLINE = 'https://online.turfinfo.api.pmu.fr/rest/client/61'

// /api/pmu/offline/<chemin> et /api/pmu/online/<chemin> — passthrough strict.
app.get(/^\/api\/pmu\/(offline|online)\/(.+)$/, async (req, res) => {
  const [, kind, rest] = req.path.match(/^\/api\/pmu\/(offline|online)\/(.+)$/)
  if (!/^[\w\-/.]+$/.test(rest)) return res.status(400).json({ error: 'chemin invalide' })
  const base = kind === 'offline' ? PMU_OFFLINE : PMU_ONLINE
  // Forward de la query (ex: specialisation=INTERNET pour les rapports).
  const qs = req.query.specialisation ? `?specialisation=${encodeURIComponent(req.query.specialisation)}` : ''
  // Résultats/perfs passés = immuables (cache 12h) ; programme du jour = 90s.
  const immutable = /performances-detaillees|rapports-definitifs/.test(rest)
  try {
    const data = await fetchUpstream(`${base}/${rest}${qs}`, { ttl: immutable ? 12 * 3600e3 : 90e3 })
    res.json(data)
  } catch (e) {
    res.status(e.status === 404 ? 404 : 502).json({ error: String(e.message || e) })
  }
})

// --- Scrapers stats externes (tentative RÉELLE, jamais de données inventées) --
// Chaque endpoint renvoie { available:true, ... } ou { available:false, reason }.

function unavailable(res, source, e) {
  res.json({ available: false, source, reason: String(e?.message || e || 'structure non reconnue') })
}

// Turf BZH — scores ELO + prédictions IA par course, extraits du JSON
// window.pageData.tableData embarqué dans les pages pronostics.
function extractTableData(html) {
  const marker = html.indexOf('tableData:')
  if (marker < 0) throw new Error('tableData absent de la page')
  const start = html.indexOf('[', marker)
  if (start < 0) throw new Error('tableData mal formé')
  return balancedJson(html, start)
}

app.get('/api/bzh/course/:date/:rc', async (req, res) => {
  const { date, rc } = req.params
  if (!/^\d{8}$/.test(date) || !/^R\d+C\d+$/.test(rc)) return res.status(400).json({ error: 'paramètres invalides' })
  try {
    const html = await fetchUpstream(`https://www.turf.bzh/pronostics-pmu-${date}-${rc}.html`, { json: false, ttl: 6 * 3600e3 })
    const raw = extractTableData(html)
    const ELO_SEQ = ['elo_one', 'elo_two', 'elo_three', 'elo_four', 'elo_five', 'elo_six', 'elo_seven', 'elo_eight', 'elo_nine', 'elo_ten']
    const personStats = (s) => {
      if (typeof s === 'string') { try { s = JSON.parse(s) } catch { return null } }
      if (!s || typeof s !== 'object') return null
      return {
        nom: s.jockey_name || s.trainer_name || '',
        courses: num(s.races_count),
        victoires: num(s.wins_count),
        places: num(s.places_count),
        // win_rate / place_rate sont des fractions (0..1) -> pourcentage.
        tauxVictoire: s.win_rate != null ? Math.round(Number(s.win_rate) * 1000) / 10 : null,
        tauxPlace: s.place_rate != null ? Math.round(Number(s.place_rate) * 1000) / 10 : null,
      }
    }
    const horses = raw.map((h) => ({
      num: h.numPmu,
      nom: deent(h.nom),
      // ELO à 0 = course sans score calculé : exclu de la courbe.
      eloHistory: ELO_SEQ.map((k) => num(h[k])).filter((x) => x != null && x > 0),
      bestElo: num(h.best_elo),
      worstElo: num(h.worst_elo),
      jockeyStats: personStats(h.jockeyStats),
      trainerStats: personStats(h.trainerStats),
      eloCheval: num(h.pointsCheval),
      eloJockey: num(h.pointsJockey),
      eloEntraineur: num(h.pointsTrainer),
      eloProprio: num(h.pointsOwner),
      eloEleveur: num(h.pointsBreeder),
      noteIA: h.rating ?? null,
      iaGagnant: num(h.Top1IA),
      iaCouple: num(h.Top2IA),
      iaTrio: num(h.Esp_Victoire),
      iaMulti: num(h.top4IA),
      iaQuinte: num(h.top5IA),
      tauxVictoire: num(h.tauxVictoire),
      tauxPlace: num(h.tauxPlace),
      cote: num(h.cote),
      coteBzh: num(h.cote_bzh),
      jockey: deent(h.driver || ''),
      entraineur: deent(h.coach || ''),
      resume: deent(h.summary || ''),
    }))
    if (!horses.length) throw new Error('aucun cheval dans tableData')
    res.json({ available: true, source: 'turf.bzh', fetchedAt: new Date().toISOString(), horses })
  } catch (e) {
    unavailable(res, 'turf.bzh', e)
  }
})

// Décode les entités HTML résiduelles des chaînes turf.bzh.
function deent(s) {
  if (typeof s !== 'string') return s
  return s
    .replace(/&#0?39;/g, "'").replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&eacute;/g, 'é')
}

function num(x) {
  if (x == null || x === '') return null
  const n = Number(String(x).replace(/[^\d.,-]/g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

// TurfOStats — stats entraîneur / jockey / cheval.
app.get('/api/turfostats/:kind/:name', async (req, res) => {
  const { kind, name } = req.params
  if (!['entraineur', 'jockey', 'cheval'].includes(kind)) return res.status(400).json({ error: 'kind invalide' })
  try {
    const url = `https://turfostats.com/${kind}/${encodeURIComponent(name.toLowerCase().replace(/\s+/g, '-'))}`
    const html = await fetchUpstream(url, { json: false, ttl: 24 * 3600e3 })
    const $ = cheerioLoad(html)
    const stats = []
    $('table tr').each((_, tr) => {
      const cells = $(tr).find('td,th').map((_, td) => $(td).text().trim()).get()
      if (cells.length >= 2) stats.push(cells)
    })
    if (!stats.length) throw new Error('aucune stat détectée')
    res.json({ available: true, source: 'turfostats.com', fetchedAt: new Date().toISOString(), stats })
  } catch (e) {
    unavailable(res, 'turfostats.com', e)
  }
})

// TurfData — l'app Angular s'appuie sur une API JSON publique (api.turfdata.fr),
// découverte en inspectant le réseau : /hippodromes et /cordes?path=….
app.get('/api/turfdata/hippodromes', async (req, res) => {
  try {
    const list = await fetchUpstream('https://api.turfdata.fr/hippodromes', { ttl: 12 * 3600e3 })
    if (!Array.isArray(list) || !list.length) throw new Error('liste hippodromes vide')
    res.json({ available: true, source: 'turfdata.fr', fetchedAt: new Date().toISOString(), hippodromes: list })
  } catch (e) {
    unavailable(res, 'turfdata.fr', e)
  }
})

app.get('/api/turfdata/cordes/:path', async (req, res) => {
  const p = req.params.path.toLowerCase()
  if (!/^[a-z0-9-]+$/.test(p)) return res.status(400).json({ error: 'path invalide' })
  try {
    const data = await fetchUpstream(`https://api.turfdata.fr/cordes?path=${encodeURIComponent(p)}`, { ttl: 12 * 3600e3 })
    // Forme attendue : { cordes: [{corde, nbvictoires, gains}], cordespardistance: {S|M|I|T|L: [...]}}
    if (!Array.isArray(data?.cordes)) throw new Error('réponse cordes non reconnue')
    res.json({
      available: true,
      source: 'turfdata.fr',
      fetchedAt: new Date().toISOString(),
      cordes: data.cordes,
      parDistance: data.cordespardistance || {},
    })
  } catch (e) {
    unavailable(res, 'turfdata.fr', e)
  }
})

// --- Geny.com — fiches jockey / entraîneur -------------------------------------
// La recherche (HTML) donne les ids ; les fiches Next.js embarquent identité,
// stats 12 mois et ~100 dernières participations dans le payload flight.
// Sans compte, Geny ne publie pas plus de profondeur : on l'affiche tel quel.
app.get('/api/geny/search', async (req, res) => {
  const q = String(req.query.q || '').trim()
  if (q.length < 2) return res.status(400).json({ error: 'q trop court' })
  try {
    // La recherche Geny est PAGINÉE (&p=2,3…) : un nom recherché par nom de
    // famille peut être noyé en page 2/3 (ex. « Mottier »). On agrège plusieurs
    // pages jusqu'à une page vide (max 4), en dédupliquant par métier+id.
    const enc = encodeURIComponent(q)
    const seen = new Set()
    const results = []
    for (let p = 1; p <= 4; p++) {
      let html
      try {
        html = await fetchUpstream(`https://www.geny.com/recherche?q=${enc}${p > 1 ? `&p=${p}` : ''}`, { json: false, ttl: 24 * 3600e3 })
      } catch { break }
      const page = parseGenySearch(html)
      if (!page.length) break // plus de résultats au-delà
      for (const r of page) {
        const k = `${r.kind}:${r.id}`
        if (!seen.has(k)) { seen.add(k); results.push(r) }
      }
    }
    res.json({ available: true, source: 'geny.com', results })
  } catch (e) {
    unavailable(res, 'geny.com', e)
  }
})

app.get('/api/geny/fiche/:kind/:id', async (req, res) => {
  const { kind, id } = req.params
  if (!['jockey', 'entraineur'].includes(kind) || !/^\d+$/.test(id)) {
    return res.status(400).json({ error: 'paramètres invalides' })
  }
  try {
    const html = await fetchUpstream(`https://www.geny.com/fr/${kind}/${id}`, { json: false, ttl: 3600e3 })
    const fiche = parseGenyFiche(html)
    res.json({ available: true, source: 'geny.com', fetchedAt: new Date().toISOString(), kind, id: Number(id), ...fiche })
  } catch (e) {
    unavailable(res, 'geny.com', e)
  }
})

// Listes complémentaires de l'ancienne fiche jockey (flux JSON public) :
// chevaux montés et entraîneurs associés sur 12 mois.
app.get('/api/geny/jockey/:id/listes', async (req, res) => {
  const { id } = req.params
  if (!/^\d+$/.test(id)) return res.status(400).json({ error: 'id invalide' })
  try {
    const base = `https://www.geny.com/flux-donnees-fiche-jockey?id_jockey=${id}&type=json&type_onglet=`
    const [chevaux, entraineurs, partants] = await Promise.all([
      fetchUpstream(base + 'chevaux', { ttl: 6 * 3600e3 }),
      fetchUpstream(base + 'entraineurs', { ttl: 6 * 3600e3 }),
      fetchUpstream(base + 'partants', { ttl: 3600e3 }),
    ])
    const lc = chevaux?.ResultSet?.lstChevauxPersonne
    const le = entraineurs?.ResultSet?.lstEntraineurs
    const lp = partants?.ResultSet?.lstPartantsPersonne
    if (!Array.isArray(lc) && !Array.isArray(le)) throw new Error('flux Geny vide')
    res.json({ available: true, source: 'geny.com', chevaux: lc || [], entraineurs: le || [], partants: lp || [] })
  } catch (e) {
    unavailable(res, 'geny.com', e)
  }
})

// --- Média : actualités & pronostics presse (Equidia, HTML rendu serveur) ------
// Equidia /actualites couvre l'actu ET les analyses/pronostics presse en français.
// Source fragile par nature (structure de page) : échec -> available:false, masqué côté UI.
app.get('/api/media/equidia', async (req, res) => {
  try {
    const html = await fetchUpstream('https://www.equidia.fr/actualites', { json: false, ttl: 30 * 60e3 })
    const $ = cheerioLoad(html)
    const seen = new Set()
    const articles = []
    $('a[href*="/articles/"]').each((_, a) => {
      const href = $(a).attr('href')
      if (!href || seen.has(href)) return
      const titre = $(a).text().replace(/\s+/g, ' ').trim()
      if (titre.length < 12) return // ignore liens vides / "lire la suite" / pagination
      seen.add(href)
      const $card = $(a).closest('article')
      const img = $card.find('img').first().attr('src') || $(a).find('img').first().attr('src') || ''
      const categorie = ($card.find('[class*="categ"],[class*="tag"]').first().text() || '').replace(/\s+/g, ' ').trim()
      articles.push({
        titre,
        lien: href.startsWith('http') ? href : 'https://www.equidia.fr' + href,
        image: img.startsWith('http') ? img : null,
        categorie: categorie || null,
      })
    })
    if (!articles.length) throw new Error('aucun article détecté (structure de page changée ?)')
    res.json({ available: true, source: 'equidia.fr', fetchedAt: new Date().toISOString(), articles: articles.slice(0, 24) })
  } catch (e) {
    unavailable(res, 'equidia.fr', e)
  }
})

app.get('/api/health', (req, res) => res.json({ ok: true, prod: PROD, at: new Date().toISOString() }))

// --- Front statique (prod) ----------------------------------------------------
if (PROD) {
  const dist = path.join(__dirname, '..', 'dist')
  app.use(express.static(dist))
  app.get('*', (req, res) => res.sendFile(path.join(dist, 'index.html')))
}

app.listen(PORT, () => {
  console.log(`[EquiAnalyse] serveur sur http://localhost:${PORT} (prod=${PROD}, token=${ACCESS_TOKEN ? 'oui' : 'non'})`)
})
