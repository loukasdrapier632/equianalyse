// Onglet « Quinté+ » : focus sur LA course Quinté+ du jour (le pari le plus joué).
// On détecte la course qui propose le pari Quinté+ dans le programme PMU, on
// construit le modèle EquiAnalyse (cote + musique + ELO/IA turf.bzh) et on propose
// une base + des associés dérivés du score de confiance. 100 % données réelles :
// c'est une suggestion algorithmique, pas une certitude.
import { useEffect, useMemo, useState } from 'react'
import { getProgramme, flattenProgramme, findQuinteCourse } from '../services/pmu.js'
import { buildCourseModel } from '../services/courseModel.js'
import { toPmuDate, hhmm, fromPmuDate, frDate } from '../utils/dates.js'
import { cote as fmtCote, pct, metres } from '../utils/format.js'
import { scoreBadge } from '../services/score.js'
import { Section, Spinner, EmptyState, Badge } from '../components/ui.jsx'
import { useApp } from '../components/AppContext.jsx'

export default function Quinte() {
  const { openCourse, openHorse } = useApp()
  const [dayOffset, setDayOffset] = useState(0)
  const pmuDate = useMemo(() => {
    const d = new Date(); d.setDate(d.getDate() + dayOffset)
    return toPmuDate(d)
  }, [dayOffset])

  const [course, setCourse] = useState(undefined) // undefined = chargement, null = aucun
  const [model, setModel] = useState(null)

  useEffect(() => {
    let dead = false
    setCourse(undefined); setModel(null)
    getProgramme(pmuDate)
      .then((p) => { if (!dead) setCourse(findQuinteCourse(flattenProgramme(p).courses)) })
      .catch(() => !dead && setCourse(null))
    return () => { dead = true }
  }, [pmuDate])

  useEffect(() => {
    if (!course) return
    let dead = false
    setModel(null)
    buildCourseModel(pmuDate, course).then((m) => !dead && setModel(m))
    return () => { dead = true }
  }, [pmuDate, course])

  const nav = (
    <div className="flex gap-1">
      <button className="btn-ghost text-sm" onClick={() => setDayOffset((o) => o - 1)}>◀</button>
      <button className="btn-ghost text-sm" onClick={() => setDayOffset(0)} disabled={dayOffset === 0}>Aujourd'hui</button>
      <button className="btn-ghost text-sm" onClick={() => setDayOffset((o) => o + 1)}>▶</button>
    </div>
  )

  return (
    <div className="space-y-4">
      <div className="card p-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h2 className="heading text-lg text-green-deep mb-1">➕ Quinté+ du jour</h2>
            <p className="text-xs text-muted capitalize">{frDate(fromPmuDate(pmuDate))}</p>
          </div>
          {nav}
        </div>
      </div>

      {course === undefined && <Spinner label="Recherche du Quinté+…" />}
      {course === null && (
        <EmptyState icon="📅" title="Pas de Quinté+ ce jour" hint="Aucune course ne propose le pari Quinté+ à cette date (ou programme indisponible)." />
      )}
      {course && (
        <>
          <CourseHeader course={course} onOpen={() => openCourse({ ...course, pmuDate, heure: course.heureDepart })} />
          <QuinteModel pmuDate={pmuDate} course={course} model={model} openHorse={openHorse} />
        </>
      )}
    </div>
  )
}

function CourseHeader({ course, onOpen }) {
  return (
    <div className="card overflow-hidden">
      <div className="banner-green px-4 py-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <div className="flex items-center gap-2">
              <Badge className="bg-gold text-ink">R{course.R}C{course.C}</Badge>
              <span className="heading text-lg">{course.hippodrome}</span>
              <span className="text-white/80 text-sm">{hhmm(course.heureDepart)}</span>
            </div>
            <p className="text-white/85 text-sm mt-1">{course.libelle}</p>
          </div>
          <button onClick={onOpen} className="chip bg-white/15 text-white border border-white/30 hover:bg-white/25 whitespace-nowrap">
            Analyse complète →
          </button>
        </div>
      </div>
      <div className="px-4 py-2 flex flex-wrap gap-2 text-sm">
        {course.disciplineLabel && <span className="chip bg-page text-muted">{course.disciplineLabel}</span>}
        {course.distance && <span className="chip bg-page text-muted">{metres(course.distance)}</span>}
        {course.nombreDeclaresPartants > 0 && <span className="chip bg-page text-muted">{course.nombreDeclaresPartants} partants</span>}
      </div>
    </div>
  )
}

function QuinteModel({ pmuDate, course, model, openHorse }) {
  if (!model) return <Section title="🟡 Sélection EquiAnalyse"><Spinner label="Croisement des sources…" /></Section>
  const rows = model.rows || []
  if (!rows.length) return <Section title="🟡 Sélection EquiAnalyse"><EmptyState icon="📡" title="Partants indisponibles" /></Section>

  const iaQuinte = (num) => model.bzh?.available ? model.bzh.horses.find((h) => h.num === num)?.iaQuinte ?? null : null
  const scored = rows.filter((r) => r.score != null)
  const base = scored.slice(0, 2)
  const associes = scored.slice(2, 6)
  const openH = (r) => openHorse(r.nom, { perfCtx: { pmuDate, R: course.R, C: course.C } })

  return (
    <>
      <Section
        title="🎯 Suggestion de jeu"
        right={<Badge className="bg-green-soft text-green">{model.bzh?.available ? 'PMU + Turf BZH' : 'Données PMU'}</Badge>}
      >
        {!scored.length ? (
          <EmptyState icon="🤷" title="Score indisponible" hint="Sources insuffisantes pour suggérer une sélection." />
        ) : (
          <div className="space-y-3">
            <Picks label="Base" hint="les plus solides" picks={base} onName={openH} strong />
            <Picks label="Associés" hint="à combiner avec la base" picks={associes} onName={openH} />
            <p className="text-[11px] text-muted">
              ⚠️ Sélection algorithmique dérivée du score de confiance EquiAnalyse (cote, musique, ELO/IA réels). Aide à la décision, pas une garantie.
            </p>
          </div>
        )}
      </Section>

      <Section title={`📋 Classement complet — ${rows.length} partants`}>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="th">N°</th><th className="th">Cheval</th><th className="th">Cote</th>
                {model.bzh?.available && <th className="th hidden sm:table-cell">ELO</th>}
                <th className="th hidden md:table-cell">IA Quinté</th>
                <th className="th">Score</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const b = scoreBadge(r.score)
                const iq = iaQuinte(r.num)
                return (
                  <tr key={r.num} className="hover:bg-green-soft/40">
                    <td className="td"><span className="num-badge">{r.num}</span></td>
                    <td className="td">
                      <button className="font-semibold text-left hover:text-green hover:underline" onClick={() => openH(r)}>{r.nom}</button>
                    </td>
                    <td className="td gold-text font-bold">{fmtCote(r.cote)}</td>
                    {model.bzh?.available && <td className="td hidden sm:table-cell font-mono text-sm">{r.elo != null ? Math.round(r.elo) : '—'}</td>}
                    <td className="td hidden md:table-cell text-sm text-muted">{iq != null ? pct(iq > 1 ? iq / 100 : iq) : '—'}</td>
                    <td className="td">{r.score != null && b ? <span className={`chip ${b.cls}`}>{r.score}/100</span> : '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </Section>
    </>
  )
}

function Picks({ label, hint, picks, onName, strong = false }) {
  if (!picks.length) return null
  return (
    <div>
      <div className="text-xs font-semibold text-muted uppercase mb-1.5">{label} <span className="normal-case font-normal">· {hint}</span></div>
      <div className="flex flex-wrap gap-2">
        {picks.map((r) => (
          <button
            key={r.num}
            onClick={() => onName(r)}
            className={`chip flex items-center gap-1.5 ${strong ? 'bg-gold text-ink font-semibold' : 'bg-green-soft text-green'} hover:opacity-90`}
            title={`Score ${r.score}/100 · cote ${fmtCote(r.cote)}`}
          >
            <span className="num-badge !bg-white/70 !text-ink">{r.num}</span>
            {r.nom}
          </button>
        ))}
      </div>
    </div>
  )
}
