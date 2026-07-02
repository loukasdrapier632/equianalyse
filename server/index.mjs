// Serveur EquiAnalyse : proxy PMU + scrapers stats + front statique en prod.
// Conçu pour Render.com : PORT fourni par l'env, ACCESS_TOKEN = lien secret.
import express from 'express'
import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { load as cheerioLoad } from 'cheerio'
import { balancedJson, parseGenySearch, parseGenyFiche, turfostatsCourseId, parseTurfostatsCote, parseTurfostatsKeyrace, parseAadConfig, extractAutoPostForm, parseFgClassement } from './parsers.mjs'
import { parseTrackingPdf } from './tracking.mjs'
import { platiaRouter } from './platia/router.mjs'
import { pushConfigured, vapidPublicKey, addSub, removeSub, listSubs, sendWelcome, sendToAll, welcomePayload } from './push.mjs'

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

// File d'attente par hôte : on espace les requêtes sortantes pour ne pas se faire
// blacklister. L'API officielle PMU Turfinfo (offline/online.turfinfo.api.pmu.fr)
// tolère un rythme bien plus soutenu que les pages scrapées (Geny, Equidia,
// turf.bzh, France Galop…) qui peuvent rate-limiter : on pace donc PMU à ~300 ms
// (≈3 req/s) et on garde 1 s de prudence pour tout le reste. C'est le principal
// levier de latence à l'ouverture d'une course (chaîne participants → arrivée →
// enrichissement, toute sérialisée derrière cette file).
const HOST_DELAY = { default: 1000 }
const hostDelay = (host) => (/\.turfinfo\.api\.pmu\.fr$/.test(host) ? 300 : HOST_DELAY.default)

const queues = new Map()
function throttled(host, fn) {
  const prev = queues.get(host) || Promise.resolve()
  const next = prev
    .catch(() => {})
    .then(() => new Promise((r) => setTimeout(r, hostDelay(host))))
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

// --- Replay vidéo Equidia (chaîne 100% publique -> MP4 direct, sans login) ----
// Equidia expose, sans authentification, de quoi reconstituer l'URL jouable d'un
// replay de course (les vidéos PMU sont libres). Chaîne en 3 temps :
//   1. /courses/{iso}/R/C            -> video_course_nom (ex "20260617_..._00000HR")
//   2. /videos-store/player/{nom}    -> video_url (URL Hexaglobe SIGNÉE, ~24 h) + thumbnail
//   3. GET video_url                 -> { mp4:{240..720}, hls, master } (CDN vide.io)
// On renvoie un MP4 direct -> le front le joue dans un <video autoplay>, donc la
// vidéo démarre seule. L'URL signée expire (~24 h) : on ne cache que brièvement.
const EQ_API = 'https://api.equidia.fr/api/public'
const EQ_HDRS = { Referer: 'https://www.equidia.fr/', Origin: 'https://www.equidia.fr' }
app.get('/api/replay/:date/:R/:C', async (req, res) => {
  const { date, R, C } = req.params
  if (!/^\d{8}$/.test(date) || !/^\d{1,2}$/.test(R) || !/^\d{1,2}$/.test(C)) {
    return res.status(400).json({ available: false, error: 'paramètres invalides' })
  }
  const ck = `replay:${date}:${R}:${C}`
  const hit = cacheGet(ck)
  if (hit) return res.json(hit)
  const iso = `${date.slice(4)}-${date.slice(2, 4)}-${date.slice(0, 2)}`
  try {
    // nom de la vidéo (stable une fois la course courue) -> cache long
    const course = await fetchUpstream(`${EQ_API}/courses/${iso}/R${R}/C${C}`, { ttl: 6 * 3600e3, headers: EQ_HDRS })
    const nom = course?.video_course_nom
    if (!nom) return res.status(404).json({ available: false, reason: 'replay indisponible' })
    // URL signée + flux : on NE cache PAS (signature à durée de vie limitée)
    const player = await fetchUpstream(`${EQ_API}/videos-store/player/${encodeURIComponent(nom)}`, { headers: EQ_HDRS })
    if (!player?.video_url) return res.status(404).json({ available: false, reason: 'lecteur indisponible' })
    const streams = await fetchUpstream(player.video_url, { headers: EQ_HDRS })
    const mp4 = streams?.mp4 || {}
    // Meilleure qualité MP4 dispo, repli HLS/master sinon.
    const src = ['720', '540', '480', '360', '240'].map((q) => mp4[q]).find(Boolean) || streams?.master || streams?.hls || null
    if (!src) return res.status(404).json({ available: false, reason: 'flux introuvable' })
    const out = { available: true, src, mp4, hls: streams?.hls || null, poster: player.thumbnail || null, duree: course.video_course_duree_video || null }
    cacheSet(ck, out, 20 * 60e3) // 20 min (bien en deçà de l'expiration de la signature)
    res.json(out)
  } catch (e) {
    res.status(e.status === 404 ? 404 : 502).json({ available: false, error: String(e.message || e) })
  }
})

// --- Engagements à venir : index "nom de cheval -> ses courses du jour" --------
// PMU ne donne pas les partants dans le programme : on scanne chaque course (1 req
// throttlée + cachée 6h par course, donc une 2e tentative après timeout est rapide).
// Lourd la 1re fois -> appelé À LA DEMANDE par le client, un jour à la fois.
const hippoLbl = (h) => (typeof h === 'string' ? h : (h?.libelleCourt || h?.libelle || h?.libelleLong || ''))

app.get('/api/engagements/:date', async (req, res) => {
  const { date } = req.params
  if (!/^\d{8}$/.test(date)) return res.status(400).json({ error: 'date invalide' })
  const key = `engag:${date}`
  let full = cacheGet(key)
  if (!full) {
    try {
      const prog = await fetchUpstream(`${PMU_OFFLINE}/programme/${date}`, { ttl: 90e3 })
      const reunions = prog?.programme?.reunions || []
      const index = {}
      for (const r of reunions) {
        const hippo = hippoLbl(r.hippodrome)
        for (const c of (r.courses || [])) {
          let parts
          try {
            const pData = await fetchUpstream(
              `${PMU_OFFLINE}/programme/${date}/R${r.numOfficiel}/C${c.numOrdre}/participants`,
              { ttl: 6 * 3600e3 }
            )
            parts = pData?.participants || []
          } catch { continue }
          const ctx = {
            R: r.numOfficiel, C: c.numOrdre, hippodrome: hippo,
            heure: c.heureDepart || null, discipline: c.specialite || c.discipline || '',
            libelle: c.libelle || '', partants: parts.length,
            statut: c.statut || '', // statut course PMU (ex. ARRIVEE_DEFINITIVE) pour le libellé d'état
          }
          for (const p of parts) {
            const nom = (p.nom || '').toUpperCase().trim()
            if (!nom) continue
            // On enrichit avec les infos du partant (numéro, casaque, jockey, entraîneur)
            // pour que le panneau « suivis » affiche une carte complète sans re-fetch.
            ;(index[nom] ||= []).push({
              ...ctx,
              num: p.numPmu ?? p.numero ?? null,
              jockey: p.driver || p.jockey || '',
              entraineur: p.entraineur || '',
              casaque: p.urlCasaque || '',
              nonPartant: p.statut === 'NON_PARTANT',
            })
          }
        }
      }
      full = { date, index, builtAt: Date.now() }
      cacheSet(key, full, 6 * 3600e3)
    } catch (e) {
      return res.status(502).json({ error: String(e.message || e) })
    }
  }
  // Filtre optionnel ?names=NOM1,NOM2 pour ne renvoyer que les chevaux suivis.
  if (req.query.names) {
    const want = new Set(String(req.query.names).split(',').map((s) => s.toUpperCase().trim()).filter(Boolean))
    const index = {}
    for (const nom of want) if (full.index[nom]) index[nom] = full.index[nom]
    return res.json({ date, index, builtAt: full.builtAt })
  }
  res.json(full)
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

// Equidia — notes « Avant course » par cheval (champ analysis_horse) + note et
// cote du journaliste, extraites du HTML SSR de la page course. Le numéro de
// réunion/course Equidia == PMU (vérifié) ; ne couvre que les courses
// éditorialisées (surtout françaises). Le <title> sert de garde-fou hippodrome.
app.get('/api/equidia/notes/:date/:R/:C', async (req, res) => {
  const { date, R, C } = req.params // date = ISO AAAA-MM-JJ
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d+$/.test(R) || !/^\d+$/.test(C)) {
    return res.status(400).json({ error: 'paramètres invalides' })
  }
  const dec = (s) => { try { return JSON.parse(`"${s}"`) } catch { return s } }
  try {
    const html = await fetchUpstream(`https://www.equidia.fr/courses/${date}/R${R}/C${C}`, { json: false, ttl: 30 * 60e3 })
    const notes = {}
    for (const m of html.matchAll(/"num_partant":(\d+),"analysis_horse":"((?:[^"\\]|\\.)*)"/g)) {
      const num = Number(m[1]); const note = dec(m[2]).trim()
      if (note) notes[num] = { num, note }
    }
    for (const m of html.matchAll(/"note_numerique":(-?\d+|null),"cote_journaliste":(-?\d+|null),"num_partant":(\d+)/g)) {
      const num = Number(m[3])
      // La note/cote du journaliste vaut même sans texte d'analyse (signal
      // « sous-coté » côté front) : on crée l'entrée si elle manque.
      if (!notes[num]) notes[num] = { num }
      notes[num].noteEquidia = m[1] === 'null' ? null : Number(m[1])
      notes[num].coteJournaliste = m[2] === 'null' ? null : Number(m[2])
    }
    const list = Object.values(notes)
    if (!list.length) throw new Error('aucune note avant-course publiée pour cette course')
    const title = (html.match(/<title>([^<]+)<\/title>/i) || [, ''])[1]
    const presM = html.match(/"presentation":"((?:[^"\\]|\\.)*)"/)
    res.json({
      available: true, source: 'equidia.fr', fetchedAt: new Date().toISOString(),
      hippodrome: (title.split(' - ')[1] || '').trim(),
      presentation: presM ? dec(presM[1]).trim() : '',
      notes: list,
    })
  } catch (e) {
    unavailable(res, 'equidia.fr', e)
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

// Traduction EN -> FR via l'endpoint public gratuit de Google Traduction
// (translate_a/single, sans clé). Best-effort : renvoie null en cas d'échec,
// l'appelant retombe alors sur le texte original. Résultat caché 24 h.
async function translateToFr(text) {
  const clean = String(text || '').trim()
  if (!clean) return null
  const key = `tr:fr:${clean}`
  const hit = cacheGet(key)
  if (hit !== null && hit !== undefined) return hit
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=fr&dt=t&q=${encodeURIComponent(clean)}`
    const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) })
    if (!res.ok) throw new Error('HTTP ' + res.status)
    const j = await res.json()
    const out = (j?.[0] || []).map((seg) => seg[0]).join('').trim() || null
    if (out) cacheSet(key, out, 24 * 3600e3)
    return out
  } catch {
    return null
  }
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

// --- TurfOStats COURSE (galop, compte requis) -------------------------------
// Les données (Prono IA, indice Keyrace, cote estimée ePMU) sont verrouillées
// pour les visiteurs : on se connecte avec un compte (env TURFOSTATS_USER/PASS),
// on garde le cookie de session en mémoire et on le renouvelle à l'expiration.
const TO_BASE = 'https://www.turfostats.com'
const TO_USER = process.env.TURFOSTATS_USER || ''
const TO_PASS = process.env.TURFOSTATS_PASS || ''
let toCookie = null
let toCookieAt = 0

async function turfostatsLogin() {
  if (!TO_USER || !TO_PASS) throw new Error('compte TurfOStats non configuré (TURFOSTATS_USER/PASS)')
  const body = new URLSearchParams({ identifiant: TO_USER, pass: TO_PASS, stay_connected: '1' }).toString()
  const res = await throttled('www.turfostats.com', () =>
    fetch(`${TO_BASE}/elements/connection_post.php`, {
      method: 'POST', redirect: 'manual',
      headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded', Referer: `${TO_BASE}/index.php` },
      body, signal: AbortSignal.timeout(15000),
    })
  )
  const sc = res.headers.getSetCookie ? res.headers.getSetCookie() : [res.headers.get('set-cookie')].filter(Boolean)
  const cookie = sc.map((c) => c.split(';')[0]).filter((c) => /^\w+=.+/.test(c)).join('; ')
  if (!/PHPSESSID=/.test(cookie)) throw new Error('login TurfOStats refusé (vérifier identifiants)')
  toCookie = cookie
  toCookieAt = Date.now()
  return cookie
}

// GET TurfOStats authentifié, avec re-login auto si la session a expiré.
async function turfostatsGet(pathQs) {
  if (!toCookie || Date.now() - toCookieAt > 25 * 60e3) await turfostatsLogin()
  const url = `${TO_BASE}/${pathQs}`
  const once = () => throttled('www.turfostats.com', () =>
    fetch(url, { headers: { 'User-Agent': UA, Cookie: toCookie, 'Accept-Language': 'fr-FR,fr;q=0.9' }, signal: AbortSignal.timeout(15000) }).then((r) => r.text())
  )
  let html = await once()
  if (!/Se Déconnecter|Mon Compte/i.test(html)) { // session perdue → on relogue une fois
    await turfostatsLogin()
    html = await once()
  }
  return html
}

function parseTurfostatsCourse(html) {
  const $ = cheerioLoad(html)
  const T = (el) => $(el).text().replace(/\s+/g, ' ').trim()
  const entete = $('.partants_entete').map((_, el) => T(el)).get()
  const nCol = entete.length
  const col = (re) => entete.findIndex((h) => re.test(h))
  const iKey = col(/KeyR/i), iPmu = col(/^PMU/i), iEpmu = col(/ePMU/i), iChev = col(/Cheval/i)
  const cells = $('.ligne_partant').map((_, el) => el).get()
  const partants = []
  for (let p = 0; nCol > 0 && (p + 1) * nCol <= cells.length; p++) {
    const row = cells.slice(p * nCol, p * nCol + nCol)
    const num = parseInt(T(row[0]), 10)
    if (!num) continue
    partants.push({
      num,
      nom: iChev >= 0 ? T(row[iChev]).split('(')[0].trim() : '',
      keyrace: iKey >= 0 ? parseTurfostatsKeyrace(T(row[iKey])) : null,
      cotePmu: iPmu >= 0 ? parseTurfostatsCote(T(row[iPmu])) : null,
      coteEpmu: iEpmu >= 0 ? parseTurfostatsCote(T(row[iEpmu])) : null,
    })
  }
  const pronoIA = $('.prono-row').map((_, el) => {
    const mm = T(el).match(/^(\d+)\s*(.+)$/)
    return mm ? { num: parseInt(mm[1], 10), nom: mm[2].trim() } : null
  }).get().filter(Boolean)
  const calcAt = ($('body').text().replace(/\s+/g, ' ').match(/calcul[^:]*:\s*([\d/]+\s*à\s*[\dhmns:]+)/i) || [])[1] || null
  return { pronoIA, partants, calcAt }
}

// /api/turfostats/course?date=AAAA-MM-JJ&hippodrome=Compiègne&c=2
app.get('/api/turfostats/course', async (req, res) => {
  const { date, hippodrome, c } = req.query
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || !hippodrome || !c) {
    return res.status(400).json({ error: 'paramètres date(AAAA-MM-JJ)/hippodrome/c requis' })
  }
  if (!TO_USER || !TO_PASS) return unavailable(res, 'turfostats.com', new Error('compte TurfOStats non configuré'))
  const cacheKey = `tos-course:${date}:${hippodrome.toLowerCase()}:${c}`
  const hit = cacheGet(cacheKey)
  if (hit) return res.json(hit)
  try {
    const programme = await turfostatsGet(`programme.php?date=${date}`)
    const id = turfostatsCourseId(programme, hippodrome, c)
    if (!id) throw new Error('course absente du programme galop TurfOStats')
    const data = parseTurfostatsCourse(await turfostatsGet(`programme.php?id_course=${id}`))
    if (!data.partants.length && !data.pronoIA.length) throw new Error('aucune donnée déverrouillée')
    const out = { available: true, source: 'turfostats.com', idCourse: id, fetchedAt: new Date().toISOString(), ...data }
    cacheSet(cacheKey, out, 10 * 60e3)
    res.json(out)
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
        source: 'Equidia',
      })
    })
    if (!articles.length) throw new Error('aucun article détecté (structure de page changée ?)')
    res.json({ available: true, source: 'equidia.fr', fetchedAt: new Date().toISOString(), articles: articles.slice(0, 24) })
  } catch (e) {
    unavailable(res, 'equidia.fr', e)
  }
})

// Paris-Turf /actualites (HTML rendu serveur, pas de Cloudflare). Les liens
// d'article portent `data-testid="articleLink"` ; la catégorie = segment d'URL.
// Pas d'image exploitable côté serveur (lazy-load JS) -> cartes texte.
app.get('/api/media/paris-turf', async (req, res) => {
  try {
    const html = await fetchUpstream('https://www.paris-turf.com/actualites', { json: false, ttl: 30 * 60e3 })
    const $ = cheerioLoad(html)
    const seen = new Set()
    const articles = []
    $('a[data-testid="articleLink"]').each((_, a) => {
      const $a = $(a)
      const href = $a.attr('href') || ''
      // Carte = <h3 class="…title"> ; lien simple = texte direct de l'ancre.
      const titre = ($a.find('h3').first().text() || $a.text()).replace(/\s+/g, ' ').trim()
      if (!href || titre.length < 12 || seen.has(href)) return
      seen.add(href)
      // Catégorie : les <p> du categoryWrapper (« France » + « Galop »), sinon segment d'URL.
      const cats = $a.find('[class*=categoryWrapper] p').map((_, p) => $(p).text().trim()).get().filter(Boolean)
      let cat = cats.join(' ')
      if (!cat) {
        const seg = href.split('/').filter(Boolean)
        cat = seg[1] && seg[1] !== 'actualites' ? seg[1].replace(/-/g, ' ') : ''
        if (cat) cat = cat.charAt(0).toUpperCase() + cat.slice(1)
      }
      articles.push({
        titre,
        lien: href.startsWith('http') ? href : 'https://www.paris-turf.com' + href,
        image: null,
        categorie: cat || null,
        source: 'Paris-Turf',
      })
    })
    if (!articles.length) throw new Error('aucun article détecté (structure de page changée ?)')
    res.json({ available: true, source: 'paris-turf.com', fetchedAt: new Date().toISOString(), articles: articles.slice(0, 24) })
  } catch (e) {
    unavailable(res, 'paris-turf.com', e)
  }
})

// At The Races /news (anglais). Liens `/news/AAAA/Mois/JJ/slug`, images relatives.
app.get('/api/media/attheraces', async (req, res) => {
  try {
    const html = await fetchUpstream('https://www.attheraces.com/news', { json: false, ttl: 30 * 60e3 })
    const $ = cheerioLoad(html)
    const seen = new Set()
    const articles = []
    $('a[href*="/news/"]').each((_, a) => {
      const href = $(a).attr('href') || ''
      if (!/\/news\/\d{4}\//.test(href)) return
      const titre = $(a).text().replace(/\s+/g, ' ').trim()
      if (titre.length < 12 || seen.has(href)) return
      seen.add(href)
      let img = $(a).find('img').first().attr('src') || $(a).closest('div,article,li').find('img').first().attr('src') || ''
      if (img && !img.startsWith('http')) img = 'https://www.attheraces.com' + img
      articles.push({
        titre,
        lien: href.startsWith('http') ? href : 'https://www.attheraces.com' + href,
        image: img || null,
        categorie: 'International',
        source: 'At The Races',
      })
    })
    if (!articles.length) throw new Error('aucun article détecté (structure de page changée ?)')
    const top = articles.slice(0, 24)
    // Traduction automatique EN -> FR des titres (best-effort, cache 24 h).
    await Promise.all(top.map(async (a) => {
      const fr = await translateToFr(a.titre)
      if (fr && fr !== a.titre) { a.titreOrig = a.titre; a.titre = fr; a.translated = true }
    }))
    res.json({ available: true, source: 'attheraces.com', fetchedAt: new Date().toISOString(), articles: top })
  } catch (e) {
    unavailable(res, 'attheraces.com', e)
  }
})

// --- Rapport de Tracking France Galop (sectionnels McLloyd, PDF) -------------
// Le PDF officiel est à URL prévisible sur le host d'assets FG. On le proxifie
// (même origine -> intégrable en iframe sans souci de referer/CORS) après
// validation stricte des paramètres (pas de proxy ouvert). Le flag PMU
// `courseTrackee` étant peu fiable, la dispo se déduit en testant l'URL.
// Paramètres : d=AAAAMMJJ, code=hippodrome 3 car (codeHippodrome PMU), c=n° course.
const FG_TRACKING = 'https://www7.france-galop.com/Casaques/Tracking'
app.get('/api/tracking', async (req, res) => {
  const d = String(req.query.d || '')
  const code = String(req.query.code || '').toUpperCase()
  const c = String(req.query.c || '')
  if (!/^\d{8}$/.test(d) || !/^[A-Z0-9]{3}$/.test(code) || !/^\d{1,2}$/.test(c)) {
    return res.status(400).json({ error: 'paramètres invalides' })
  }
  const file = `${d}${code}${c.padStart(2, '0')}_last_times_fr.pdf`
  const url = `${FG_TRACKING}/${file}`
  // Mode "check" : le PDF existe-t-il ? (cache 6 h, courses passées immuables)
  if (req.query.check) {
    const ck = `trk:${file}`
    const hit = cacheGet(ck)
    if (hit != null) return res.json({ available: hit, file })
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(12000) })
      const ok = r.ok && /application\/pdf/.test(r.headers.get('content-type') || '')
      try { await r.body?.cancel() } catch { /* ignore */ }
      cacheSet(ck, ok, 6 * 3600e3)
      return res.json({ available: ok, file })
    } catch {
      return res.json({ available: false, file })
    }
  }
  // Mode proxy : on stream le PDF inline.
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) })
    if (!r.ok || !/application\/pdf/.test(r.headers.get('content-type') || '')) return res.status(404).end()
    const buf = Buffer.from(await r.arrayBuffer())
    res.setHeader('Content-Type', 'application/pdf')
    res.setHeader('Content-Disposition', `inline; filename="${file}"`)
    res.setHeader('Cache-Control', 'public, max-age=86400')
    res.end(buf)
  } catch {
    res.status(502).end()
  }
})

// --- Tracking exploité : sectionnels McLloyd parsés en JSON ------------------
// On télécharge le même PDF que /api/tracking puis on le PARSE (server/tracking.mjs,
// via pdfjs) pour renvoyer un tableau structuré : vitesse de fin (dernier 600m),
// vitesse max, et le flag « à racheter » (a fini bien plus fort que son rang).
// Cache 6 h (course passée = données immuables). Mêmes params que /api/tracking.
app.get('/api/tracking/data', async (req, res) => {
  const d = String(req.query.d || '')
  const code = String(req.query.code || '').toUpperCase()
  const c = String(req.query.c || '')
  if (!/^\d{8}$/.test(d) || !/^[A-Z0-9]{3}$/.test(code) || !/^\d{1,2}$/.test(c)) {
    return res.status(400).json({ error: 'paramètres invalides' })
  }
  const file = `${d}${code}${c.padStart(2, '0')}_last_times_fr.pdf`
  const ck = `trkdata:${file}`
  const hit = cacheGet(ck)
  if (hit != null) return res.json(hit)
  try {
    const r = await fetch(`${FG_TRACKING}/${file}`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) })
    if (!r.ok || !/application\/pdf/.test(r.headers.get('content-type') || '')) {
      const miss = { available: false }
      cacheSet(ck, miss, 6 * 3600e3)
      return res.json(miss)
    }
    const buf = Buffer.from(await r.arrayBuffer())
    const parsed = await parseTrackingPdf(buf)
    cacheSet(ck, parsed, 6 * 3600e3)
    res.json(parsed)
  } catch (e) {
    res.status(502).json({ available: false, error: String(e?.message || e) })
  }
})

// --- France Galop : classements « Hommes & Chevaux » -------------------------
// Les pages /fr/hommes-chevaux/* sont derrière le login Entra/AAD du tenant FG.
// VOIE RETENUE : réutilisation d'un cookie de session Drupal (SSESS…) copié
// depuis un navigateur connecté (env FG_COOKIE), à rafraîchir à l'expiration.
// L'auto-login Microsoft (fgLogin ci-dessous) reste implémenté en repli mais
// est inatteignable en pratique (domaine MS verrouillé, rebond silencieux) :
// il n'est tenté que si FG_COOKIE est absent.
const FG_BASE = 'https://www.france-galop.com'
const FG_USER = process.env.FG_USER || ''
const FG_PASS = process.env.FG_PASS || ''
// Cookie de session Drupal (SSESS…) copié depuis un navigateur connecté. Voie
// recommandée : l'auto-login Microsoft est inatteignable côté serveur (domaine
// verrouillé). À rafraîchir quand la session expire (~quelques semaines).
const FG_COOKIE = process.env.FG_COOKIE || ''
const FG_CONFIGURED = !!FG_COOKIE || (!!FG_USER && !!FG_PASS)
const FG_TYPES = ['proprietaires', 'eleveurs', 'cravache-d-or-jockeys', 'etalons', 'chevaux']
let fgJar = null      // cookie jar (Map host -> Map name->value) de la dernière session
let fgCookieAt = 0

// Cookie jar conscient du domaine : le flux traverse francegalopext.ciamlogin.com
// (Microsoft) puis www.france-galop.com (Drupal), qui n'ont pas les mêmes cookies.
function jarSet(jar, resHost, setCookies) {
  for (const sc of setCookies || []) {
    const parts = sc.split(';')
    const eq = parts[0].indexOf('=')
    if (eq < 0) continue
    const name = parts[0].slice(0, eq).trim()
    const value = parts[0].slice(eq + 1).trim()
    let domain = resHost
    for (const p of parts.slice(1)) {
      const [k, v] = p.split('=')
      if (k.trim().toLowerCase() === 'domain' && v) domain = v.trim().replace(/^\./, '')
    }
    if (!jar.has(domain)) jar.set(domain, new Map())
    if (!value || value.toLowerCase() === 'deleted') jar.get(domain).delete(name)
    else jar.get(domain).set(name, value)
  }
}
function jarHeader(jar, reqHost) {
  const out = []
  for (const [domain, cookies] of jar) {
    if (reqHost === domain || reqHost.endsWith('.' + domain)) {
      for (const [n, v] of cookies) out.push(`${n}=${v}`)
    }
  }
  return out.join('; ')
}

// fetch suivant les redirections À LA MAIN pour accumuler les cookies à chaque
// hop (Node fetch n'a pas de cookie jar). Renvoie { status, url, text }.
async function fgFetch(startUrl, jar, { method = 'GET', body, referer, headers = {}, contentType } = {}, maxRedirect = 12) {
  let url = startUrl, m = method, b = body, ct = contentType || (body ? 'application/x-www-form-urlencoded' : null)
  for (let i = 0; i <= maxRedirect; i++) {
    const host = new URL(url).host
    const res = await throttled(host, () => fetch(url, {
      method: m, body: b, redirect: 'manual',
      headers: {
        'User-Agent': UA, 'Accept-Language': 'fr-FR,fr;q=0.9',
        Accept: 'text/html,application/xhtml+xml,*/*',
        ...(b && ct ? { 'Content-Type': ct } : {}),
        ...(referer && i === 0 ? { Referer: referer } : {}),
        ...(i === 0 ? headers : {}),
        Cookie: jarHeader(jar, host),
      },
      signal: AbortSignal.timeout(20000),
    }))
    jarSet(jar, host, res.headers.getSetCookie?.() || [])
    const loc = res.headers.get('location')
    if (res.status >= 300 && res.status < 400 && loc) {
      url = new URL(loc, url).toString()
      m = 'GET'; b = undefined; ct = null // une redirection repasse en GET sans corps
      continue
    }
    return { status: res.status, url, text: await res.text(), requestId: res.headers.get('x-ms-request-id') }
  }
  throw new Error('trop de redirections (login FG)')
}

function fgSessionCookie(jar) {
  for (const host of ['www.france-galop.com', 'france-galop.com']) {
    const c = jar.get(host)
    if (c) for (const [n] of c) if (/^SSESS/i.test(n)) return jar
  }
  return null
}

// Soumet les identifiants à la page de login Microsoft (ConvergedSignIn).
// Étape OBLIGATOIRE en amont : POST GetCredentialType, qui rafraîchit le
// flowToken — sans lui AAD rejette le POST mot de passe par un « sso_reload ».
async function fgSubmitCredentials(jar, pageUrl, cfg) {
  let flowToken = cfg.sFT
  if (cfg.urlGetCredentialType) {
    try {
      const gct = await fgFetch(cfg.urlGetCredentialType, jar, {
        method: 'POST',
        contentType: 'application/json; charset=UTF-8',
        body: JSON.stringify({
          username: FG_USER, isOtherIdpSupported: true, checkPhones: false,
          isRemoteNGCSupported: true, isCookieBannerShown: false, isFidoSupported: true,
          originalRequest: cfg.sCtx, country: 'FR', forceotclogin: false,
          isExternalFederationDisallowed: false, isRemoteConnectSupported: false,
          federationFlags: 0, isSignup: false, flowToken: cfg.sFT,
        }),
        headers: {
          Accept: 'application/json',
          ...(cfg.apiCanary ? { canary: cfg.apiCanary } : {}),
          ...(cfg.correlationId ? { 'client-request-id': cfg.correlationId } : {}),
          ...(cfg.sessionId ? { hpgrequestid: cfg.sessionId } : {}),
          hpgact: '0', hpgid: '0',
        },
      })
      const j = JSON.parse(gct.text)
      if (j.FlowToken) flowToken = j.FlowToken
    } catch { /* best-effort : on tente quand même le POST identifiants */ }
  }
  const form = {
    i13: '0', login: FG_USER, loginfmt: FG_USER, type: '11', LoginOptions: '3',
    lrt: '', lrtPartition: '', hisRegion: '', hisScaleUnit: '', passwd: FG_PASS,
    ps: '2', psRNGCDefaultType: '', psRNGCEntropy: '', psRNGCSLK: '',
    canary: cfg.canary, ctx: cfg.sCtx, hpgrequestid: cfg.sessionId || '',
    flowToken, [cfg.sFTName]: flowToken, PPSX: '', NewUser: '1', FoundMSAs: '',
    fspost: '0', i21: '0', CookieDisclosure: '0', IsFidoSupported: '1',
    isSignupPost: '0', i19: '15000',
  }
  return fgFetch(new URL(cfg.urlPost, pageUrl).toString(), jar,
    { method: 'POST', body: new URLSearchParams(form).toString(), referer: pageUrl,
      headers: { Origin: 'https://francegalopext.ciamlogin.com', 'Sec-Fetch-Site': 'same-origin', 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Dest': 'document', 'Upgrade-Insecure-Requests': '1' } })
}

async function fgLogin() {
  if (!FG_USER || !FG_PASS) throw new Error('compte France Galop non configuré (FG_USER/FG_PASS)')
  const jar = new Map()
  // 1) Démarrer DEPUIS france-galop : la page protégée pose le cookie d'état OIDC
  //    puis 302 vers le login Microsoft (sinon le callback rejette le state).
  let step = await fgFetch(`${FG_BASE}/fr/hommes-chevaux/proprietaires`, jar)
  let postedCreds = false
  for (let i = 0; i < 8; i++) {
    if (fgSessionCookie(jar)) break // déjà authentifié
    const auto = extractAutoPostForm(step.text)
    if (auto && /france-galop\.com/.test(new URL(auto.action, step.url).host)) {
      // Formulaire final : renvoyer le code à france-galop -> pose le cookie SSESS.
      step = await fgFetch(new URL(auto.action, step.url).toString(), jar,
        { method: 'POST', body: new URLSearchParams(auto.fields).toString(), referer: step.url })
      continue
    }
    const cfg = parseAadConfig(step.text)
    // Page intermédiaire de convergence SSO (« Redirection », sso_reload) : pas
    // de jeton de flux, juste une URL à recharger. /authorize accepte GET ; les
    // autres (ex. /login&sso_reload après auth) n'acceptent que POST (sinon
    // AADSTS900561). On POST alors la continuation (cookies d'auth déjà en jar).
    if (!cfg.sFT && cfg.urlPost) {
      const iurl = new URL(cfg.urlPost, step.url)
      if (/\/authorize$/i.test(iurl.pathname)) {
        step = await fgFetch(iurl.toString(), jar, { referer: step.url })
      } else {
        const f = { LoginOptions: '1' }
        if (cfg.sCtx) f.ctx = cfg.sCtx
        if (cfg.canary) f.canary = cfg.canary
        step = await fgFetch(iurl.toString(), jar, { method: 'POST', body: new URLSearchParams(f).toString(), referer: step.url })
      }
      continue
    }
    if (!cfg.sFT || !cfg.urlPost) throw new Error('étape login FG non reconnue (structure Microsoft changée ?)')
    // On pilote selon le chemin du POST (le champ loginfmt n'apparaît pas dans le
    // HTML brut, rendu par JS). /login = identifiants, /kmsi = « rester connecté ».
    const postUrl = new URL(cfg.urlPost, step.url)
    const postPath = postUrl.pathname.toLowerCase()
    if (!postedCreds && postPath.endsWith('/login')) {
      step = await fgSubmitCredentials(jar, step.url, cfg)
      postedCreds = true
      continue
    }
    if (postedCreds && postPath.endsWith('/login')) {
      // Revenu sur /login après envoi des identifiants -> rejet (code Microsoft).
      throw new Error(`login FG refusé (identifiants invalides ? code ${cfg.sErrorCode || '?'})`)
    }
    // Écran « Rester connecté ? » (KMSI) ou continuation.
    const form = { LoginOptions: '1', [cfg.sFTName]: cfg.sFT, flowToken: cfg.sFT, ctx: cfg.sCtx, canary: cfg.canary }
    step = await fgFetch(postUrl.toString(), jar, { method: 'POST', body: new URLSearchParams(form).toString(), referer: step.url })
  }
  if (!fgSessionCookie(jar)) throw new Error('login FG : cookie de session non obtenu (identifiants ? 2FA ?)')
  fgJar = jar
  fgCookieAt = Date.now()
  return jar
}

// GET authentifié d'une page FG. Voie cookie (recommandée) : on réutilise le
// cookie de session fourni. Voie login auto : best-effort (peu fiable).
async function fgGetPage(pathQs) {
  if (FG_COOKIE) {
    const r = await fetch(`${FG_BASE}${pathQs}`, {
      headers: { 'User-Agent': UA, 'Accept-Language': 'fr-FR,fr;q=0.9', Cookie: FG_COOKIE },
      redirect: 'manual', signal: AbortSignal.timeout(20000),
    })
    if (r.status >= 300 && r.status < 400) {
      const e = new Error('cookie France Galop expiré — reconnecte-toi et recopie FG_COOKIE'); e.code = 'AUTH'; throw e
    }
    return await r.text()
  }
  if (!fgJar || Date.now() - fgCookieAt > 30 * 60e3) await fgLogin()
  const once = () => fgFetch(`${FG_BASE}${pathQs}`, fgJar)
  let r = await once()
  if (/name="loginfmt"|ConvergedSignIn/.test(r.text) || !/<table/i.test(r.text)) {
    await fgLogin() // session perdue -> on relogue une fois
    r = await once()
  }
  return r.text
}

// /api/fg/classement/:type?annee=2026 — palmarès Hommes & Chevaux.
app.get('/api/fg/classement/:type', async (req, res) => {
  const { type } = req.params
  if (!FG_TYPES.includes(type)) return res.status(400).json({ error: 'type invalide' })
  if (!FG_CONFIGURED) return unavailable(res, 'france-galop.com', new Error('France Galop non configuré (FG_COOKIE)'))
  const annee = /^\d{4}$/.test(req.query.annee || '') ? req.query.annee : ''
  const cacheKey = `fg-clt:${type}:${annee || 'def'}`
  const hit = cacheGet(cacheKey)
  if (hit) return res.json(hit)
  try {
    const html = await fgGetPage(`/fr/hommes-chevaux/${type}${annee ? `?annee=${annee}` : ''}`)
    const { columns, rows } = parseFgClassement(html)
    const out = { available: true, source: 'france-galop.com', fetchedAt: new Date().toISOString(), type, annee: annee || null, columns, rows }
    cacheSet(cacheKey, out, 6 * 3600e3) // les classements bougent au plus une fois/jour
    res.json(out)
  } catch (e) {
    unavailable(res, 'france-galop.com', e)
  }
})

// --- France Galop : engagements à venir d'un cheval --------------------------
// La fiche cheval FG (/fr/cheval/{id}) embarque le tableau « Engagements » rendu
// côté serveur (engagements DÉCLARÉS à l'avance : statut VALABLE/PARTANT/FORFAIT…,
// dates de clôture, monte). On retrouve l'id chiffré du cheval via la recherche
// AJAX du site, puis on parse le tableau. Galop uniquement (FG ne couvre pas le trot).
const fgDeent = (s) => String(s || '')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&apos;/g, "'").replace(/&amp;/g, '&').replace(/&euro;/g, '€')
  .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
  .replace(/&eacute;/g, 'é').replace(/&egrave;/g, 'è').replace(/&agrave;/g, 'à').replace(/&ccedil;/g, 'ç')
const fgText = (h) => fgDeent(String(h || '').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim()
const fgNorm = (s) => fgText(s).toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Z0-9]+/g, ' ').trim()

// Résultats de recherche cheval : [{ id, label }]. label = « NOM PAYS RACE SEXEANNÉE ».
async function fgHorseSearch(nom) {
  const html = await fgGetPage(`/fr/horses-and-people/search-ajax?mot=${encodeURIComponent(nom.toLowerCase())}&type=all`)
  const out = []
  for (const m of html.matchAll(/<a\s+href="\/fr\/cheval\/([^"]+)"[^>]*class="nom-cheval"[^>]*>([\s\S]*?)<\/a>/g)) {
    const label = fgText(m[2].replace(/<span>[\s\S]*?<\/span>/, ''))
    if (label) out.push({ id: m[1], label })
  }
  return out
}

// Choisit le bon cheval parmi les homonymes : nom exact d'abord, puis désambiguïse
// par année de naissance / sexe si fournis (le label finit par « M/H/F + année »).
function fgPickHorse(cands, nom, annee, sexe) {
  const want = fgNorm(nom)
  const meta = (label) => { const m = label.match(/([MHF])\s?(\d{4})\s*$/i); return m ? { sexe: m[1].toUpperCase(), annee: m[2] } : {} }
  // « cœur » du label = nom seul (on retire sexe+année puis 1-2 codes pays/race).
  const core = (label) => fgNorm(label.replace(/\s*[MHF]\s?\d{4}\s*$/i, '').replace(/(\s+[A-Z0-9]{2,5}){1,2}\s*$/, ''))
  let pool = cands.filter((c) => core(c.label) === want)
  if (!pool.length) pool = cands.filter((c) => fgNorm(c.label) === want || fgNorm(c.label).startsWith(want + ' '))
  if (pool.length <= 1) return pool[0] || null
  if (annee) { const f = pool.filter((c) => meta(c.label).annee === String(annee)); if (f.length) pool = f }
  if (pool.length > 1 && sexe) { const f = pool.filter((c) => meta(c.label).sexe === sexe); if (f.length) pool = f }
  return pool[0]
}

// Parse le tableau « Engagements » de la fiche cheval (cellules taguées data-label).
function parseFgEngagements(html) {
  const i = html.indexOf('id="engagements"')
  if (i < 0) return []
  const tb = html.indexOf('<tbody>', i)
  const end = html.indexOf('</tbody>', tb)
  if (tb < 0 || end < 0) return []
  const rows = []
  for (const tr of html.slice(tb + 7, end).split('</tr>')) {
    if (!/data-label/.test(tr)) continue
    const cell = {}
    for (const m of tr.matchAll(/data-label="([^"]+)"[^>]*>([\s\S]*?)<\/td>/g)) cell[m[1]] = m[2]
    const href = (String(cell.Prix || '').match(/href="([^"]+)"/) || [])[1] || null
    const date = fgText(cell.DateReunion)
    const prix = fgText(cell.Prix)
    if (!date && !prix) continue
    rows.push({
      date,
      hippodrome: fgText(cell.Hippodrome),
      prix,
      prixUrl: href ? (href.startsWith('http') ? href : FG_BASE + href) : null,
      statut: fgText(cell.Etat),
      clotSuiv1: fgText(cell.ClotSuiv1),
      clotSuiv2: fgText(cell.ClotSuiv2),
      dateClot: fgText(cell.DateClot),
      monte: fgText(cell.LibelleJockey),
    })
  }
  return rows
}

// /api/fg/engagements?nom=GOLIATH&annee=2020&sexe=H — engagements à venir (galop).
app.get('/api/fg/engagements', async (req, res) => {
  const nom = String(req.query.nom || '').trim()
  if (nom.length < 2) return res.status(400).json({ error: 'nom requis' })
  if (!FG_CONFIGURED) return unavailable(res, 'france-galop.com', new Error('France Galop non configuré (FG_COOKIE)'))
  const annee = /^\d{4}$/.test(req.query.annee || '') ? req.query.annee : ''
  const sexe = String(req.query.sexe || '').toUpperCase().slice(0, 1)
  const cacheKey = `fg-eng:${nom.toUpperCase()}:${annee || '?'}:${sexe || '?'}`
  const hit = cacheGet(cacheKey)
  if (hit) return res.json(hit)
  try {
    const cands = await fgHorseSearch(nom)
    const chosen = fgPickHorse(cands, nom, annee, sexe)
    if (!chosen) {
      const out = { available: true, source: 'france-galop.com', nom, found: false, engagements: [] }
      cacheSet(cacheKey, out, 6 * 3600e3)
      return res.json(out)
    }
    const fiche = await fgGetPage(`/fr/cheval/${chosen.id}`)
    const out = {
      available: true, source: 'france-galop.com', fetchedAt: new Date().toISOString(),
      nom, found: true, fgNom: chosen.label, fgId: chosen.id,
      engagements: parseFgEngagements(fiche),
    }
    cacheSet(cacheKey, out, 6 * 3600e3)
    res.json(out)
  } catch (e) {
    if (e.code === 'AUTH') return res.json({ available: false, source: 'france-galop.com', reason: 'cookie France Galop expiré — recopie FG_COOKIE' })
    unavailable(res, 'france-galop.com', e)
  }
})

// --- France Galop : courses & chevaux engagés (programme à venir + groupes) ----
// La liste « toutes les courses » de FG couvre la semaine à venir AVANT que le PMU
// ne publie ses partants, et chaque fiche course embarque le tableau des chevaux
// engagés. Sert au repli « jours suivants » du programme Plat IA et à l'onglet
// « Engagements » des courses de groupe (Arc de Triomphe, etc.). Réutilise
// fgGetPage (cookie de session) + fgText/fgDeent déjà définis plus haut.
const FG_COURSE_PATH = /^\/fr\/course\/detail\/\d{4}\/[A-Za-z]\/[A-Za-z0-9+/=]+$/
const FG_REUNION_PATH = /^\/fr\/courses\/reunion\/\d{8}\/[A-Za-z0-9+/=]+$/

const fgFrToIso = (fr) => { const m = String(fr).match(/(\d{2})\/(\d{2})\/(\d{4})/); return m ? `${m[3]}-${m[2]}-${m[1]}` : null }
const fgHrefOf = (h) => (String(h || '').match(/href="([^"]+)"/) || [])[1] || null
const fgTds = (tr) => [...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => m[1])
// Toutes les lignes <tr> porteuses de <td> du document (thead en <th> exclu).
const fgAllRows = (html) => html.split('</tr>').filter((tr) => /<td/i.test(tr)).map(fgTds)
// Lignes du 1er <tbody> à partir de `from` (tableaux positionnels sans data-label).
function fgTbodyRows(html, from = 0) {
  const tb = html.indexOf('<tbody', from)
  if (tb < 0) return []
  const end = html.indexOf('</tbody>', tb)
  return html.slice(tb, end < 0 ? html.length : end).split('</tr>').filter((tr) => /<td/i.test(tr)).map(fgTds)
}
// Lignes d'un tableau à cellules taguées data-label → [{ Label: htmlCellule }].
function fgLabelRows(html, from = 0) {
  const tb = html.indexOf('<tbody', from)
  if (tb < 0) return []
  const end = html.indexOf('</tbody>', tb)
  const rows = []
  for (const tr of html.slice(tb, end < 0 ? html.length : end).split('</tr>')) {
    if (!/data-label/.test(tr)) continue
    const cell = {}
    for (const m of tr.matchAll(/data-label="([^"]+)"[^>]*>([\s\S]*?)<\/td>/g)) cell[m[1]] = m[2]
    rows.push(cell)
  }
  return rows
}

// Réunions galop d'un jour depuis « toutes-les-courses » (couvre J..J+7).
// Colonnes : Date | Hippodrome(lien réunion) | Horaire | Courses("Plat : 8") | …
function parseFgJourReunions(html, isoWanted) {
  const out = []
  for (const tds of fgAllRows(html)) {
    if (tds.length < 4) continue
    const path = fgHrefOf(tds[1])
    if (!path || !FG_REUNION_PATH.test(path)) continue
    if (fgFrToIso(fgText(tds[0])) !== isoWanted) continue
    // Colonnes : Date | Hippodrome | Horaire | Courses | À noter | Terrain | Premium
    const cours = fgText(tds[3]) // "Plat : 8" (ou "Obstacle : 6")
    const mPlat = cours.match(/Plat\s*:\s*(\d+)/i)
    out.push({
      hippodrome: fgText(tds[1]), path,
      coursesPlat: mPlat ? Number(mPlat[1]) : 0,
      coursesLabel: cours, terrain: tds[5] ? fgText(tds[5]) : '',
    })
  }
  return out
}

// Courses d'une réunion. Colonnes : Horaire | # | Course(lien) | Spécialité |
// Distance | Catégorie | Info("08 Parts - Maiden") | …
function parseFgReunionCourses(html) {
  const out = []
  for (const tds of fgAllRows(html)) {
    if (tds.length < 7) continue
    const path = fgHrefOf(tds[2])
    if (!path || !FG_COURSE_PATH.test(path)) continue
    const spec = fgText(tds[3])  // "P (3 ans)" = plat
    const info = fgText(tds[6])  // "08 Parts - Classe 2"
    const mPart = info.match(/(\d+)\s*Parts/i)
    out.push({
      horaire: fgText(tds[0]), num: Number(fgText(tds[1])) || null,
      libelle: fgText(tds[2]), path,
      specialite: spec, plat: /^P\b/i.test(spec),
      distance: Number(fgText(tds[4]).replace(/[.\s]/g, '')) || null,
      categorie: fgText(tds[5]),
      nbEngages: mPart ? Number(mPart[1]) : null,
      classe: info.replace(/^\d+\s*Parts\s*-?\s*/i, '').trim() || null,
    })
  }
  return out
}

// Chevaux engagés d'une course (tableau à en-têtes fixes ; mappé par libellé de
// colonne pour résister à un changement d'ordre).
function parseFgEngages(html) {
  const ti = html.search(/<table[\s>]/i)
  if (ti < 0) return { libelle: null, engages: [] }
  const thEnd = html.indexOf('</thead>', ti)
  const heads = [...html.slice(ti, thEnd < 0 ? ti + 4000 : thEnd).matchAll(/<th[^>]*>([\s\S]*?)<\/th>/gi)].map((m) => fgText(m[1]))
  const col = (re) => heads.findIndex((h) => re.test(h))
  const c = {
    num: col(/N°|^#$/), chev: col(/Cheval/i), pm: col(/Père/i), corde: col(/Corde/i),
    coul: col(/Couleurs/i), prop: col(/Propriétaire/i), ent: col(/Entra[iî]neur/i),
    jock: col(/Jockey/i), poids: col(/Poids/i), gains: col(/Gains/i),
    perf: col(/Performances/i), val: col(/Valeur/i), equip: col(/[ÉE]quipement/i),
  }
  const engages = []
  for (const tds of fgTbodyRows(html, ti)) {
    if (!tds.length) continue
    const get = (i) => (i >= 0 && i < tds.length ? tds[i] : '')
    const chevHtml = get(c.chev)
    const chevTxt = fgText(chevHtml)
    if (!chevTxt) continue
    const meta = chevTxt.match(/^(.*?)\s+([MFH]\.[A-Z.]*\s*\d+\s*a\.)\s*$/) // "… H.PS. 3 a."
    const chevUrl = fgHrefOf(chevHtml)
    const pm = fgText(get(c.pm)).match(/Par\s*:?\s*(.+?)\s+et\s+(.+?)\s*(?:\(([^)]+)\))?\s*$/i)
    engages.push({
      num: Number(fgText(get(c.num))) || null,
      nom: meta ? meta[1].trim() : chevTxt,
      sexeAgeRace: meta ? meta[2].replace(/\s+/g, ' ').trim() : null,
      chevalUrl: chevUrl ? (chevUrl.startsWith('http') ? chevUrl : FG_BASE + chevUrl) : null,
      pere: pm ? pm[1].trim() : null, mere: pm ? pm[2].trim() : null, pereMere: pm && pm[3] ? pm[3].trim() : null,
      corde: Number((fgText(get(c.corde)).match(/(\d+)/) || [])[1]) || null,
      casaque: (get(c.coul).match(/src="([^"]+)"/) || [])[1] || null,
      proprietaire: fgText(get(c.prop)) || null, entraineur: fgText(get(c.ent)) || null,
      jockey: fgText(get(c.jock)) || null,
      poids: fgText(get(c.poids)) || null, gains: fgText(get(c.gains)) || null,
      perfs: fgText(get(c.perf)) || null, valeur: fgText(get(c.val)) || null,
      equipement: fgText(get(c.equip)) || null,
    })
  }
  const h1 = (html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1]
  return { libelle: h1 ? fgText(h1) : null, engages }
}

// Courses « Pattern & Listed » (G1/G2/G3 + Listed), galop. Cellules data-label.
function parseFgPatternListed(html) {
  const i = html.indexOf('racing_global_pattern_listed')
  const out = []
  for (const cell of fgLabelRows(html, i < 0 ? 0 : i)) {
    if (fgText(cell.Discipline).toLowerCase() !== 'plat') continue
    const coursePath = fgHrefOf(cell.Prix)
    const reunionPath = fgHrefOf(cell.DateReunion)
    out.push({
      date: fgFrToIso(fgText(cell.DateReunion)),
      hippodrome: fgText(cell.Hippodrome),
      prix: fgText(cell.Prix),
      coursePath: coursePath && FG_COURSE_PATH.test(coursePath) ? coursePath : null,
      reunionPath: reunionPath && FG_REUNION_PATH.test(reunionPath) ? reunionPath : null,
      surface: fgText(cell.Surface) || null,
      categorie: fgText(cell.Category) || null, // "Groupe 1", "Listed", …
      distance: Number(fgText(cell.Distance).replace(/[^\d]/g, '')) || null,
      sexe: fgText(cell.Sexe || cell.Sex) || null,
      age: fgText(cell.Age) || null,
      allocation: fgText(cell['Race Value']) || null,
      cloture: fgText(cell.Closing) || null,
    })
  }
  return out
}

// Repli AUTH commun aux routes FG (cookie expiré → message explicite).
function fgFail(res, e) {
  if (e.code === 'AUTH') return res.json({ available: false, source: 'france-galop.com', reason: 'cookie France Galop expiré — recopie FG_COOKIE' })
  unavailable(res, 'france-galop.com', e)
}

// /api/fg/jour/:date (ISO) — réunions de plat à venir (repli quand PMU n'a pas encore les partants).
app.get('/api/fg/jour/:date', async (req, res) => {
  const iso = req.params.date
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return res.status(400).json({ error: 'date AAAA-MM-JJ' })
  if (!FG_CONFIGURED) return unavailable(res, 'france-galop.com', new Error('France Galop non configuré (FG_COOKIE)'))
  const key = `fg-jour:${iso}`
  const hit = cacheGet(key); if (hit) return res.json(hit)
  try {
    const html = await fgGetPage('/fr/courses/toutes-les-courses')
    const reunions = parseFgJourReunions(html, iso).filter((r) => r.coursesPlat > 0)
    const out = { available: true, source: 'france-galop.com', fetchedAt: new Date().toISOString(), date: iso, reunions }
    cacheSet(key, out, 60 * 60e3)
    res.json(out)
  } catch (e) { fgFail(res, e) }
})

// /api/fg/reunion?path=/fr/courses/reunion/… — courses d'une réunion.
app.get('/api/fg/reunion', async (req, res) => {
  const path = String(req.query.path || '')
  if (!FG_REUNION_PATH.test(path)) return res.status(400).json({ error: 'chemin réunion invalide' })
  if (!FG_CONFIGURED) return unavailable(res, 'france-galop.com', new Error('France Galop non configuré (FG_COOKIE)'))
  const key = `fg-reu:${path}`
  const hit = cacheGet(key); if (hit) return res.json(hit)
  try {
    const html = await fgGetPage(path)
    const titre = (html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1]
    const out = {
      available: true, source: 'france-galop.com', fetchedAt: new Date().toISOString(),
      titre: titre ? fgText(titre) : null, courses: parseFgReunionCourses(html),
    }
    cacheSet(key, out, 30 * 60e3)
    res.json(out)
  } catch (e) { fgFail(res, e) }
})

// /api/fg/course?path=/fr/course/detail/… — chevaux engagés d'une course.
app.get('/api/fg/course', async (req, res) => {
  const path = String(req.query.path || '')
  if (!FG_COURSE_PATH.test(path)) return res.status(400).json({ error: 'chemin course invalide' })
  if (!FG_CONFIGURED) return unavailable(res, 'france-galop.com', new Error('France Galop non configuré (FG_COOKIE)'))
  const key = `fg-crs:${path}`
  const hit = cacheGet(key); if (hit) return res.json(hit)
  try {
    const html = await fgGetPage(path)
    const out = { available: true, source: 'france-galop.com', fetchedAt: new Date().toISOString(), ...parseFgEngages(html) }
    cacheSet(key, out, 10 * 60e3)
    res.json(out)
  } catch (e) { fgFail(res, e) }
})

// /api/fg/groupes — courses de groupe & listed de plat (Pattern & Listed).
app.get('/api/fg/groupes', async (req, res) => {
  if (!FG_CONFIGURED) return unavailable(res, 'france-galop.com', new Error('France Galop non configuré (FG_COOKIE)'))
  const key = 'fg-groupes:plat'
  const hit = cacheGet(key); if (hit) return res.json(hit)
  try {
    const html = await fgGetPage('/fr/courses/pattern-listed')
    const out = { available: true, source: 'france-galop.com', fetchedAt: new Date().toISOString(), courses: parseFgPatternListed(html) }
    cacheSet(key, out, 6 * 3600e3)
    res.json(out)
  } catch (e) { fgFail(res, e) }
})

// --- Plat IA : 3 algos déterministes plat + synthèse Claude (local) + backtest -
app.use('/api/platia', platiaRouter)

// --- Push notifications « Top 3 du jour » (Web Push / VAPID) ------------------
// Routeur scopé : le serveur principal ne monte pas express.json() globalement.
// Tout est derrière le gate ACCESS_TOKEN (le front charge avec le cookie, le cron
// local passe ?token=…), donc seuls les clients autorisés peuvent s'abonner.
const pushRouter = express.Router()
pushRouter.use(express.json())
// Clé publique VAPID pour que le front crée l'abonnement PushManager.
pushRouter.get('/key', (req, res) => res.json({ configured: pushConfigured(), key: vapidPublicKey }))
// Inscription d'un appareil + push de bienvenue immédiat (vérification sur le tel).
pushRouter.post('/subscribe', async (req, res) => {
  try {
    const count = addSub(req.body)
    const w = await sendWelcome(req.body)
    res.json({ ok: true, count, welcome: w.sent === 1 })
  } catch (e) {
    res.status(400).json({ error: String(e.message || e) })
  }
})
pushRouter.post('/unsubscribe', (req, res) => {
  const endpoint = req.body?.endpoint
  if (!endpoint) return res.status(400).json({ error: 'endpoint requis' })
  res.json({ ok: true, count: removeSub(endpoint) })
})
// Liste des abonnements : sert au cron local pour récupérer ceux créés depuis le
// téléphone (qui ne parle qu'à Render) avant de les commiter.
pushRouter.get('/list', (req, res) => res.json({ subs: listSubs() }))
// Envoi manuel d'un push de test à tous les abonnés (bouton « tester »).
pushRouter.post('/test', async (req, res) => {
  try {
    res.json({ ok: true, ...(await sendToAll(welcomePayload())) })
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) })
  }
})
app.use('/api/push', pushRouter)

app.get('/api/health', (req, res) => res.json({ ok: true, prod: PROD, push: pushConfigured(), at: new Date().toISOString() }))

// --- Front statique (prod) ----------------------------------------------------
if (PROD) {
  const dist = path.join(__dirname, '..', 'dist')
  // Manifest dynamique : injecte le lien secret dans start_url pour que la PWA
  // installée sur iPhone (stockage cookies séparé de Safari) se lance avec le
  // token et pose son propre cookie au 1er démarrage. Token jamais écrit en repo.
  app.get('/manifest.webmanifest', (req, res) => {
    try {
      const m = JSON.parse(fs.readFileSync(path.join(dist, 'manifest.webmanifest'), 'utf8'))
      if (ACCESS_TOKEN) m.start_url = `/?token=${ACCESS_TOKEN}`
      res.type('application/manifest+json').send(JSON.stringify(m))
    } catch {
      res.sendFile(path.join(dist, 'manifest.webmanifest'))
    }
  })
  app.use(express.static(dist))
  app.get('*', (req, res) => res.sendFile(path.join(dist, 'index.html')))
}

app.listen(PORT, () => {
  console.log(`[EquiAnalyse] serveur sur http://localhost:${PORT} (prod=${PROD}, token=${ACCESS_TOKEN ? 'oui' : 'non'})`)
})
