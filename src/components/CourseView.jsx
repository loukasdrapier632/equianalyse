// Vue d'une course : partants réels, cotes + mouvements, résultats, notation.
import { useEffect, useMemo, useState, Fragment } from 'react'
import {
  getParticipants, peekParticipants, getOrdreArrivee, getPerformances, getCourse, getProgramme,
  normParticipant, parseArrivee, extractHorseHistory, disciplineLabel,
  reunionMeteo, normTerrain, normRaceReport, equipementChips, getRapports,
  flattenProgramme, computeDecharges, getFullPastRace,
} from '../services/pmu.js'
import { hippodromeStats, historyConfigured, trainerDebutFor } from '../services/history.js'
import { hhmm, raceStatus, pmuToIso } from '../utils/dates.js'
import { metres, cote as fmtCote, euros } from '../utils/format.js'
import { indexParticipants, indexResult } from '../services/horsesDB.js'
import { recordOdds, oddsMovement, oddsHistory, oddsMovers } from '../services/odds.js'
import { evaluateOdds } from '../services/alerts.js'
import { layoffInfo, courseProfile, terrainAffinity, isAffinityStrong, hippodromeAffinity, terrainOutlook, unluckyRun, raceSpeed, fmtReductionKm, lastRunExcuse, debutVerdict } from '../services/stats.js'
import { equidiaCourseUrl, EQUIDIA_GRAND_DIRECT } from '../services/equidia.js'
import { bzhCourse, equidiaNotes, trackingReport, trackingData } from '../services/external.js'
import { useApp } from './AppContext.jsx'
import { Spinner, ErrorBanner, HorseName, FollowStar, PosBadge, StatusChip, Casaque, PersonName, Section, Badge } from './ui.jsx'
import { OddsSparkline } from './charts.jsx'
import RaceRating from './RaceRating.jsx'
import { CourseCordesInner } from './CordesPanel.jsx'
import RaceHistory from './RaceHistory.jsx'
import CourseSummary from './CourseSummary.jsx'
import Confrontations from './Confrontations.jsx'

// Clé de comparaison souple d'un nom de jockey (accents/casse/ponctuation ignorés).
const jockeyKey = (s) => String(s || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Z0-9]/g, '')

// Planifie une tâche pour les temps morts (après la 1re peinture des partants), avec
// repli setTimeout. Sert à DIFFÉRER tout l'enrichissement secondaire pour que le
// fetch critique des partants ne soit pas mis en file derrière (iPhone : ~6 connexions).
const idle = (fn) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(fn, { timeout: 1500 }) : setTimeout(fn, 120))
const cancelIdle = (id) => (typeof cancelIdleCallback === 'function' ? cancelIdleCallback(id) : clearTimeout(id))

// Exécute des tâches async avec une concurrence limitée : évite de saturer les
// connexions du navigateur (le calcul « jockey solo » lit les partants de toutes
// les courses de la réunion).
async function mapLimit(items, limit, fn) {
  const out = []
  let i = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) { const idx = i++; out[idx] = await fn(items[idx], idx) }
  })
  await Promise.all(workers)
  return out
}

export default function CourseView({ course }) {
  const { pmuDate, R, C } = course
  const { pop, openHorse, openReplay, openCourse, openRaceCard } = useApp()
  const [siblings, setSiblings] = useState(null)
  // Init synchrone depuis le cache : affichage instantané des partants quand la
  // course a déjà été consultée (le fetch frais se fait ensuite en arrière-plan).
  const [parts, setParts] = useState(() => {
    const cached = peekParticipants(pmuDate, R, C)
    return cached ? (cached.participants || []).map(normParticipant) : null
  })
  const [arrivee, setArrivee] = useState(null)
  const [perfs, setPerfs] = useState(null)
  const [error, setError] = useState(null)
  const [expanded, setExpanded] = useState(null)
  const [bzh, setBzh] = useState(null)
  const [meteo, setMeteo] = useState(null)
  const [terrain, setTerrain] = useState(null)
  const [report, setReport] = useState(null)
  const [detail, setDetail] = useState(null) // détail course PMU brut (conditions, allocation…)
  const [tracking, setTracking] = useState(null) // rapport tracking FG : {available, url}
  const [secs, setSecs] = useState(null) // sectionnels McLloyd parsés : {runners, closers}
  const [eq, setEq] = useState(null) // notes Avant course Equidia : {notes:{num:{...}}, presentation}
  const [soloJockeys, setSoloJockeys] = useState(null) // jockeys montant 1 SEULE fois sur la réunion

  const status = raceStatus(course.heure, !!arrivee)

  // --- Fetch CRITIQUE : les partants (+ arrivée). Prioritaire, rien d'autre ne
  // doit lui passer devant (sur iPhone le navigateur n'ouvre que ~6 connexions). --
  useEffect(() => {
    let dead = false
    // hadCache : on évite d'écraser des partants déjà affichés (cache) par une erreur.
    const hadCache = !!peekParticipants(pmuDate, R, C)
    async function loadCritical(fresh) {
      try {
        const pData = await getParticipants(pmuDate, R, C, { fresh })
        if (dead) return
        if (!pData) { if (!hadCache) setError('Partants indisponibles (API PMU injoignable).'); return }
        const normed = (pData.participants || []).map(normParticipant)
        setParts(normed)
        setError(null)
        recordOdds(pmuDate, R, C, normed)
        evaluateOdds({ pmuDate, R, C, hippodrome: course.hippodrome, libelle: course.libelle }, normed)
        indexParticipants(normed, {
          pmuDate, R, C, hippodrome: course.hippodrome, heure: course.heure,
          future: raceStatus(course.heure, false) === 'avenir',
        })
        // Arrivée : inutile de la demander tant que la course n'est pas (au moins)
        // en cours — c'est un aller-retour throttlé en moins sur le chemin critique,
        // qui libère la file pour les partants de la course suivante (gain iPhone).
        if (raceStatus(course.heure, false) !== 'avenir') {
          const arr = await getOrdreArrivee(pmuDate, R, C)
          if (dead) return
          if (arr?.ordreArrivee?.length) {
            const parsed = parseArrivee(arr)
            setArrivee(parsed)
            indexResult(normed, parsed, { pmuDate, R, C, hippodrome: course.hippodrome })
          }
        }
      } catch (e) {
        if (!dead && !hadCache) setError('Erreur PMU : ' + e.message)
      }
    }
    loadCritical(false)
    // Cotes : rafraîchissement 2 min tant que la course n'est pas partie.
    const t = setInterval(() => {
      if (raceStatus(course.heure, false) !== 'terminee') loadCritical(true)
      else if (!arrivee) loadCritical(true) // tenter l'arrivée
    }, 2 * 60e3)
    return () => { dead = true; clearInterval(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pmuDate, R, C])

  // --- Enrichissement SECONDAIRE : différé après la 1re peinture des partants
  // (perfs, stats turf.bzh, notes Equidia, météo/voisines, détail course/tracking).
  useEffect(() => {
    let dead = false
    const id = idle(() => {
      if (dead) return
      getPerformances(pmuDate, R, C).then((d) => !dead && setPerfs(d))
      bzhCourse(pmuDate, R, C).then((d) => !dead && d?.available && setBzh(d))
      // Notes « Avant course » Equidia — retenues seulement si l'hippodrome Equidia
      // correspond (garde-fou contre un éventuel décalage de numérotation).
      const normH = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '')
      equidiaNotes(pmuDate, R, C).then((d) => {
        if (dead || !d?.available) return
        const a = normH(d.hippodrome), b = normH(course.hippodrome)
        if (a && b && !(a.includes(b) || b.includes(a))) return
        const map = {}
        ;(d.notes || []).forEach((n) => { map[n.num] = n })
        setEq({ notes: map, presentation: d.presentation || '' })
      })
      // Météo réelle (réunion) + courses voisines de la réunion (navigation ◀ ▶).
      getProgramme(pmuDate).then((prog) => {
        if (dead) return
        setMeteo(reunionMeteo(prog, R))
        const sibs = flattenProgramme(prog).courses
          .filter((x) => x.R === R)
          .sort((a, b) => (a.C || 0) - (b.C || 0))
        setSiblings(sibs)
      }).catch(() => {})
      getCourse(pmuDate, R, C).then((cd) => {
        if (dead) return
        setTerrain(normTerrain(cd))
        setReport(normRaceReport(cd))
        setDetail(cd)
        // Rapport de Tracking France Galop : galop uniquement, après la course,
        // sur les hippodromes Premium équipés (la dispo réelle est testée serveur).
        const code = cd.hippodrome?.codeHippodrome
        const galop = !/ATTELE|MONTE/.test(cd.discipline || course.discipline || '')
        const fini = cd.arriveeDefinitive || cd.isArriveeDefinitive || (cd.ordreArrivee?.length > 0)
        if (code && galop && fini) {
          trackingReport(pmuDate, code, C).then((t) => { if (!dead && t.available) setTracking(t) })
          trackingData(pmuDate, code, C).then((t) => { if (!dead && t?.available) setSecs(t) })
        }
      }).catch(() => {})
    })
    return () => { dead = true; cancelIdle(id) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pmuDate, R, C])

  // Jockeys qui ne montent qu'une seule fois sur toute la réunion : signal classique
  // (un jockey ne se déplace souvent que pour un cheval qu'il juge bien placé). On
  // agrège les partants de TOUTES les courses de la réunion. Différé + concurrence
  // limitée pour ne pas concurrencer le fetch des partants affichés.
  useEffect(() => {
    let dead = false
    setSoloJockeys(null)
    const id = idle(async () => {
      try {
        const prog = await getProgramme(pmuDate)
        if (dead) return
        const inReunion = flattenProgramme(prog).courses.filter((c) => c.R === R)
        if (!inReunion.length) return
        const all = await mapLimit(inReunion, 3, (c) => getParticipants(pmuDate, R, c.C).catch(() => null))
        if (dead) return
        const count = new Map()
        for (const pData of all) {
          for (const part of pData?.participants || []) {
            const np = normParticipant(part)
            if (np.nonPartant) continue
            const k = jockeyKey(np.jockey)
            if (k) count.set(k, (count.get(k) || 0) + 1)
          }
        }
        setSoloJockeys(new Set([...count.entries()].filter(([, n]) => n === 1).map(([k]) => k)))
      } catch { /* best-effort */ }
    })
    return () => { dead = true; cancelIdle(id) }
  }, [pmuDate, R])

  // Décharges déduites + présence de valeurs handicap (colonne Valeur affichée seulement alors).
  const decharges = useMemo(() => computeDecharges(parts || []), [parts])
  const hasValeur = useMemo(() => (parts || []).some((p) => p.valeur != null), [parts])
  const allocation = detail?.montantPrix || detail?.montantTotalOffert || null
  // Évolution prédite du terrain (météo prévue + état actuel).
  const terrainStr = terrain?.intitule || terrain?.typePiste || null
  const outlook = useMemo(() => terrainOutlook(meteo, terrainStr), [meteo, terrainStr])

  const sibIndex = siblings ? siblings.findIndex((x) => x.C === C) : -1
  const prevCourse = sibIndex > 0 ? siblings[sibIndex - 1] : null
  const nextCourse = sibIndex >= 0 && sibIndex < siblings.length - 1 ? siblings[sibIndex + 1] : null
  const goTo = (sib) => sib && openCourse({
    pmuDate, R, C: sib.C, hippodrome: course.hippodrome,
    libelle: sib.libelle, heure: sib.heureDepart, discipline: sib.discipline, distance: sib.distance,
  }, { replace: true })

  return (
    <div className="flex flex-col lg:flex-row gap-4 items-start">
      <div className="flex-1 min-w-0 space-y-4">
      <div className="card overflow-hidden">
        <div className="banner-green px-4 py-3">
          <div className="flex items-center gap-3 flex-wrap">
            <button onClick={pop} className="chip border border-white/30 text-white hover:bg-white/10">← Retour</button>
            <span className="heading text-lg font-semibold">R{R}C{C}</span>
            <span className="heading text-lg">{course.hippodrome}</span>
            <StatusChip status={status} />
            <div className="ml-auto flex items-center gap-1.5">
              <button
                onClick={() => goTo(prevCourse)} disabled={!prevCourse}
                className="chip border border-white/30 text-white hover:bg-white/10 disabled:opacity-30 disabled:cursor-not-allowed"
                title={prevCourse ? `Course précédente (C${prevCourse.C})` : 'Première course de la réunion'}
              >◀ C{prevCourse?.C ?? '—'}</button>
              <button
                onClick={() => goTo(nextCourse)} disabled={!nextCourse}
                className="chip border border-white/30 text-white hover:bg-white/10 disabled:opacity-30 disabled:cursor-not-allowed"
                title={nextCourse ? `Course suivante (C${nextCourse.C})` : 'Dernière course de la réunion'}
              >C{nextCourse?.C ?? '—'} ▶</button>
            </div>
          </div>
          <div className="mt-1 text-sm text-white/85">
            {course.libelle} · {disciplineLabel(course.discipline)} · {metres(course.distance)} · départ {hhmm(course.heure)}
          </div>
        </div>

        {(meteo || terrain) && <RaceConditions meteo={meteo} terrain={terrain} outlook={outlook} />}
        {detail && <CourseConditions detail={detail} />}

        {error && <div className="p-3"><ErrorBanner message={error} /></div>}
        {!parts && !error && <Spinner label="Chargement des partants…" />}

        {parts && <RaceSignals parts={parts} ctx={{ pmuDate, R, C }} status={status} />}

        <CourseSummary pmuDate={pmuDate} R={R} C={C} />

        {eq?.presentation && (
          <div className="px-4 pt-2">
            <details className="rounded-lg bg-green-soft/40 border border-green/20 p-3">
              <summary className="text-xs font-semibold text-green-deep uppercase cursor-pointer">📰 Présentation Equidia</summary>
              <p className="text-sm text-green-deep leading-relaxed mt-2">{eq.presentation}</p>
            </details>
          </div>
        )}

        {arrivee && parts && <Resultats arrivee={arrivee} parts={parts} openHorse={openHorse} ctx={{ pmuDate, R, C }} report={report} />}

        {parts && (() => {
          const cond = { hippodrome: course.hippodrome, distance: course.distance, terrain: terrain?.intitule || terrain?.typePiste || null, allocation }
          const partantProps = (p) => ({
            p, ctx: { pmuDate, R, C }, perfs, bzh, cond,
            decharge: decharges.get(p.num), outlook,
            soloJockey: !!soloJockeys && soloJockeys.has(jockeyKey(p.jockey)),
            eqNote: eq?.notes?.[p.num],
            expanded: expanded === p.num,
            onExpand: () => setExpanded(expanded === p.num ? null : p.num),
            openHorse,
          })
          return (
            <div className="pt-3">
              <div className="flex items-center justify-between px-4">
                <h3 className="heading text-sm text-green-deep">{arrivee ? 'Partants' : `${parts.filter((p) => !p.nonPartant).length} partants`}</h3>
              </div>
              {/* Desktop ≥ sm : tableau */}
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full mt-2">
                  <thead>
                    <tr>
                      <th className="th w-16">N°</th>
                      <th className="th">
                        Cheval
                        <span className="block font-normal normal-case text-[10px] text-muted">Jockey / Entraîneur</span>
                      </th>
                      <th className="th hidden sm:table-cell text-center">Sexe<br />Âge</th>
                      <th className="th hidden sm:table-cell">Corde</th>
                      <th className="th hidden md:table-cell" title="Valeur handicap (rating PMU) / poids porté">
                        {hasValeur ? <>Val.&nbsp;Hand.<br />Poids</> : 'Poids'}
                      </th>
                      <th className="th hidden lg:table-cell">Dernières<br />Perfs.</th>
                      <th className="th">Cote</th>
                      <th className="th w-8"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {parts.map((p) => <PartantRow key={p.num} hasValeur={hasValeur} {...partantProps(p)} />)}
                  </tbody>
                </table>
              </div>
              {/* Mobile < sm : cartes */}
              <ul className="sm:hidden mt-2 divide-y divide-line border-t border-line">
                {parts.map((p) => <PartantCard key={p.num} {...partantProps(p)} />)}
              </ul>
            </div>
          )
        })()}

        <div className="px-4 py-3 flex items-center gap-3 flex-wrap border-t border-line">
          <button
            onClick={() => openRaceCard(course)}
            className="btn-ghost text-sm"
            title="Vue condensée façon programme papier (imprimable / mobile)"
          >
            🃏 Carte de course
          </button>
          <button
            onClick={() => openReplay({
              pmuDate, R, C,
              label: `${course.hippodrome} R${R}C${C}`,
              comment: report?.commentaire || null,
              runners: arrivee && parts
                ? arrivee
                    .map((a) => {
                      const p = parts.find((x) => x.num === a.num)
                      return p?.commentaire ? { pos: a.position, num: a.num, nom: p.nom, comment: p.commentaire } : null
                    })
                    .filter(Boolean)
                : null,
            })}
            className="btn-ghost text-sm"
            title="Replay intégré (lecteur PMU)"
          >
            ▶ Replay de la course
          </button>
          {tracking?.available && (
            <button
              onClick={() => openReplay({ url: tracking.url, kind: 'pdf', label: `Tracking · ${course.hippodrome} R${R}C${C}` })}
              className="btn-ghost text-sm"
              title="Statistiques Tracking (sectionnels McLloyd · France Galop)"
            >
              📊 Rapport de Tracking
            </button>
          )}
          {arrivee && <RapportsPanel pmuDate={pmuDate} R={R} C={C} />}
          <a href={equidiaCourseUrl(pmuDate, R, C)} target="_blank" rel="noreferrer" className="btn-ghost text-sm">
            Equidia ↗
          </a>
          <button
            onClick={() => openReplay({ url: EQUIDIA_GRAND_DIRECT, label: 'Le Grand Direct Equidia' })}
            className="btn-ghost text-sm"
            title="Le Grand Direct Equidia (lecteur intégré)"
          >
            📺 Le Grand Direct
          </button>
        </div>
      </div>

      {secs?.available && <Sectionnels data={secs} openHorse={openHorse} />}

      {parts && <Confrontations parts={parts} course={course} openHorse={openHorse} />}

      <HippodromeStats hippodrome={course.hippodrome} distance={course.distance} />

      {status === 'terminee' && parts && (
        <RaceRating pmuDate={pmuDate} R={R} C={C} hippodrome={course.hippodrome} libelle={course.libelle} partants={parts.map((p) => p.nom)} />
      )}
      </div>

      <ReunionSidebar siblings={siblings} R={R} C={C} hippodrome={course.hippodrome} onSelect={goTo} />
    </div>
  )
}

// Badges de pari / catégorie d'une course (Quinté+, Quarté+, Pick5, Groupe, Listed),
// déduits des champs PMU réels (paris[].codePari + categorieParticularite).
function courseBadges(c) {
  const out = []
  const cat = prettyCategorie(c.categorieParticularite)
  if (cat && /Groupe|Listed/.test(cat)) out.push({ label: cat, cls: 'bg-green-soft text-green' })
  const paris = (c.paris || []).map((p) => p?.codePari || p?.typePari || '')
  const has = (re) => paris.some((p) => re.test(p))
  if (has(/QUINTE/)) out.push({ label: 'Quinté+', cls: 'bg-gold text-ink font-semibold' })
  if (has(/QUARTE/)) out.push({ label: 'Quarté+', cls: 'bg-gold-soft text-gold-deep' })
  if (has(/PICK5|PICK_5/)) out.push({ label: 'P5', cls: 'bg-gold-soft text-gold-deep' })
  return out
}

// Sidebar « programme de la réunion » (façon Equidia) : toutes les courses R{R},
// avec heure, profil, partants et badges de pari. La course courante est surlignée.
function ReunionSidebar({ siblings, R, C, hippodrome, onSelect }) {
  if (!siblings?.length) return null
  return (
    <aside className="w-full lg:w-[330px] shrink-0 lg:sticky lg:top-4">
      <div className="card overflow-hidden">
        <div className="banner-green px-4 py-2.5 flex items-baseline gap-2">
          <span className="heading text-base font-semibold">R{R}</span>
          <span className="heading text-base truncate">{hippodrome}</span>
          <span className="text-white/70 text-xs ml-auto whitespace-nowrap">{siblings.length} courses</span>
        </div>
        <ul className="divide-y divide-line max-h-[78vh] overflow-y-auto">
          {siblings.map((s) => {
            const status = raceStatus(s.heureDepart, !!s.ordreArrivee)
            const active = s.C === C
            const badges = courseBadges(s)
            return (
              <li key={s.C}>
                <button
                  onClick={() => !active && onSelect(s)}
                  className={`w-full text-left px-3 py-2.5 flex gap-2.5 transition ${
                    active ? 'bg-green-soft' : 'hover:bg-green-soft/50'
                  } ${status === 'terminee' && !active ? 'opacity-55 hover:opacity-100' : ''}`}
                >
                  <span className={`heading text-sm font-bold shrink-0 w-9 ${active ? 'text-green-deep' : 'text-green'}`}>
                    R{R}<br />C{s.C}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2">
                      <span className="font-semibold text-sm truncate flex-1">{s.libelle}</span>
                      <span className="text-xs font-semibold gold-text shrink-0">{hhmm(s.heureDepart)}</span>
                    </div>
                    <div className="text-[11px] text-muted mt-0.5">
                      {disciplineLabel(s.discipline)} · {metres(s.distance)}
                      {s.nombreDeclaresPartants ? ` · ${s.nombreDeclaresPartants} partants` : ''}
                    </div>
                    {badges.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-1">
                        {badges.map((b) => (
                          <span key={b.label} className={`chip text-[10px] ${b.cls}`}>{b.label}</span>
                        ))}
                      </div>
                    )}
                  </div>
                </button>
              </li>
            )
          })}
        </ul>
      </div>
    </aside>
  )
}

// Données dérivées d'un partant (cote/mouvement, historique, profils, équipement…),
// partagées par la ligne de tableau (desktop) ET la carte (mobile).
// « Sous-coté » : la cote du marché est nettement plus longue que l'estimation
// du journaliste Equidia → la presse le juge meilleur que ne le dit le public.
// On exige un cheval que la presse tient pour un vrai prétendant (cote presse
// courte) et un écart marché net. Renvoie null sinon. Données 100 % réelles.
function coteValue(cote, coteJournaliste) {
  if (cote == null || coteJournaliste == null || coteJournaliste <= 0) return null
  if (coteJournaliste > 12 || cote < 3) return null // ni outsider presse, ni favori marché
  const ratio = cote / coteJournaliste
  if (ratio < 1.7) return null
  return { coteJournaliste, cote, ratio: Math.round(ratio * 10) / 10 }
}

function usePartantInsights(p, { ctx, perfs, cond, outlook, bzh, eqNote }) {
  const mv = oddsMovement(ctx.pmuDate, ctx.R, ctx.C, p.num, p.cote)
  const history = useMemo(() => (perfs ? extractHorseHistory(perfs, p.nom) : null), [perfs, p.nom])
  const layoff = useMemo(() => (history ? layoffInfo(history, pmuToIso(ctx.pmuDate)) : null), [history, ctx.pmuDate])
  const profile = useMemo(() => (history ? courseProfile(history, cond) : null), [history, cond])
  const hippoAff = useMemo(() => (history ? hippodromeAffinity(history, cond?.hippodrome) : null), [history, cond])
  const affinity = useMemo(() => (history ? terrainAffinity(history, cond?.terrain) : null), [history, cond])
  // Affinité pour le terrain ANNONCÉ (si la météo doit le faire évoluer).
  const futureAffinity = useMemo(
    () => (history && outlook ? terrainAffinity(history, outlook.to.label) : null),
    [history, outlook]
  )
  const equip = useMemo(() => equipementChips(p), [p])
  // « À pardonner » : dernière sortie soldée par un incident (D/T/A/R), pas un classement.
  const excuse = useMemo(() => lastRunExcuse(p.musique), [p.musique])
  // « Écurie qui lance bien » : seulement pour un partant INÉDIT, on regarde le bilan
  // de son entraîneur avec ses débutants (index PMU). 1 seul appel réseau caché.
  const [debut, setDebut] = useState(null)
  useEffect(() => {
    if (!p.inedit || !p.entraineur || p.entraineur === '—') { setDebut(null); return }
    let dead = false
    trainerDebutFor(p.entraineur).then((s) => { if (!dead) setDebut(debutVerdict(s)) })
    return () => { dead = true }
  }, [p.inedit, p.entraineur])
  // Contexte enrichi pour la fiche cheval : conditions du jour (verdicts) + allocation (catégorie).
  const horseCtx = { ...ctx, hippodrome: cond?.hippodrome, distance: cond?.distance, terrain: cond?.terrain, allocation: cond?.allocation }
  // Écurie en forme : taux de victoire récent de l'entraîneur (stat turf.bzh, factuelle).
  const ts = bzh?.horses?.find((h) => h.num === p.num)?.trainerStats
  const ecurieForme = ts?.tauxVictoire != null && ts.tauxVictoire >= 25 && (ts.courses || 0) >= 10 ? ts : null
  // Valeur « sous-coté » : cote marché vs cote du journaliste Equidia.
  const value = useMemo(() => coteValue(p.cote, eqNote?.coteJournaliste), [p.cote, eqNote])
  return {
    mv, history, layoff, profile, profileStrong: isProfileStrong(profile),
    hippoAff,
    affinity, affinityStrong: isAffinityStrong(affinity),
    futureAffinity, futureAffinityStrong: isAffinityStrong(futureAffinity),
    equip, horseCtx, ecurieForme, value, excuse, debut,
  }
}

// Pastilles signalétiques d'un partant (rentrée, équipement, écurie, profil, terrain,
// note Equidia). Renvoie null si rien à signaler. `className` stylise le conteneur.
function PartantChips({ ins, cond, outlook, eqNote, className = '' }) {
  const { layoff, equip, ecurieForme, profile, profileStrong, hippoAff, affinity, affinityStrong, futureAffinity, futureAffinityStrong, value, excuse, debut } = ins
  const hasAny = !!(layoff?.isReappearance || (layoff && layoff.days != null) || equip.length ||
    ecurieForme || profileStrong || hippoAff?.verdict || affinityStrong || futureAffinityStrong || eqNote?.note || value || excuse || debut)
  if (!hasAny) return null
  return (
    <span className={`inline-flex items-center gap-1 flex-wrap ${className}`}>
      {layoff?.isReappearance && (
        <span
          className="chip bg-gold-soft text-gold-deep text-[10px]"
          title={`Dernière course le ${layoff.lastDate}${
            layoff.record
              ? ` · sur ses rentrées passées : ${layoff.record.podiums}/${layoff.record.runs} placé(s), ${layoff.record.wins} gagné(s)`
              : ' · pas de rentrée passée connue'
          }`}
        >
          🌱 Rentrée {layoff.days} j
        </span>
      )}
      {layoff && !layoff.isReappearance && layoff.days != null && (
        <span
          className="chip bg-page text-muted border border-line text-[10px]"
          title={`Dernière course le ${layoff.lastDate} — ${layoff.days} jours de repos`}
        >
          ⏱ {layoff.days} j
        </span>
      )}
      {equip.map((e) => (
        <span
          key={e.label}
          className={`chip text-[10px] ${e.strong ? 'bg-green text-white' : 'bg-page text-muted border border-line'}`}
          title={e.title}
        >
          {e.label}
        </span>
      ))}
      {ecurieForme && (
        <span
          className="chip bg-rose-50 text-rose-700 text-[10px]"
          title={`Entraîneur en forme : ${ecurieForme.tauxVictoire}% de réussite sur ${ecurieForme.courses} courses récentes (stats turf.bzh)`}
        >
          🔥 Écurie {ecurieForme.tauxVictoire}%
        </span>
      )}
      {profileStrong && (
        <span className="chip bg-green text-white text-[10px]" title={profileTitle(profile, cond)}>
          🎯 Profil
        </span>
      )}
      {hippoAff?.verdict === 'love' && (
        <span
          className="chip bg-gold-soft text-gold-deep text-[10px]"
          title={hippoAffTitle(hippoAff, cond)}
        >
          ❤️ Hippodrome fétiche
        </span>
      )}
      {hippoAff?.verdict === 'hate' && (
        <span
          className="chip bg-rose-50 text-rose-700 text-[10px]"
          title={hippoAffTitle(hippoAff, cond)}
        >
          🚫 Bête noire
        </span>
      )}
      {affinityStrong && (
        <span
          className="chip bg-sky-100 text-sky-800 text-[10px]"
          title={`Sur ${affinity.label} : ${affinity.wins} victoire(s), ${affinity.podiums} placé(s) en ${affinity.runs} sortie(s)`}
        >
          💧 Aime ce terrain
        </span>
      )}
      {futureAffinityStrong && (
        <span
          className="chip bg-sky-100 text-sky-800 text-[10px]"
          title={`Terrain annoncé en évolution vers ${outlook.toShort} (météo) — sur ${futureAffinity.label} : ${futureAffinity.wins} victoire(s), ${futureAffinity.podiums} placé(s) en ${futureAffinity.runs} sortie(s)`}
        >
          {outlook.dir === 'worse' ? '🌧️' : '☀️'} Aime le terrain annoncé
        </span>
      )}
      {eqNote?.note && (
        <span className="chip bg-green-soft text-green-deep text-[10px]" title="Note Avant course Equidia disponible — déplier">
          📝 Avant course{eqNote.noteEquidia != null ? ` · note ${eqNote.noteEquidia}/5` : ''}
        </span>
      )}
      {value && (
        <span
          className="chip bg-violet-100 text-violet-800 text-[10px]"
          title={`La presse Equidia l'estime à ${value.coteJournaliste}/1 ; le marché le laisse à ${value.cote}/1 (×${value.ratio}). Sous-coté par le public.`}
        >
          💎 Sous-coté (presse {value.coteJournaliste}/1)
        </span>
      )}
      {excuse && (
        <span
          className="chip bg-amber-100 text-amber-800 text-[10px]"
          title={`Dernière sortie : ${excuse.label.toLowerCase()} — incident, pas un vrai classement. Mauvaise place à oublier.`}
        >
          🙈 À pardonner
        </span>
      )}
      {debut && (
        <span
          className={`chip text-[10px] ${debut.strong ? 'bg-green text-white' : 'bg-green-soft text-green'}`}
          title={`Cheval inédit : son écurie réussit ses débutants — ${Math.round(debut.place * 100)} % placés et ${Math.round(debut.win * 100)} % gagnants sur ${debut.debuts} premières sorties (index PMU 1 an).`}
        >
          🐣 Écurie qui lance bien
        </span>
      )}
    </span>
  )
}

// Pastille de mouvement de cote (▼/▲ + delta), partagée tableau/carte.
function CoteMove({ mv }) {
  if (!mv) return null
  return (
    <span
      className={`chip text-[10px] ${mv.direction === 'down' ? 'bg-green-soft text-green' : 'bg-rose-50 text-rose-700'}`}
      title={`Cote initiale ${fmtCote(mv.from)}${mv.moving ? ' · en mouvement' : ''}`}
    >
      {mv.direction === 'down' ? '▼' : '▲'} {mv.delta > 0 ? '+' : ''}{mv.delta}
      {mv.moving && ' ●'}
    </span>
  )
}

// Bloc déplié d'un partant (note Equidia, profil, 5 dernières courses, évolution cote),
// partagé tableau/carte.
function PartantExpanded({ p, ctx, cond, perfs, ins, eqNote }) {
  const { profile, hippoAff, history, mv } = ins
  return (
    <>
      {eqNote?.note && (
        <div className="mb-3 rounded-lg bg-green-soft/60 border border-green/20 p-3">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-xs font-semibold text-green-deep uppercase">📝 Avant course — Equidia</span>
            {eqNote.noteEquidia != null && <span className="chip bg-green text-white text-[10px]">Note {eqNote.noteEquidia}/5</span>}
            {eqNote.coteJournaliste != null && <span className="chip bg-gold-soft text-gold-deep text-[10px]">Cote presse {eqNote.coteJournaliste}</span>}
          </div>
          <p className="text-sm text-green-deep leading-relaxed">{eqNote.note}</p>
        </div>
      )}
      {profile && <CourseProfileBlock profile={profile} cond={cond} hippoAff={hippoAff} />}
      <div className="grid md:grid-cols-3 gap-4">
        <div className="md:col-span-2">
          <LastRaces history={history} perfsLoaded={!!perfs} nom={p.nom} />
        </div>
        <OddsTrend ctx={ctx} num={p.num} cote={p.cote} direction={mv?.direction} />
      </div>
    </>
  )
}

// Ligne de tableau d'un partant (desktop ≥ sm).
function PartantRow({ p, ctx, perfs, bzh, cond, hasValeur, decharge, outlook, soloJockey, eqNote, expanded, onExpand, openHorse }) {
  const ins = usePartantInsights(p, { ctx, perfs, cond, outlook, bzh, eqNote })
  const { mv, horseCtx } = ins
  const jkProps = soloJockey
    ? { className: 'text-rose-600 font-semibold', title: 'Ce jockey ne monte qu’une seule fois sur la réunion' }
    : {}
  const nCols = 8
  return (
    <>
      <tr className={`${p.nonPartant ? 'opacity-40 line-through' : ''} hover:bg-green-soft/40`}>
        <td className="td">
          <div className="flex items-center gap-1.5">
            <span className="num-badge">{p.num}</span>
            <Casaque url={p.casaque} alt={`Casaque ${p.nom}`} />
          </div>
        </td>
        <td className="td">
          <div className="inline-flex items-center gap-1.5 flex-wrap">
            <FollowStar nom={p.nom} size="text-base" />
            <HorseName nom={p.nom} onClick={() => openHorse(p.nom, { perfCtx: horseCtx })} className="uppercase tracking-tight" />
          </div>
          <div className="text-xs text-muted mt-0.5">
            <PersonName nom={p.jockey} kind="jockey" {...jkProps} />
            <span className="mx-1 text-line">/</span>
            <PersonName nom={p.entraineur} kind="entraineur" />
          </div>
          <PartantChips ins={ins} cond={cond} outlook={outlook} eqNote={eqNote} className="mt-1" />
        </td>
        <td className="td hidden sm:table-cell text-center text-sm whitespace-nowrap leading-tight">
          {p.sexe || '—'}<br /><span className="text-muted">{p.age ?? ''}</span>
        </td>
        <td className="td hidden sm:table-cell text-sm">{p.corde ?? '—'}</td>
        <td className="td hidden md:table-cell text-sm whitespace-nowrap leading-tight">
          {hasValeur && (
            <div className="font-semibold">{p.valeur != null ? String(p.valeur).replace('.', ',') : '—'}</div>
          )}
          <div className={hasValeur ? 'text-muted' : ''}>
            {p.poids != null ? p.poids + ' kg' : '—'}
            {decharge && (
              <span
                className="chip bg-gold-soft text-gold-deep text-[10px] ml-1"
                title={`Décharge de ${String(decharge).replace('.', ',')} kg (réduction de poids accordée au jockey/apprenti), déduite des valeurs handicap`}
              >
                −{String(decharge).replace('.', ',')}
              </span>
            )}
          </div>
        </td>
        <td className="td hidden lg:table-cell text-xs text-muted font-mono">{p.musique}</td>
        <td className="td">
          <div className="flex items-center gap-1.5">
            <span className="font-bold gold-text">{fmtCote(p.cote)}</span>
            <CoteMove mv={mv} />
          </div>
        </td>
        <td className="td">
          <button onClick={onExpand} className="text-muted hover:text-green" title="5 dernières courses">
            {expanded ? '▴' : '▾'}
          </button>
        </td>
      </tr>
      {expanded && (
        <tr>
          <td colSpan={nCols} className="td bg-page/60">
            <PartantExpanded p={p} ctx={ctx} cond={cond} perfs={perfs} ins={ins} eqNote={eqNote} />
          </td>
        </tr>
      )}
    </>
  )
}

// Carte d'un partant (mobile < sm) : lisible au pouce, cote bien visible, dépliage
// pleine largeur. Toute la zone droite (cote + chevron) est une grande cible tactile.
function PartantCard({ p, ctx, perfs, bzh, cond, decharge, outlook, soloJockey, eqNote, expanded, onExpand, openHorse }) {
  const ins = usePartantInsights(p, { ctx, perfs, cond, outlook, bzh, eqNote })
  const { mv, horseCtx } = ins
  const jkProps = soloJockey
    ? { className: 'text-rose-600 font-semibold', title: 'Ce jockey ne monte qu’une seule fois sur la réunion' }
    : {}
  const struck = p.nonPartant ? 'line-through' : ''
  return (
    <li className={p.nonPartant ? 'opacity-50' : ''}>
      <div className="px-3 py-3">
        <div className="flex items-start gap-2.5">
          <span className={`num-badge h-8 w-8 text-sm shrink-0 ${struck}`}>{p.num}</span>
          <Casaque url={p.casaque} alt={`Casaque ${p.nom}`} size="h-7 w-7" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <FollowStar nom={p.nom} size="text-lg" />
              <HorseName nom={p.nom} onClick={() => openHorse(p.nom, { perfCtx: horseCtx })} className={`min-w-0 truncate ${struck}`} />
            </div>
            <div className="text-xs text-muted flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
              <PersonName nom={p.jockey} kind="jockey" {...jkProps} />
              {p.poids != null && (
                <span>
                  {p.poids} kg
                  {decharge ? <span className="text-gold-deep"> (−{String(decharge).replace('.', ',')})</span> : ''}
                </span>
              )}
              {p.valeur != null && <span>Val. <span className="font-semibold text-ink">{String(p.valeur).replace('.', ',')}</span></span>}
              {p.corde != null && <span>Corde {p.corde}</span>}
            </div>
          </div>
          <button
            onClick={onExpand}
            className="shrink-0 flex flex-col items-end justify-center min-w-[60px] min-h-[44px] -my-1 pl-2"
            title="Voir les 5 dernières courses"
            aria-expanded={expanded}
          >
            <span className="font-bold gold-text text-base leading-none">{fmtCote(p.cote)}</span>
            <CoteMove mv={mv} />
            <span className="text-[11px] text-muted mt-1 whitespace-nowrap">{expanded ? 'Replier ▴' : 'Détails ▾'}</span>
          </button>
        </div>
        <PartantChips ins={ins} cond={cond} outlook={outlook} eqNote={eqNote} className="mt-2" />
      </div>
      {expanded && (
        <div className="px-3 pb-3 pt-3 bg-page/50 border-t border-line">
          <PartantExpanded p={p} ctx={ctx} cond={cond} perfs={perfs} ins={ins} eqNote={eqNote} />
        </div>
      )}
    </li>
  )
}

// Pictogramme météo déduit du libellé de nébulosité PMU.
function meteoEmoji(ciel) {
  const c = (ciel || '').toLowerCase()
  if (/orage/.test(c)) return '⛈️'
  if (/neige/.test(c)) return '❄️'
  if (/pluie|averse|bruine/.test(c)) return '🌧️'
  if (/brouillard|brume/.test(c)) return '🌫️'
  if (/couvert/.test(c)) return '☁️'
  if (/peu nuageux|éclaircie|variable/.test(c)) return '🌤️'
  if (/nuageux/.test(c)) return '⛅'
  if (/soleil|dégagé|ensoleillé|clair/.test(c)) return '☀️'
  return '🌡️'
}

// Bandeau conditions de course : météo réelle (réunion) + état du terrain (galop).
function RaceConditions({ meteo, terrain, outlook }) {
  return (
    <div className="px-4 py-2 flex flex-wrap items-center gap-2 border-b border-line bg-page/40 text-sm">
      {outlook && (
        <span
          className={`chip ${outlook.dir === 'worse' ? 'bg-sky-100 text-sky-800' : 'bg-gold-soft text-gold-deep'}`}
          title={`Prévision : ${outlook.ciel || 'météo annoncée'} — le terrain devrait évoluer de ${outlook.from.label.replace(/^terrain /, '')} vers ${outlook.toShort}. Indicatif (météo prévisionnelle PMU).`}
        >
          {outlook.dir === 'worse' ? '🌧️' : '☀️'} Terrain : évolution annoncée vers {outlook.toShort}
        </span>
      )}
      {meteo && (
        <span className="chip bg-surface border border-line" title={meteo.cielLong}>
          {meteoEmoji(meteo.cielCourt)} {meteo.cielCourt}
          {meteo.temperature != null && <span className="font-semibold ml-1">{meteo.temperature}°</span>}
          {meteo.vent != null && <span className="text-muted ml-1">· 💨 {meteo.vent} km/h {meteo.directionVent}</span>}
        </span>
      )}
      {terrain?.intitule && (
        <span
          className="chip bg-green-soft text-green"
          title={`Pénétromètre ${terrain.valeur ?? '—'}${terrain.heureMesure ? ' · mesuré à ' + terrain.heureMesure.slice(11, 16) : ''}${terrain.commentaire ? ' · ' + terrain.commentaire : ''}`}
        >
          Terrain : {terrain.intitule}{terrain.valeur ? ` (${terrain.valeur})` : ''}
        </span>
      )}
      {terrain?.typePiste && (
        <span className="chip bg-surface border border-line text-muted">Piste {terrain.typePiste.toLowerCase()}</span>
      )}
    </div>
  )
}

// --- Conditions complètes de la course (100% PMU) ----------------------------
const CATEGORIE_LBL = {
  GROUPE_I: 'Groupe I', GROUPE_II: 'Groupe II', GROUPE_III: 'Groupe III',
  LISTED: 'Listed', HANDICAP: 'Handicap', A_RECLAMER: 'À réclamer',
}
function prettyCategorie(c) {
  if (!c) return null
  return CATEGORIE_LBL[c] || c.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (m) => m.toUpperCase())
}
function prettyCorde(c) {
  if (!c) return null
  if (c === 'CORDE_DROITE') return 'Corde à droite'
  if (c === 'CORDE_GAUCHE') return 'Corde à gauche'
  return c.replace(/_/g, ' ').toLowerCase()
}
// dureeCourse (ms) -> « 2'03"52 » (minutes, secondes, centièmes).
function fmtChrono(ms) {
  if (!ms || ms <= 0) return null
  const cs = Math.round(ms / 10)
  const min = Math.floor(cs / 6000)
  const sec = Math.floor((cs % 6000) / 100)
  const cent = cs % 100
  return `${min}'${String(sec).padStart(2, '0')}"${String(cent).padStart(2, '0')}`
}
const money = (n) => (n != null ? Number(n).toLocaleString('fr-FR') : null)

function CourseConditions({ detail }) {
  const cat = prettyCategorie(detail.categorieParticularite)
  const corde = prettyCorde(detail.corde)
  const chrono = fmtChrono(detail.dureeCourse)
  const speed = raceSpeed(detail.dureeCourse, detail.distance)
  const repartition = [
    detail.montantOffert1er, detail.montantOffert2eme, detail.montantOffert3eme,
    detail.montantOffert4eme, detail.montantOffert5eme,
  ].filter((x) => x != null && x > 0)
  const total = detail.montantPrix || detail.montantTotalOffert
  const conditionsTxt = (detail.conditions || '').trim()
  const hasAny = cat || corde || chrono || total || detail.nombreDeclaresPartants || conditionsTxt
  if (!hasAny) return null

  return (
    <div className="px-4 py-2 border-b border-line bg-page/30 text-sm space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        {cat && <span className="chip bg-gold-soft text-gold-deep font-semibold">{cat}</span>}
        {corde && <span className="chip bg-surface border border-line">{corde}</span>}
        {detail.nombreDeclaresPartants > 0 && (
          <span className="chip bg-surface border border-line">{detail.nombreDeclaresPartants} partants définitifs</span>
        )}
        {chrono && (
          <span className="chip bg-green-soft text-green" title="Temps du 1er">⏱ Temps du 1er : {chrono}</span>
        )}
        {speed && (
          <span
            className="chip bg-green-soft text-green"
            title="Vitesse moyenne du 1er — niveau chronométrique de la course (comparable entre hippodromes)"
          >
            🚀 {speed.kmh.toFixed(1).replace('.', ',')} km/h · réduction {fmtReductionKm(speed.secPerKm)}/km
          </span>
        )}
      </div>
      {total > 0 && (
        <div className="text-green-deep">
          <span className="font-semibold">Allocation : {money(total)} €</span>
          {repartition.length > 0 && (
            <span className="text-muted"> ({repartition.map(money).join(', ')})</span>
          )}
        </div>
      )}
      {conditionsTxt && (
        <details className="rounded-lg bg-surface border border-line p-2">
          <summary className="text-xs font-semibold text-green-deep uppercase cursor-pointer">📋 Conditions de la course</summary>
          <p className="text-sm text-ink leading-relaxed mt-2 whitespace-pre-line">{conditionsTxt}</p>
        </details>
      )}
    </div>
  )
}

// Signaux de marché et de dernière minute : forfaits (non-partants) + plus gros
// mouvements de cote observés. Masqué si rien à signaler.
function RaceSignals({ parts, ctx, status }) {
  const nonPartants = parts.filter((p) => p.nonPartant)
  const chgtJockey = parts.filter((p) => p.driverChange && !p.nonPartant)
  const movers = status !== 'terminee' ? oddsMovers(ctx.pmuDate, ctx.R, ctx.C, parts) : []
  if (!nonPartants.length && !chgtJockey.length && !movers.length) return null
  return (
    <div className="px-4 pt-3 space-y-2">
      {nonPartants.length > 0 && (
        <div className="rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-sm px-3 py-2">
          🚫 <b>{nonPartants.length} non-partant{nonPartants.length > 1 ? 's' : ''}</b> :{' '}
          {nonPartants.map((p) => `${p.num} ${p.nom}`).join(' · ')}
        </div>
      )}
      {chgtJockey.length > 0 && (
        <div className="rounded-lg bg-gold-soft border border-line text-gold-deep text-sm px-3 py-2">
          🔄 <b>Changement de jockey de dernière minute</b> :{' '}
          {chgtJockey.map((p) => `${p.num} ${p.nom}`).join(' · ')}
        </div>
      )}
      {movers.length > 0 && (
        <div className="rounded-lg bg-green-soft/60 border border-line text-sm px-3 py-2">
          <span className="font-semibold text-green-deep">💰 Mouvements de cote</span>{' '}
          <span className="text-muted text-xs">(signal du marché)</span>
          <div className="mt-1 flex flex-wrap gap-2">
            {movers.map((m) => (
              <span
                key={m.num}
                className={`chip text-[11px] ${m.direction === 'down' ? 'bg-green-soft text-green' : 'bg-rose-50 text-rose-700'}`}
                title={`Cote initiale ${fmtCote(m.from)} → ${fmtCote(m.cote)}${m.moving ? ' · en mouvement' : ''}`}
              >
                {m.direction === 'down' ? '▼' : '▲'} {m.num} {m.nom} ({m.delta > 0 ? '+' : ''}{m.delta})
                {m.moving && ' ●'}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

// Sparkline d'évolution de la cote d'un partant (relevés depuis l'ouverture).
function OddsTrend({ ctx, num, direction }) {
  const hist = oddsHistory(ctx.pmuDate, ctx.R, ctx.C, num)
  if (!hist || hist.length < 2) {
    return (
      <div className="text-xs text-muted">
        <div className="font-semibold uppercase mb-1">Évolution de la cote</div>
        Pas encore assez de relevés (la cote est suivie tant que l'app reste ouverte sur la course).
      </div>
    )
  }
  return (
    <div>
      <div className="text-xs font-semibold text-muted uppercase mb-1">Évolution de la cote ({hist.length} relevés)</div>
      <OddsSparkline data={hist} direction={direction} />
    </div>
  )
}

// Nom de jockey / entraîneur cliquable vers sa fiche (résolue via Geny).
// Panneau unifié « Stats hippodrome » : classement des cordes (TurfData) +
// meilleurs jockeys/entraîneurs sur la piste (index PMU Supabase, si alimenté).
// Masqué entièrement si ni cordes ni index n'ont quoi que ce soit à montrer.
// Sectionnels McLloyd parsés (France Galop) : vitesse de fin (dernier 600m) par
// cheval + flag « à racheter » (a fini bien plus fort que ne dit son rang). Trié
// par rang d'arrivée. La pointe de vitesse de fin la plus rapide est mise en avant.
// Bandeau « train de la course » déduit des sectionnels du vainqueur (cf.
// computePace côté serveur). Donne le contexte qui qualifie les pointes de fin :
// petit train = finisseurs flattés ; train soutenu = finir fort a une vraie valeur.
const PACE_UI = {
  lent: {
    icon: '🐢', label: 'Petit train',
    desc: 'Course lancée lentement, sprint final : les finisseurs sont flattés, les chevaux de tête à recréditer.',
    cls: 'bg-amber-50 border-amber-200 text-amber-800',
  },
  regulier: {
    icon: '➖', label: 'Train régulier',
    desc: 'Allure homogène : l’arrivée reflète assez fidèlement la valeur du jour.',
    cls: 'bg-page border-line text-muted',
  },
  rapide: {
    icon: '🔥', label: 'Train soutenu',
    desc: 'Course menée vite : finir fort ici a une vraie valeur, les chevaux de tête ont pu craquer.',
    cls: 'bg-sky-50 border-sky-200 text-sky-800',
  },
}
function PaceBanner({ pace }) {
  const ui = PACE_UI[pace.profile]
  if (!ui) return null
  return (
    <div className={`mb-3 rounded-lg border px-3 py-2 text-sm ${ui.cls}`}>
      <span className="font-semibold">{ui.icon} {ui.label}</span>
      <span className="ml-1">— {ui.desc}</span>
      <div className="text-[11px] opacity-80 mt-0.5">
        Vainqueur : {pace.earlySpeed} m/s avant les 600m, {pace.finishSpeed} m/s sur le finish
        {' '}(ratio {pace.ratio}). Déduit des sectionnels — 100 % données réelles.
      </div>
    </div>
  )
}

function Sectionnels({ data, openHorse }) {
  const runners = (data.runners || []).filter((r) => !r.np)
  if (!runners.length) return null
  const closers = runners.filter((r) => r.closer)
  const pace = data.pace || null
  const bestD600 = Math.min(...runners.filter((r) => r.derniers600mSec != null).map((r) => r.derniers600mSec))
  const ordered = [...runners].sort((a, b) => (a.rang ?? 99) - (b.rang ?? 99))
  const fmtD600 = (s) => (s == null ? '—' : `${s.toFixed(2)}s`)

  return (
    <Section title="⏱️ Sectionnels McLloyd — vitesse de fin">
      <p className="text-xs text-muted mb-3">
        Données de tracking officielles France Galop. Le <b>dernier 600m</b> mesure la vitesse de fin : plus il est court,
        plus le cheval a fini fort. <span className="text-green-deep font-semibold">⭐ À racheter</span> = a fini parmi
        les plus rapides mais a été battu (finisseur lancé trop tard / enfermé). 100 % données réelles.
      </p>

      {pace && <PaceBanner pace={pace} />}

      {closers.length > 0 && (
        <div className="mb-3 rounded-lg bg-green-soft/50 border border-green/30 px-3 py-2 text-sm">
          <span className="font-semibold text-green-deep">⭐ À racheter : </span>
          {closers.map((r, i) => (
            <span key={r.num}>
              {i > 0 && ', '}
              <b>{r.cheval}</b> ({r.rang}<sup>e</sup>, fin n°{r.finishSpeedRank}
              {r.closerQuality === 'fort' && ' · valeur sûre'}
              {r.closerQuality === 'nuance' && ' · à nuancer'})
            </span>
          ))}
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr>
              <th className="th">Arr.</th>
              <th className="th">Cheval</th>
              <th className="th" title="Vitesse maximale atteinte">V. max</th>
              <th className="th" title="Temps sur les 600 derniers mètres (vitesse de fin)">Dern. 600m</th>
              <th className="th hidden sm:table-cell" title="Classement sur la vitesse de fin">Rg. fin</th>
              <th className="th hidden md:table-cell" title="Distance parcourue vs le 1er (négatif = a pris la corde / moins de terrain)">Parcouru</th>
            </tr>
          </thead>
          <tbody>
            {ordered.map((r) => (
              <tr key={r.num} className={`hover:bg-green-soft/40 ${r.closer ? 'bg-green-soft/40' : ''}`}>
                <td className="td text-muted">{r.rang ?? '—'}</td>
                <td className="td">
                  <span className="inline-flex items-center gap-1.5">
                    <HorseName nom={r.cheval} onClick={() => openHorse(r.cheval)} className="font-semibold uppercase tracking-tight" />
                    {r.closer && (
                      <Badge
                        className={r.closerQuality === 'nuance' ? 'bg-amber-100 text-amber-800' : 'bg-green text-white'}
                        title={
                          r.closerQuality === 'fort'
                            ? 'A fini fort dans un train soutenu — vraie valeur'
                            : r.closerQuality === 'nuance'
                            ? 'A fini fort mais dans un petit train (sit-and-sprint) — à nuancer'
                            : undefined
                        }
                      >
                        ⭐ à racheter
                      </Badge>
                    )}
                    {r.topSpeed && <Badge className="bg-gold text-ink">⚡ pointe</Badge>}
                  </span>
                </td>
                <td className="td text-muted">{r.vitesseMax != null ? `${r.vitesseMax} km/h` : '—'}</td>
                <td className={`td font-semibold ${r.derniers600mSec === bestD600 ? 'gold-text' : ''}`}>{fmtD600(r.derniers600mSec)}</td>
                <td className="td hidden sm:table-cell text-muted">{r.finishSpeedRank ? `${r.finishSpeedRank}e` : '—'}</td>
                <td className="td hidden md:table-cell text-muted">{r.parcouruVs1er != null ? r.parcouruVs1er.toFixed(2) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  )
}

function HippodromeStats({ hippodrome, distance }) {
  const [cordesAvail, setCordesAvail] = useState(undefined) // undefined = en cours
  const [idx, setIdx] = useState(null)

  useEffect(() => {
    let dead = false
    setIdx(null)
    setCordesAvail(undefined)
    if (historyConfigured() && hippodrome) {
      hippodromeStats(hippodrome).then((d) => !dead && setIdx(d)).catch(() => {})
    }
    return () => { dead = true }
  }, [hippodrome])

  const idxConfigured = historyConfigured()
  const idxHasRanks = !!(idx?.available && idx.courses > 0)
  const idxEmpty = !!(idxConfigured && idx?.available && !idx.courses)

  // Plus rien à montrer (cordes indispo connues + index sans rien) → on masque.
  if (cordesAvail === false && !idxConfigured) return null
  if (cordesAvail === false && idxConfigured && idx && !idxHasRanks && !idxEmpty) return null

  const sep = cordesAvail ? 'mt-4 pt-4 border-t border-line' : ''
  return (
    <Section
      title={`📊 Stats hippodrome — ${hippodrome}`}
      right={idxHasRanks && <Badge className="bg-green-soft text-green">{idx.courses} courses indexées</Badge>}
    >
      <CourseCordesInner hippodrome={hippodrome} distance={distance} onAvail={setCordesAvail} />

      {idxHasRanks && (
        <div className={sep}>
          <div className="grid md:grid-cols-2 gap-4">
            <PersonRank title="Meilleurs jockeys (index PMU)" rows={idx.topJockeys} kind="jockey" />
            <PersonRank title="Meilleurs entraîneurs (index PMU)" rows={idx.topEntraineurs} kind="entraineur" />
          </div>
          <p className="text-[10px] text-muted mt-2">Sur les courses indexées de cette piste · victoires (taux) sur ≥ 5 partances.</p>
        </div>
      )}
      {idxEmpty && (
        <p className={`text-sm text-muted ${sep}`}>
          Pas encore de stats jockeys/entraîneurs : lancez l'indexeur PMU (<code>server/indexer.mjs</code>) pour cette piste.
        </p>
      )}
    </Section>
  )
}

function PersonRank({ title, rows, kind }) {
  if (!rows?.length) return (
    <div>
      <div className="text-xs font-semibold text-green-deep uppercase mb-1">{title}</div>
      <p className="text-sm text-muted">Pas assez de données indexées.</p>
    </div>
  )
  return (
    <div>
      <div className="text-xs font-semibold text-green-deep uppercase mb-1">{title}</div>
      <table className="w-full">
        <tbody>
          {rows.map((r) => (
            <tr key={r.label}>
              <td className="td py-0.5 text-sm"><PersonName nom={r.label} kind={kind} /></td>
              <td className="td py-0.5 text-right text-sm font-semibold gold-text whitespace-nowrap">{r.wins} v.</td>
              <td className="td py-0.5 text-right text-xs text-muted whitespace-nowrap">{Math.round(r.taux * 100)}% · {r.runs} c.</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// Dernières courses du cheval, en cartes façon PMU/Equidia (5 dernières). Clic =
// déroule l'arrivée complète en place ; bouton = page complète de la course.
function LastRaces({ history, perfsLoaded, nom }) {
  return (
    <div className="py-1">
      <div className="text-xs font-semibold text-muted uppercase mb-2">Dernières courses</div>
      <RaceHistory
        hist={history}
        nom={nom}
        loading={!perfsLoaded}
        limit={5}
        emptyHint="Aucune performance détaillée publiée par PMU pour ce cheval."
      />
    </div>
  )
}

// --- Profil de parcours (historique du cheval × conditions de la course) ------
function isProfileStrong(profile) {
  if (!profile) return false
  const ok = (s) => s && s.runs >= 2 && s.podiums / s.runs >= 0.5
  return ok(profile.hippodrome) || (profile.distance && profile.distance.runs >= 3 && profile.distance.podiums / profile.distance.runs >= 0.5)
}

function profileTitle(profile, cond) {
  if (!profile) return ''
  const bits = []
  if (profile.hippodrome) bits.push(`À ${cond.hippodrome} : ${profile.hippodrome.podiums}/${profile.hippodrome.runs} placé(s), ${profile.hippodrome.wins} V`)
  if (profile.distance) bits.push(`Sur ${profile.bucket} : ${profile.distance.podiums}/${profile.distance.runs} placé(s), ${profile.distance.wins} V`)
  return bits.join(' · ')
}

function hippoAffTitle(a, cond) {
  if (!a) return ''
  const here = Math.round(a.hereRate * 100)
  const base = Math.round(a.baseline * 100)
  const lead = a.verdict === 'love' ? 'Adore' : 'N’aime pas'
  return `${lead} ${cond.hippodrome} : ${a.podiums}/${a.runs} placé(s) (${here}%) contre ${base}% ailleurs dans sa carrière`
}

function ProfTally({ label, s }) {
  if (!s) return null
  const pct = Math.round((s.podiums / s.runs) * 100)
  const cls = pct >= 50 ? 'text-green' : pct > 0 ? 'text-gold-deep' : 'text-muted'
  return (
    <div className="flex items-center gap-2">
      <span className="text-xs text-muted w-32 truncate">{label}</span>
      <span className={`text-sm font-semibold ${cls}`}>{s.podiums}/{s.runs} placé</span>
      <span className="text-xs text-muted">· {s.wins} V · {pct}%</span>
    </div>
  )
}

function CourseProfileBlock({ profile, cond, hippoAff }) {
  if (!profile?.hippodrome && !profile?.distance) return null
  return (
    <div className="mb-3 rounded-lg border border-line bg-surface px-3 py-2 inline-block">
      <div className="text-xs font-semibold text-muted uppercase mb-1">🎯 Profil sur cette course</div>
      <div className="space-y-0.5">
        <ProfTally label={`À ${cond.hippodrome}`} s={profile.hippodrome} />
        <ProfTally label={`Sur ${profile.bucket || 'cette distance'}`} s={profile.distance} />
      </div>
      {hippoAff?.verdict && (
        <div className={`mt-1.5 text-xs ${hippoAff.verdict === 'love' ? 'text-gold-deep' : 'text-rose-700'}`}>
          {hippoAff.verdict === 'love' ? '❤️ Hippodrome fétiche' : '🚫 Bête noire'} —{' '}
          {Math.round(hippoAff.hereRate * 100)}% placé ici contre {Math.round(hippoAff.baseline * 100)}% ailleurs
        </div>
      )}
    </div>
  )
}

function Resultats({ arrivee, parts, openHorse, ctx, report }) {
  return (
    <div className="px-4 pt-3">
      <h3 className="heading text-sm text-green-deep mb-2">🏁 Arrivée officielle</h3>
      {report?.photo && (
        <a
          href={report.photoOriginal || report.photo}
          target="_blank"
          rel="noreferrer"
          className="block mb-3"
          title="Voir la photo d'arrivée en grand"
        >
          <img
            src={report.photo}
            alt="Photo d'arrivée"
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={(e) => { e.currentTarget.parentElement.style.display = 'none' }}
            className="w-full max-w-2xl rounded-lg border border-line"
          />
        </a>
      )}
      {report?.commentaire && (
        <div className="mb-3 rounded-lg bg-green-soft/60 border border-green/20 p-3 text-sm text-green-deep leading-relaxed">
          {report.commentaire}
        </div>
      )}
      <div className="overflow-x-auto">
      <table className="w-full">
        <thead>
          <tr><th className="th w-14">Place</th><th className="th w-10">N°</th><th className="th">Cheval</th><th className="th hidden sm:table-cell">Jockey</th><th className="th">Cote</th></tr>
        </thead>
        <tbody>
          {arrivee.map((a) => {
            const p = parts.find((x) => x.num === a.num)
            const unlucky = p?.commentaire ? unluckyRun(p.commentaire) : null
            const flag = unlucky?.follow && a.position !== 1
            return (
              <Fragment key={a.position}>
                <tr className={a.position === 1 ? 'bg-gold-soft/60' : flag ? 'bg-green-soft/40' : ''}>
                  <td className="td"><PosBadge pos={a.position} /></td>
                  <td className="td"><span className="num-badge">{a.num}</span></td>
                  <td className="td">
                    {p ? (
                      <span className="inline-flex items-center gap-1.5 flex-wrap">
                        <Casaque url={p.casaque} alt={`Casaque ${p.nom}`} size="h-5 w-5" />
                        <FollowStar nom={p.nom} />
                        <HorseName nom={p.nom} onClick={() => openHorse(p.nom, { perfCtx: ctx })} />
                        {flag && (
                          <span className="chip bg-green text-white text-[10px]" title={`À suivre : ${unlucky.reasons.join(' · ')} (commentaire d'après-course PMU)`}>
                            🍀 À suivre
                          </span>
                        )}
                      </span>
                    ) : '—'}
                  </td>
                  <td className="td hidden sm:table-cell text-sm"><PersonName nom={p?.jockey} kind="jockey" /></td>
                  <td className="td font-semibold gold-text">{p?.cote != null ? fmtCote(p.cote) : '—'}</td>
                </tr>
                {p?.commentaire && (
                  <tr className={a.position === 1 ? 'bg-gold-soft/60' : flag ? 'bg-green-soft/40' : ''}>
                    <td className="td"></td>
                    <td className="td" colSpan={4}>
                      <p className={`text-xs leading-relaxed pb-1 ${flag ? 'text-green-deep' : 'text-muted italic'}`}>{p.commentaire}</p>
                    </td>
                  </tr>
                )}
              </Fragment>
            )
          })}
        </tbody>
      </table>
      </div>
    </div>
  )
}

const PARI_LABELS = {
  E_SIMPLE_GAGNANT: 'Simple Gagnant', E_SIMPLE_PLACE: 'Simple Placé',
  E_COUPLE_GAGNANT: 'Couplé Gagnant', E_COUPLE_PLACE: 'Couplé Placé', E_COUPLE_ORDRE: 'Couplé Ordre',
  E_DEUX_SUR_QUATRE: '2 sur 4', E_TRIO: 'Trio', E_TRIO_ORDRE: 'Trio Ordre',
  E_MINI_MULTI: 'Mini Multi', E_MULTI: 'Multi', E_PICK5: 'Pick 5', E_SUPER_QUATRE: 'Super 4',
  E_TIERCE: 'Tiercé', E_QUARTE_PLUS: 'Quarté+', E_QUINTE_PLUS: 'Quinté+',
}

// Rapports définitifs PMU réels (dividende pour 1 €), repliable, chargés à la demande.
function RapportsPanel({ pmuDate, R, C }) {
  const [open, setOpen] = useState(false)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const toggle = () => {
    const next = !open
    setOpen(next)
    if (next && data == null) {
      setLoading(true)
      getRapports(pmuDate, R, C)
        .then((d) => setData(Array.isArray(d) ? d : []))
        .finally(() => setLoading(false))
    }
  }
  return (
    <>
      <button onClick={toggle} className="btn-ghost text-sm" title="Rapports définitifs PMU">
        💶 Rapports définitifs {open ? '▴' : '▾'}
      </button>
      {open && (
        <div className="w-full mt-1 rounded-lg border border-line bg-surface p-3">
          {loading && <Spinner label="Rapports…" />}
          {!loading && (!data || !data.length) && (
            <p className="text-sm text-muted">Rapports définitifs non encore publiés pour cette course.</p>
          )}
          {!loading && data && data.length > 0 && (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-3">
              {data.map((fam) => (
                <div key={fam.typePari}>
                  <div className="text-xs font-semibold text-green-deep uppercase mb-1">
                    {PARI_LABELS[fam.typePari] || fam.typePari}
                  </div>
                  <table className="w-full">
                    <tbody>
                      {(fam.rapports || []).map((rp, i) => (
                        <tr key={i}>
                          <td className="td py-0.5 font-mono text-xs whitespace-nowrap">{rp.combinaison}</td>
                          <td className="td py-0.5 text-[10px] text-muted">{rp.libelle || ''}</td>
                          <td className="td py-0.5 text-right font-semibold gold-text whitespace-nowrap">
                            {rp.dividendePourUnEuro != null ? euros(rp.dividendePourUnEuro / 100) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          )}
          <p className="text-[10px] text-muted mt-2">Dividende pour une mise de 1 € · rapports définitifs PMU (INTERNET).</p>
        </div>
      )}
    </>
  )
}
