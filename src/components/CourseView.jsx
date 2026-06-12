// Vue d'une course : partants réels, cotes + mouvements, résultats, notation.
import { useEffect, useMemo, useState } from 'react'
import {
  getParticipants, getOrdreArrivee, getPerformances,
  normParticipant, parseArrivee, extractHorseHistory, disciplineLabel,
} from '../services/pmu.js'
import { hhmm, raceStatus } from '../utils/dates.js'
import { metres, cote as fmtCote, euros } from '../utils/format.js'
import { indexParticipants, indexResult } from '../services/horsesDB.js'
import { recordOdds, oddsMovement } from '../services/odds.js'
import { confidenceScore, scoreBadge } from '../services/score.js'
import { equidiaCourseUrl } from '../services/equidia.js'
import { bzhCourse } from '../services/external.js'
import { eloRank } from '../services/score.js'
import { useApp } from './AppContext.jsx'
import { Spinner, ErrorBanner, HorseName, FollowStar, PosBadge, StatusChip } from './ui.jsx'
import RaceRating from './RaceRating.jsx'
import { CourseCordes } from './CordesPanel.jsx'

export default function CourseView({ course }) {
  const { pmuDate, R, C } = course
  const { pop, openHorse } = useApp()
  const [parts, setParts] = useState(null)
  const [arrivee, setArrivee] = useState(null)
  const [perfs, setPerfs] = useState(null)
  const [error, setError] = useState(null)
  const [showScore, setShowScore] = useState(false)
  const [expanded, setExpanded] = useState(null)
  const [bzh, setBzh] = useState(null)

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
    // Cotes : rafraîchissement 2 min tant que la course n'est pas partie.
    const t = setInterval(() => {
      if (raceStatus(course.heure, false) !== 'terminee') load(true)
      else if (!arrivee) load(true) // tenter l'arrivée
    }, 2 * 60e3)
    return () => { dead = true; clearInterval(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pmuDate, R, C])

  const allCotes = useMemo(() => (parts || []).filter((p) => p.cote != null && !p.nonPartant).map((p) => p.cote), [parts])

  return (
    <div className="space-y-4">
      <div className="card overflow-hidden">
        <div className="banner-green px-4 py-3">
          <div className="flex items-center gap-3 flex-wrap">
            <button onClick={pop} className="chip border border-white/30 text-white hover:bg-white/10">← Retour</button>
            <span className="heading text-lg font-semibold">R{R}C{C}</span>
            <span className="heading text-lg">{course.hippodrome}</span>
            <StatusChip status={status} />
          </div>
          <div className="mt-1 text-sm text-white/85">
            {course.libelle} · {disciplineLabel(course.discipline)} · {metres(course.distance)} · départ {hhmm(course.heure)}
          </div>
        </div>

        {error && <div className="p-3"><ErrorBanner message={error} /></div>}
        {!parts && !error && <Spinner label="Chargement des partants…" />}

        {arrivee && parts && <Resultats arrivee={arrivee} parts={parts} openHorse={openHorse} ctx={{ pmuDate, R, C }} />}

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
          <a href={equidiaCourseUrl(pmuDate, R, C)} target="_blank" rel="noreferrer" className="btn-ghost text-sm">
            ▶ Replay / direct sur Equidia
          </a>
        </div>
      </div>

      <CourseCordes hippodrome={course.hippodrome} distance={course.distance} />

      {status === 'terminee' && (
        <RaceRating pmuDate={pmuDate} R={R} C={C} hippodrome={course.hippodrome} libelle={course.libelle} />
      )}
    </div>
  )
}

function PartantRow({ p, ctx, allCotes, showScore, perfs, bzh, expanded, onExpand, openHorse }) {
  const { openPerson } = useApp()
  const mv = oddsMovement(ctx.pmuDate, ctx.R, ctx.C, p.num, p.cote)
  const history = useMemo(() => (perfs ? extractHorseHistory(perfs, p.nom) : null), [perfs, p.nom])
  const bzhHorse = bzh?.horses?.find((h) => h.num === p.num)
  const eloNorm = bzhHorse ? eloRank(bzhHorse.eloCheval, bzh.horses.map((h) => h.eloCheval)) : null
  const score = showScore ? confidenceScore(p, { history, allCotes, elo: eloNorm }) : null
  const badge = scoreBadge(score)
  const nCols = 9 + (bzh ? 1 : 0) + (showScore ? 1 : 0)
  return (
    <>
      <tr className={`${p.nonPartant ? 'opacity-40 line-through' : ''} hover:bg-green-soft/40`}>
        <td className="td"><span className="num-badge">{p.num}</span></td>
        <td className="td">
          <span className="inline-flex items-center gap-1.5">
            <FollowStar nom={p.nom} size="text-base" />
            <HorseName nom={p.nom} onClick={() => openHorse(p.nom, { perfCtx: ctx })} />
          </span>
          <div className="text-xs text-muted sm:hidden">
            <PersonLink nom={p.jockey} kind="jockey" openPerson={openPerson} />
          </div>
        </td>
        <td className="td hidden sm:table-cell text-sm">
          <PersonLink nom={p.jockey} kind="jockey" openPerson={openPerson} />
        </td>
        <td className="td hidden md:table-cell text-sm text-muted">
          <PersonLink nom={p.entraineur} kind="entraineur" openPerson={openPerson} />
        </td>
        <td className="td hidden md:table-cell text-sm">{p.poids != null ? p.poids + ' kg' : '—'}</td>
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
            <LastRaces history={history} perfsLoaded={!!perfs} openHorse={openHorse} nom={p.nom} />
          </td>
        </tr>
      )}
    </>
  )
}

// Nom de jockey / entraîneur cliquable vers sa fiche (résolue via Geny).
function PersonLink({ nom, kind, openPerson }) {
  if (!nom || nom === '—') return '—'
  return (
    <button
      onClick={() => openPerson(kind, nom)}
      className="hover:text-green hover:underline text-left"
      title={`Fiche ${kind === 'jockey' ? 'jockey' : 'entraîneur'} (stats Geny)`}
    >
      {nom}
    </button>
  )
}

function LastRaces({ history, perfsLoaded, nom, openHorse }) {
  const { push } = useApp()
  if (!perfsLoaded) return <Spinner label="Performances…" />
  if (!history?.length) return <div className="text-sm text-muted py-2">Aucune performance détaillée publiée par PMU pour ce cheval.</div>
  return (
    <div className="py-1">
      <div className="text-xs font-semibold text-muted uppercase mb-1">5 dernières courses (données réelles PMU)</div>
      <ul className="space-y-1">
        {history.slice(0, 5).map((h) => (
          <li key={h.id}>
            <button
              onClick={() => push({ kind: 'archivedRace', race: h, highlight: nom })}
              className="w-full flex items-center gap-2 text-sm rounded px-2 py-1 hover:bg-white text-left"
            >
              <span className="text-muted text-xs w-20">{h.date}</span>
              <PosBadge pos={h.position} />
              <span className="flex-1 truncate">{h.hippodrome} · {h.type} · {h.distance ? h.distance + ' m' : ''}</span>
              <span className="text-xs text-muted">{h.ecart}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Resultats({ arrivee, parts, openHorse, ctx }) {
  return (
    <div className="px-4 pt-3">
      <h3 className="heading text-sm text-green-deep mb-2">🏁 Arrivée officielle</h3>
      <table className="w-full">
        <thead>
          <tr><th className="th w-14">Place</th><th className="th w-10">N°</th><th className="th">Cheval</th><th className="th hidden sm:table-cell">Jockey</th><th className="th">Cote</th></tr>
        </thead>
        <tbody>
          {arrivee.map((a) => {
            const p = parts.find((x) => x.num === a.num)
            return (
              <tr key={a.position} className={a.position === 1 ? 'bg-gold-soft/60' : ''}>
                <td className="td"><PosBadge pos={a.position} /></td>
                <td className="td"><span className="num-badge">{a.num}</span></td>
                <td className="td">
                  {p ? <HorseName nom={p.nom} onClick={() => openHorse(p.nom, { perfCtx: ctx })} /> : '—'}
                </td>
                <td className="td hidden sm:table-cell text-sm">{p?.jockey || '—'}</td>
                <td className="td font-semibold gold-text">{p?.cote != null ? fmtCote(p.cote) : '—'}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
