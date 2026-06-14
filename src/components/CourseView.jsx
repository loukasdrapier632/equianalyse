// Vue d'une course : partants réels, cotes + mouvements, résultats, notation.
import { useEffect, useMemo, useState, Fragment } from 'react'
import {
  getParticipants, getOrdreArrivee, getPerformances, getCourse, getProgramme,
  normParticipant, parseArrivee, extractHorseHistory, disciplineLabel,
  reunionMeteo, normTerrain, normRaceReport, equipementChips, getRapports,
  flattenProgramme, computeDecharges, handicapWeightRanks, getFullPastRace,
} from '../services/pmu.js'
import { hippodromeStats, historyConfigured } from '../services/history.js'
import { hhmm, raceStatus, pmuToIso } from '../utils/dates.js'
import { metres, cote as fmtCote, euros } from '../utils/format.js'
import { indexParticipants, indexResult } from '../services/horsesDB.js'
import { recordOdds, oddsMovement, oddsHistory, oddsMovers } from '../services/odds.js'
import { confidenceScore, scoreBadge } from '../services/score.js'
import { layoffInfo, courseProfile, formScore, terrainAffinity, isAffinityStrong, classMove, engagementHandicap, terrainOutlook, unluckyRun, raceSpeed, fmtReductionKm } from '../services/stats.js'
import { equidiaCourseUrl, EQUIDIA_GRAND_DIRECT } from '../services/equidia.js'
import { bzhCourse, equidiaNotes, trackingReport } from '../services/external.js'
import { eloRank } from '../services/score.js'
import { useApp } from './AppContext.jsx'
import { Spinner, ErrorBanner, HorseName, FollowStar, PosBadge, StatusChip, Casaque, PersonName, Section, Badge } from './ui.jsx'
import { OddsSparkline } from './charts.jsx'
import RaceRating from './RaceRating.jsx'
import { CourseCordesInner } from './CordesPanel.jsx'
import TurfostatsPanel from './TurfostatsPanel.jsx'

// Formate une proportion 0..1 en pourcentage lisible (ex. 0.78 -> « 78 % »).
const pct01 = (x) => `${Math.round((x || 0) * 100)} %`

export default function CourseView({ course }) {
  const { pmuDate, R, C } = course
  const { pop, openHorse, openReplay, openCourse } = useApp()
  const [siblings, setSiblings] = useState(null)
  const [parts, setParts] = useState(null)
  const [arrivee, setArrivee] = useState(null)
  const [perfs, setPerfs] = useState(null)
  const [error, setError] = useState(null)
  const [showScore, setShowScore] = useState(false)
  const [expanded, setExpanded] = useState(null)
  const [bzh, setBzh] = useState(null)
  const [meteo, setMeteo] = useState(null)
  const [terrain, setTerrain] = useState(null)
  const [report, setReport] = useState(null)
  const [detail, setDetail] = useState(null) // détail course PMU brut (conditions, allocation…)
  const [tracking, setTracking] = useState(null) // rapport tracking FG : {available, url}
  const [eq, setEq] = useState(null) // notes Avant course Equidia : {notes:{num:{...}}, presentation}

  const status = raceStatus(course.heure, !!arrivee)

  useEffect(() => {
    let dead = false
    async function load(fresh) {
      try {
        const pData = await getParticipants(pmuDate, R, C, { fresh })
        if (dead || !pData) {
          if (!pData) setError('Partants indisponibles (API PMU injoignable).')
          return
        }
        const normed = (pData.participants || []).map(normParticipant)
        setParts(normed)
        setError(null)
        recordOdds(pmuDate, R, C, normed)
        indexParticipants(normed, {
          pmuDate, R, C, hippodrome: course.hippodrome, heure: course.heure,
          future: raceStatus(course.heure, false) === 'avenir',
        })
        const arr = await getOrdreArrivee(pmuDate, R, C)
        if (dead) return
        if (arr?.ordreArrivee?.length) {
          setArrivee(parseArrivee(arr))
          indexResult(normed, parseArrivee(arr), { pmuDate, R, C, hippodrome: course.hippodrome })
        }
      } catch (e) {
        if (!dead) setError('Erreur PMU : ' + e.message)
      }
    }
    load(false)
    getPerformances(pmuDate, R, C).then((d) => !dead && setPerfs(d))
    bzhCourse(pmuDate, R, C).then((d) => !dead && d?.available && setBzh(d))
    // Notes « Avant course » Equidia — on les retient seulement si l'hippodrome
    // Equidia correspond (garde-fou contre un éventuel décalage de numérotation).
    const normH = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '')
    equidiaNotes(pmuDate, R, C).then((d) => {
      if (dead || !d?.available) return
      const a = normH(d.hippodrome), b = normH(course.hippodrome)
      if (a && b && !(a.includes(b) || b.includes(a))) return
      const map = {}
      ;(d.notes || []).forEach((n) => { map[n.num] = n })
      setEq({ notes: map, presentation: d.presentation || '' })
    })
    // Météo réelle (niveau réunion) depuis le programme + terrain depuis le détail de course.
    // On en profite pour récupérer les courses voisines de la réunion (navigation ◀ ▶).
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
      }
    }).catch(() => {})
    // Cotes : rafraîchissement 2 min tant que la course n'est pas partie.
    const t = setInterval(() => {
      if (raceStatus(course.heure, false) !== 'terminee') load(true)
      else if (!arrivee) load(true) // tenter l'arrivée
    }, 2 * 60e3)
    return () => { dead = true; clearInterval(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pmuDate, R, C])

  const allCotes = useMemo(() => (parts || []).filter((p) => p.cote != null && !p.nonPartant).map((p) => p.cote), [parts])
  // Décharges déduites + présence de valeurs handicap (colonne Valeur affichée seulement alors).
  const decharges = useMemo(() => computeDecharges(parts || []), [parts])
  const weightRanks = useMemo(() => handicapWeightRanks(parts || []), [parts])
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
    <div className="space-y-4">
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

        {parts && (
          <CourseSynthesis
            parts={parts} perfs={perfs} bzh={bzh}
            ctx={{ pmuDate, R, C }} allCotes={allCotes} course={course}
          />
        )}

        {eq?.presentation && (
          <div className="px-4 pt-2">
            <details className="rounded-lg bg-green-soft/40 border border-green/20 p-3">
              <summary className="text-xs font-semibold text-green-deep uppercase cursor-pointer">📰 Présentation Equidia</summary>
              <p className="text-sm text-green-deep leading-relaxed mt-2">{eq.presentation}</p>
            </details>
          </div>
        )}

        {parts && <div className="px-4 pb-1"><TurfostatsPanel course={course} /></div>}

        {arrivee && parts && <Resultats arrivee={arrivee} parts={parts} openHorse={openHorse} ctx={{ pmuDate, R, C }} report={report} />}

        {parts && (
          <div className="overflow-x-auto">
            <div className="flex items-center justify-between px-4 pt-3">
              <h3 className="heading text-sm text-green-deep">{arrivee ? 'Partants' : `${parts.filter((p) => !p.nonPartant).length} partants`}</h3>
              <label className="flex items-center gap-1.5 text-xs text-muted cursor-pointer">
                <input type="checkbox" checked={showScore} onChange={(e) => setShowScore(e.target.checked)} />
                Score EquiAnalyse
              </label>
            </div>
            <table className="w-full mt-2">
              <thead>
                <tr>
                  <th className="th w-10">N°</th>
                  <th className="th">Cheval</th>
                  <th className="th hidden sm:table-cell">Jockey</th>
                  <th className="th hidden md:table-cell">Entraîneur</th>
                  <th className="th hidden md:table-cell">Poids</th>
                  {hasValeur && <th className="th hidden md:table-cell" title="Valeur handicap (rating PMU)">Valeur</th>}
                  <th className="th hidden sm:table-cell">Corde</th>
                  <th className="th">Cote</th>
                  {bzh && <th className="th">ELO</th>}
                  {showScore && <th className="th">Score</th>}
                  <th className="th hidden lg:table-cell">Musique</th>
                  <th className="th w-8"></th>
                </tr>
              </thead>
              <tbody>
                {parts.map((p) => (
                  <PartantRow
                    key={p.num} p={p} ctx={{ pmuDate, R, C }} allCotes={allCotes}
                    showScore={showScore} perfs={perfs} bzh={bzh}
                    cond={{ hippodrome: course.hippodrome, distance: course.distance, terrain: terrain?.intitule || terrain?.typePiste || null, allocation }}
                    hasValeur={hasValeur} decharge={decharges.get(p.num)} weightPct={weightRanks.get(p.num)}
                    outlook={outlook}
                    eqNote={eq?.notes?.[p.num]}
                    expanded={expanded === p.num}
                    onExpand={() => setExpanded(expanded === p.num ? null : p.num)}
                    openHorse={openHorse}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="px-4 py-3 flex items-center gap-3 flex-wrap border-t border-line">
          <button
            onClick={() => openReplay({ pmuDate, R, C, label: `${course.hippodrome} R${R}C${C}` })}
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

      <HippodromeStats hippodrome={course.hippodrome} distance={course.distance} />

      {status === 'terminee' && (
        <RaceRating pmuDate={pmuDate} R={R} C={C} hippodrome={course.hippodrome} libelle={course.libelle} />
      )}
    </div>
  )
}

function PartantRow({ p, ctx, allCotes, showScore, perfs, bzh, cond, hasValeur, decharge, weightPct, outlook, eqNote, expanded, onExpand, openHorse }) {
  const mv = oddsMovement(ctx.pmuDate, ctx.R, ctx.C, p.num, p.cote)
  const history = useMemo(() => (perfs ? extractHorseHistory(perfs, p.nom) : null), [perfs, p.nom])
  const layoff = useMemo(() => (history ? layoffInfo(history, pmuToIso(ctx.pmuDate)) : null), [history, ctx.pmuDate])
  const profile = useMemo(() => (history ? courseProfile(history, cond) : null), [history, cond])
  const profileStrong = isProfileStrong(profile)
  const affinity = useMemo(() => (history ? terrainAffinity(history, cond?.terrain) : null), [history, cond])
  const affinityStrong = isAffinityStrong(affinity)
  // Affinité pour le terrain ANNONCÉ (si la météo doit le faire évoluer).
  const futureAffinity = useMemo(
    () => (history && outlook ? terrainAffinity(history, outlook.to.label) : null),
    [history, outlook]
  )
  const futureAffinityStrong = isAffinityStrong(futureAffinity)
  const cls = useMemo(() => (history ? classMove(history, cond?.allocation) : null), [history, cond])
  // Engagement au handicap : forme récente (≥ 3 sorties pour être fiable) vs place dans les poids.
  const engagement = useMemo(() => {
    if (weightPct == null || !history) return null
    const ran = history.filter((h) => h.position != null)
    if (ran.length < 3) return null
    return engagementHandicap(formScore(history), weightPct)
  }, [history, weightPct])
  const equip = useMemo(() => equipementChips(p), [p])
  // Contexte enrichi pour la fiche cheval : conditions du jour (verdicts) + allocation (catégorie).
  const horseCtx = { ...ctx, hippodrome: cond?.hippodrome, distance: cond?.distance, terrain: cond?.terrain, allocation: cond?.allocation }
  const bzhHorse = bzh?.horses?.find((h) => h.num === p.num)
  const eloNorm = bzhHorse ? eloRank(bzhHorse.eloCheval, bzh.horses.map((h) => h.eloCheval)) : null
  // Écurie en forme : taux de victoire récent de l'entraîneur (stats turf.bzh déjà chargées).
  const ts = bzhHorse?.trainerStats
  const ecurieForme = ts?.tauxVictoire != null && ts.tauxVictoire >= 25 && (ts.courses || 0) >= 10 ? ts : null
  const score = showScore ? confidenceScore(p, { history, allCotes, elo: eloNorm }) : null
  const badge = scoreBadge(score)
  const nCols = 9 + (hasValeur ? 1 : 0) + (bzh ? 1 : 0) + (showScore ? 1 : 0)
  return (
    <>
      <tr className={`${p.nonPartant ? 'opacity-40 line-through' : ''} hover:bg-green-soft/40`}>
        <td className="td"><span className="num-badge">{p.num}</span></td>
        <td className="td">
          <span className="inline-flex items-center gap-1.5 flex-wrap">
            <Casaque url={p.casaque} alt={`Casaque ${p.nom}`} />
            <FollowStar nom={p.nom} size="text-base" />
            <HorseName nom={p.nom} onClick={() => openHorse(p.nom, { perfCtx: horseCtx })} />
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
            {cls && cls.dir !== 'stable' && (
              <span
                className={`chip text-[10px] ${cls.dir === 'up' ? 'bg-rose-50 text-rose-700' : 'bg-green-soft text-green'}`}
                title={`Allocation ${money(cls.allocation)} € vs médiane de ses ${cls.n} dernières sorties (${money(cls.reference)} €) — ${cls.dir === 'up' ? 'catégorie plus relevée' : 'catégorie plus accessible'}`}
              >
                {cls.dir === 'up' ? '📈 Montée de catégorie' : '📉 Descente de catégorie'}
              </span>
            )}
            {engagement?.status && (
              <span
                className={`chip text-[10px] ${engagement.status === 'bien' ? 'bg-green text-white' : 'bg-rose-50 text-rose-700'}`}
                title={
                  engagement.status === 'bien'
                    ? `Bien engagé : en forme (${pct01(engagement.form)}) alors qu'il porte peu pour ce handicap (poids ${pct01(engagement.weightPct)} de l'échelle)`
                    : `Surchargé : haut du handicap (poids ${pct01(engagement.weightPct)} de l'échelle) mais forme récente modeste (${pct01(engagement.form)})`
                }
              >
                {engagement.status === 'bien' ? '🟢 Bien engagé' : '🔴 Surchargé'}
              </span>
            )}
            {eqNote?.note && (
              <span className="chip bg-green-soft text-green-deep text-[10px]" title="Note Avant course Equidia disponible — déplier">
                📝 Avant course{eqNote.noteEquidia != null ? ` · note ${eqNote.noteEquidia}/5` : ''}
              </span>
            )}
          </span>
          <div className="text-xs text-muted sm:hidden flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
            <PersonName nom={p.jockey} kind="jockey" />
            {p.entraineur && p.entraineur !== '—' && (
              <span>Ent. <PersonName nom={p.entraineur} kind="entraineur" /></span>
            )}
            {p.poids != null && (
              <span>
                {p.poids} kg
                {decharge ? <span className="text-gold-deep"> (−{String(decharge).replace('.', ',')})</span> : ''}
              </span>
            )}
            {p.valeur != null && <span>Val. <span className="font-semibold text-ink">{String(p.valeur).replace('.', ',')}</span></span>}
            {p.corde != null && <span>Corde {p.corde}</span>}
          </div>
        </td>
        <td className="td hidden sm:table-cell text-sm">
          <PersonName nom={p.jockey} kind="jockey" />
        </td>
        <td className="td hidden md:table-cell text-sm text-muted">
          <PersonName nom={p.entraineur} kind="entraineur" />
        </td>
        <td className="td hidden md:table-cell text-sm whitespace-nowrap">
          {p.poids != null ? p.poids + ' kg' : '—'}
          {decharge && (
            <span
              className="chip bg-gold-soft text-gold-deep text-[10px] ml-1"
              title={`Décharge de ${String(decharge).replace('.', ',')} kg (réduction de poids accordée au jockey/apprenti), déduite des valeurs handicap`}
            >
              −{String(decharge).replace('.', ',')}
            </span>
          )}
        </td>
        {hasValeur && (
          <td className="td hidden md:table-cell text-sm">
            {p.valeur != null ? <span className="font-semibold">{String(p.valeur).replace('.', ',')}</span> : '—'}
          </td>
        )}
        <td className="td hidden sm:table-cell text-sm">{p.corde ?? '—'}</td>
        <td className="td">
          <div className="flex items-center gap-1.5">
            <span className="font-bold gold-text">{fmtCote(p.cote)}</span>
            {mv && (
              <span
                className={`chip text-[10px] ${mv.direction === 'down' ? 'bg-green-soft text-green' : 'bg-rose-50 text-rose-700'}`}
                title={`Cote initiale ${fmtCote(mv.from)}${mv.moving ? ' · en mouvement' : ''}`}
              >
                {mv.direction === 'down' ? '▼' : '▲'} {mv.delta > 0 ? '+' : ''}{mv.delta}
                {mv.moving && ' ●'}
              </span>
            )}
          </div>
        </td>
        {bzh && (
          <td className="td">
            {bzhHorse?.eloCheval != null ? (
              <span className={`chip font-mono ${eloNorm >= 0.66 ? 'bg-green-soft text-green' : eloNorm >= 0.33 ? 'bg-gold-soft text-gold-deep' : 'bg-rose-50 text-rose-700'}`} title={`ELO turf.bzh${bzhHorse.noteIA ? ' · Note IA ' + bzhHorse.noteIA : ''}`}>
                {Math.round(bzhHorse.eloCheval)}
              </span>
            ) : '—'}
          </td>
        )}
        {showScore && (
          <td className="td">
            {score != null && badge ? (
              <div className="min-w-20">
                <div className="h-1.5 rounded bg-page overflow-hidden">
                  <div
                    className={`h-full ${score >= 60 ? 'bg-green-bright' : score >= 35 ? 'bg-gold' : 'bg-rose-400'}`}
                    style={{ width: `${score}%` }}
                  />
                </div>
                <span className={`chip mt-1 text-[10px] ${badge.cls}`}>{badge.label} {score}</span>
              </div>
            ) : '—'}
          </td>
        )}
        <td className="td hidden lg:table-cell text-xs text-muted font-mono">{p.musique}</td>
        <td className="td">
          <button onClick={onExpand} className="text-muted hover:text-green" title="5 dernières courses">
            {expanded ? '▴' : '▾'}
          </button>
        </td>
      </tr>
      {expanded && (
        <tr>
          <td colSpan={nCols} className="td bg-page/60">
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
            {profile && <CourseProfileBlock profile={profile} cond={cond} />}
            <div className="grid md:grid-cols-3 gap-4">
              <div className="md:col-span-2">
                <LastRaces history={history} perfsLoaded={!!perfs} nom={p.nom} />
              </div>
              <OddsTrend ctx={ctx} num={p.num} cote={p.cote} direction={mv?.direction} />
            </div>
          </td>
        </tr>
      )}
    </>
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

// Liste des dernières courses du cheval ; un clic ouvre la PAGE COMPLÈTE de cette
// course (même vue que depuis l'onglet Archives), en résolvant d'abord ses R/C
// réels (getFullPastRace). Repli sur la page d'arrivée allégée si introuvable.
function LastRaces({ history, perfsLoaded, nom }) {
  const { openCourse, openArchivedRace } = useApp()
  const [loadingId, setLoadingId] = useState(null)
  if (!perfsLoaded) return <Spinner label="Performances…" />
  if (!history?.length) return <div className="text-sm text-muted py-2">Aucune performance détaillée publiée par PMU pour ce cheval.</div>

  const goRace = async (h) => {
    setLoadingId(h.id)
    try {
      const res = await getFullPastRace(h)
      if (res?.ref) {
        openCourse({
          pmuDate: res.ref.pmuDate, R: res.ref.R, C: res.ref.C,
          hippodrome: h.hippodrome, libelle: h.nomPrix, discipline: h.discipline, distance: h.distance,
        })
      } else {
        openArchivedRace(h, nom) // repli : page arrivée (course introuvable au programme)
      }
    } finally {
      setLoadingId(null)
    }
  }

  return (
    <div className="py-1">
      <div className="text-xs font-semibold text-muted uppercase mb-1">5 dernières courses · clic = page de la course</div>
      <ul className="space-y-1">
        {history.slice(0, 5).map((h) => (
          <li key={h.id}>
            <button
              onClick={() => goRace(h)}
              disabled={loadingId === h.id}
              className="w-full flex items-center gap-2 text-sm rounded px-2 py-1 text-left hover:bg-surface disabled:opacity-60"
            >
              <span className="text-muted text-xs w-20">{h.date}</span>
              <PosBadge pos={h.position} />
              <span className="flex-1 truncate">{h.hippodrome} · {h.type} · {h.distance ? h.distance + ' m' : ''}</span>
              <span className="text-xs text-muted">{h.ecart}</span>
              <span className="text-muted text-xs w-3">{loadingId === h.id ? '…' : '→'}</span>
            </button>
          </li>
        ))}
      </ul>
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

function CourseProfileBlock({ profile, cond }) {
  if (!profile?.hippodrome && !profile?.distance) return null
  return (
    <div className="mb-3 rounded-lg border border-line bg-surface px-3 py-2 inline-block">
      <div className="text-xs font-semibold text-muted uppercase mb-1">🎯 Profil sur cette course</div>
      <div className="space-y-0.5">
        <ProfTally label={`À ${cond.hippodrome}`} s={profile.hippodrome} />
        <ProfTally label={`Sur ${profile.bucket || 'cette distance'}`} s={profile.distance} />
      </div>
    </div>
  )
}

// --- Synthèse EquiAnalyse : Top 3-4 raisonné (réutilise score + signaux) ------
function CourseSynthesis({ parts, perfs, bzh, ctx, allCotes, course }) {
  const { openHorse } = useApp()
  const picks = useMemo(() => {
    const runners = parts.filter((p) => !p.nonPartant)
    if (runners.length < 3) return null
    const elos = bzh ? bzh.horses.map((h) => h.eloCheval) : []
    const cotes = runners.filter((p) => p.cote != null).map((p) => p.cote)
    const minCote = cotes.length ? Math.min(...cotes) : null
    const scored = runners.map((p) => {
      const history = perfs ? extractHorseHistory(perfs, p.nom) : null
      const bzhHorse = bzh?.horses?.find((h) => h.num === p.num)
      const eloNorm = bzhHorse ? eloRank(bzhHorse.eloCheval, elos) : null
      const score = confidenceScore(p, { history, allCotes, elo: eloNorm })
      const mv = oddsMovement(ctx.pmuDate, ctx.R, ctx.C, p.num, p.cote)
      const ts = bzhHorse?.trainerStats
      const prof = history ? courseProfile(history, { hippodrome: course.hippodrome, distance: course.distance }) : null
      const reasons = []
      if (p.cote != null && p.cote === minCote) reasons.push('Favori du marché')
      if (eloNorm != null && eloNorm >= 0.8) reasons.push('Meilleur ELO')
      if (mv?.direction === 'down') reasons.push(`Cote en baisse ▼${Math.abs(mv.delta)}`)
      if (ts?.tauxVictoire >= 25 && (ts.courses || 0) >= 10) reasons.push(`Écurie en forme ${ts.tauxVictoire}%`)
      const f = history ? formScore(history) : null
      if (f != null && f >= 0.7) reasons.push('En forme')
      if (isProfileStrong(prof)) reasons.push('Bon sur ce profil')
      return { p, score, reasons }
    }).filter((x) => x.score != null)
    if (scored.length < 3) return null
    scored.sort((a, b) => b.score - a.score)
    const gap = scored[0].score - scored[1].score
    return { top: scored.slice(0, 4), openness: gap >= 15 ? 'nette' : gap >= 7 ? 'assez ouverte' : 'ouverte' }
  }, [parts, perfs, bzh, ctx, allCotes, course])

  if (!picks) return null
  return (
    <div className="px-4 pt-3">
      <div className="rounded-lg border border-line bg-green-soft/40 px-3 py-2.5">
        <div className="flex items-center justify-between mb-2 gap-2 flex-wrap">
          <span className="heading text-sm text-green-deep">🧮 Synthèse EquiAnalyse</span>
          <span className="text-[10px] text-muted">Course {picks.openness} · score combiné cote + ELO + forme + marché</span>
        </div>
        <ol className="space-y-1.5">
          {picks.top.map((x, i) => (
            <li key={x.p.num} className="flex items-start gap-2">
              <span className={`chip text-[11px] font-bold ${i === 0 ? 'bg-gold text-ink' : 'bg-green text-white'}`}>{i + 1}</span>
              <span className="num-badge mt-0.5">{x.p.num}</span>
              <div className="flex-1 min-w-0">
                <HorseName nom={x.p.nom} onClick={() => openHorse(x.p.nom, { perfCtx: ctx })} />
                <div className="flex flex-wrap gap-1 mt-0.5">
                  {x.reasons.length
                    ? x.reasons.map((r) => <span key={r} className="chip bg-surface border border-line text-[10px] text-muted">{r}</span>)
                    : <span className="text-[10px] text-muted">cote {fmtCote(x.p.cote)}</span>}
                </div>
              </div>
              <span className="text-sm font-bold text-green-deep">{x.score}</span>
            </li>
          ))}
        </ol>
        <div className="text-[10px] text-muted mt-2">Indicatif — synthèse des données réelles disponibles, pas une garantie de résultat.</div>
      </div>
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
