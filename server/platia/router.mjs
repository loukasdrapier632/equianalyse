// Routeur « Analyse IA » monté sous /api/platia : reprend le backend autonome
// plat-ia (algos déterministes plat · trot · obstacle + synthèse Claude
// facultative) et ajoute l'inventaire des analyses en cache pour le backtest.
// La partie IA (Claude CLI) ne tourne qu'en local ; les scores déterministes et
// le scraping Geny fonctionnent aussi en prod (Render). Sans Claude, iaError est
// renseigné mais les scores restent calculés.
import express from 'express'
import fs from 'node:fs'
import path from 'node:path'
import { getProgramme, getParticipants } from './pmu.mjs'
import { detectType, disciplineFamily } from './detect.mjs'
import { analyseCourse, getAnalyse } from './analyse.mjs'
import { resolveClaudeBin } from './claude.mjs'
import { DATA_DIR, diskGet } from './cache.mjs'
import { buildDigest } from './digest.mjs'
import { buildBilan, buildNickFiche, buildDamFiche } from './bilan.mjs'
import { buildEtalons } from './etalons.mjs'
import { buildDebuts } from './debuts.mjs'
import { lookupNickRatings, nickKey } from './nicks.mjs'
import { getResult, settleResult } from './results.mjs'

export const platiaRouter = express.Router()
// Le serveur principal ne monte pas express.json() globalement : on le scope ici
// pour pouvoir lire le corps JSON du POST /analyse (terrain, force, ia).
platiaRouter.use(express.json())
const ISO = /^\d{4}-\d{2}-\d{2}$/

// Réunions du jour (toutes disciplines), avec le décompte de courses par famille
// (plat · trot · obstacle) pour que l'onglet puisse les filtrer.
platiaRouter.get('/programme/:date', async (req, res) => {
  const { date } = req.params
  if (!ISO.test(date)) return res.status(400).json({ error: 'date attendue au format AAAA-MM-JJ' })
  try {
    const prog = await getProgramme(date)
    const reunions = (prog.programme?.reunions || [])
      .map((r) => {
        const courses = r.courses || []
        const familles = { plat: 0, trot: 0, obstacle: 0 }
        for (const c of courses) familles[disciplineFamily(c.discipline)]++
        return {
          numOfficiel: r.numOfficiel,
          hippodrome: r.hippodrome?.libelleCourt || r.hippodrome?.libelleLong || '?',
          pays: r.pays?.code || null,
          meteo: r.meteo
            ? { temperature: r.meteo.temperature, ciel: r.meteo.nebulositeLibelleCourt, vent: r.meteo.forceVent }
            : null,
          familles,
          courses: courses.length,
        }
      })
      .filter((r) => r.courses > 0)
    res.json({ date, reunions })
  } catch (e) {
    res.status(502).json({ error: String(e.message || e) })
  }
})

// Courses d'une réunion (toutes disciplines), avec famille + type détectés et
// état d'analyse.
platiaRouter.get('/reunion/:date/:r', async (req, res) => {
  const { date, r } = req.params
  if (!ISO.test(date)) return res.status(400).json({ error: 'date invalide' })
  try {
    const prog = await getProgramme(date)
    const reunion = (prog.programme?.reunions || []).find((x) => x.numOfficiel === Number(r))
    if (!reunion) return res.status(404).json({ error: `R${r} introuvable` })
    const courses = reunion.courses || []
    const out = []
    for (const c of courses) {
      // Seul l'algo plat « inédits » a besoin des participants (taux d'inédits) ;
      // trot/obstacle se détectent sur la seule discipline → on épargne l'appel PMU.
      let type
      if (disciplineFamily(c.discipline) === 'plat') {
        try {
          const parts = await getParticipants(date, r, c.numOrdre)
          type = detectType(c, parts.participants || [])
        } catch {
          type = detectType(c, [])
        }
      } else {
        type = detectType(c, [])
      }
      out.push({
        numOrdre: c.numOrdre,
        libelle: c.libelle,
        distance: c.distance,
        heureDepart: c.heureDepart,
        partants: c.nombreDeclaresPartants,
        montantPrix: c.montantPrix,
        famille: type.family,
        algo: type.algo,
        badge: type.badge,
        analysee: !!getAnalyse(date, Number(r), c.numOrdre),
      })
    }
    res.json({
      date,
      reunion: Number(r),
      hippodrome: reunion.hippodrome?.libelleCourt || '?',
      courses: out,
    })
  } catch (e) {
    res.status(502).json({ error: String(e.message || e) })
  }
})

// Analyse en cache (sans la déclencher).
platiaRouter.get('/analyse/:date/:r/:c', (req, res) => {
  const { date, r, c } = req.params
  const a = getAnalyse(date, Number(r), Number(c))
  if (!a) return res.status(404).json({ exists: false })
  res.json(a)
})

// Lance (ou relance avec force) l'analyse d'une course. Long : 1 à 5 min avec IA.
platiaRouter.post('/analyse/:date/:r/:c', async (req, res) => {
  const { date, r, c } = req.params
  if (!ISO.test(date)) return res.status(400).json({ error: 'date invalide' })
  const { terrain = null, force = false, ia = true } = req.body || {}
  try {
    const a = await analyseCourse(date, Number(r), Number(c), { terrain, force, ia })
    res.json(a)
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) })
  }
})

// Digest « Ma Journée » : Quinté+ + coups sûrs + value bets du jour. Servi depuis
// le cache écrit par le cron ; recalculé à la volée à partir des analyses en cache
// s'il n'existe pas encore (ex: en prod juste après le push des analyses).
platiaRouter.get('/digest/:date', (req, res) => {
  const { date } = req.params
  if (!ISO.test(date)) return res.status(400).json({ error: 'date invalide' })
  try {
    res.json(diskGet('digest', date) || buildDigest(date))
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) })
  }
})

// Tableau de bord « Bilan » : réussite top-1/top-3 par algo, ROI des value bets
// et calibration, calculés sur les arrivées PMU archivées (results.mjs). Aucun
// appel réseau : on lit le cache disque (analyses + résultats déjà réglés).
platiaRouter.get('/bilan', (req, res) => {
  try {
    res.json(buildBilan())
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) })
  }
})

// Lecture cache-only des croisements (« nicking inversé ») : pour une liste de
// couples { sire, damsire } — typiquement les engagés d'une course à venir — renvoie
// les notes de nick DÉJÀ évaluées, sans déclencher la moindre évaluation Claude.
platiaRouter.post('/nicks/lookup', (req, res) => {
  try {
    const pairs = Array.isArray(req.body?.pairs) ? req.body.pairs : []
    res.json({ results: lookupNickRatings(pairs) })
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) })
  }
})

// Fiche d'un croisement (« nicking ») : la note Claude mise en cache + la liste
// des PRODUITS RÉELS de ce couple père × père de mère déjà passés dans les analyses
// archivées, avec leur rang d'arrivée. ?sire=…&damsire=… ; clé calculée serveur.
// 404 si le couple n'a ni note ni produit connu. Aucun appel réseau.
platiaRouter.get('/nick', (req, res) => {
  try {
    const key = nickKey(req.query.sire, req.query.damsire)
    if (!key) return res.status(400).json({ error: 'sire et damsire attendus' })
    const fiche = buildNickFiche(key)
    if (!fiche) return res.status(404).json({ exists: false })
    res.json(fiche)
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) })
  }
})

// Fiche d'une poulinière (« mère ») : sa note Claude mise en cache (aptitude
// terrain/distance transmise, précocité, black-type de la souche) + la liste de ses
// PRODUITS RÉELS déjà passés dans les analyses archivées, avec leur rang d'arrivée.
// ?nom=… ; clé normalisée serveur. 404 si la mère n'a ni note ni produit connu.
platiaRouter.get('/dam', (req, res) => {
  try {
    const fiche = buildDamFiche(req.query.nom)
    if (!fiche) return res.status(404).json({ exists: false })
    res.json(fiche)
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) })
  }
})

// Classement « étalon du moment » : géniteurs les plus rentables sur les analyses
// archivées (volume, % victoire / top-3, ROI 1 € gagnant au rapport PMU réel).
// ?min=N règle le nombre minimal de produits pour qu'un étalon soit classé.
platiaRouter.get('/etalons', (req, res) => {
  try {
    const min = Number(req.query.min)
    res.json(buildEtalons(Number.isFinite(min) && min > 0 ? { minRunners: min } : undefined))
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) })
  }
})

// Radar « Débuts à fort potentiel » d'une date : les INÉDITS classés par potentiel
// génétique (lignée + nicking + souche + étalon du moment). Lit le cache disque
// (analyses + nicks.json + dams.json), aucun appel réseau.
platiaRouter.get('/debuts/:date', (req, res) => {
  const { date } = req.params
  if (!ISO.test(date)) return res.status(400).json({ error: 'date invalide' })
  try {
    res.json(buildDebuts(date))
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) })
  }
})

// Résultat archivé d'une course (arrivée + rapport gagnant). Le règle à la volée
// s'il n'est pas encore en cache (utile en prod après le push des analyses).
platiaRouter.get('/result/:date/:r/:c', async (req, res) => {
  const { date, r, c } = req.params
  if (!ISO.test(date)) return res.status(400).json({ error: 'date invalide' })
  try {
    const hit = getResult(date, Number(r), Number(c)) || (await settleResult(date, Number(r), Number(c)))
    if (!hit) return res.status(404).json({ exists: false })
    res.json(hit)
  } catch (e) {
    res.status(502).json({ error: String(e.message || e) })
  }
})

// État de la connexion Claude (l'IA n'est disponible qu'en local).
platiaRouter.get('/sante', (req, res) => {
  let claude = null
  let claudeErreur = null
  try {
    claude = resolveClaudeBin()
  } catch (e) {
    claudeErreur = String(e.message || e)
  }
  res.json({ ok: true, claude, claudeErreur, at: new Date().toISOString() })
})

// Inventaire des analyses en cache + sélection de l'IA (top score) par course.
// Sert au backtest « test des résultats » : le front confronte ces sélections
// aux arrivées et rapports PMU réels. On ne renvoie ici aucune donnée de marché,
// uniquement ce que l'algo a produit AVANT la course.
platiaRouter.get('/analyses', (req, res) => {
  const dir = path.join(DATA_DIR, 'analyses')
  let files = []
  try {
    files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'))
  } catch {
    return res.json({ analyses: [] })
  }
  const analyses = []
  for (const f of files) {
    let a
    try {
      const { val } = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))
      a = val
    } catch {
      continue
    }
    if (!a?.partants?.length) continue
    // partants déjà triés par score décroissant à l'analyse : top1/2/3 = sélection IA.
    // On expose le top 4 : le backtest strict slice ce qu'il lui faut (1/2/3) et le
    // backtest « optimisé » s'en sert comme réservoir de chevaux à combiner.
    const ordre = a.partants
      .filter((p) => p.score != null)
      .map((p) => ({ num: p.numPmu, nom: p.nom, score: p.score }))
    if (!ordre.length) continue
    analyses.push({
      date: a.date,
      reunion: a.reunion,
      course: a.course,
      hippodrome: a.hippodrome,
      libelle: a.libelle,
      discipline: a.discipline,
      algo: a.algo,
      badge: a.badge,
      nbPartants: a.partants.length,
      picks: ordre.slice(0, 4),
    })
  }
  analyses.sort((x, y) =>
    (x.date + String(x.reunion).padStart(2, '0') + String(x.course).padStart(2, '0'))
      .localeCompare(y.date + String(y.reunion).padStart(2, '0') + String(y.course).padStart(2, '0'))
  )
  res.json({ analyses })
})
