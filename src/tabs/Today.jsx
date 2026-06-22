// Onglet Aujourd'hui : programme réel du jour. Deux vues au choix —
// « Réunions » (accordéon : on déroule la réunion voulue) et « Courses »
// (toutes les courses à plat, triées par heure de départ).
// Le sélecteur de date (à côté du raccourci Hier/Auj./Demain) permet de remonter
// à N'IMPORTE QUELLE date passée — c'est l'ancien onglet « Archives » fusionné
// ici : programme + résultats réels + notes étoilées des courses déjà courues.
import { useEffect, useMemo, useState } from 'react'
import { getProgramme, peekProgramme, flattenProgramme, disciplineLabel } from '../services/pmu.js'
import { toPmuDate, fromPmuDate, pmuToIso, hhmm, raceStatus, frDate } from '../utils/dates.js'
import { metres } from '../utils/format.js'
import { useApp } from '../components/AppContext.jsx'
import { Spinner, ErrorBanner, StatusChip, EmptyState } from '../components/ui.jsx'
import { getRating } from '../services/ratings.js'
import { CourseCordesInner } from '../components/CordesPanel.jsx'
import { FgReunionsBrowser } from '../components/FgEngages.jsx'
import FranceMap from '../components/FranceMap.jsx'

export default function Today() {
  const [dayOffset, setDayOffset] = useState(0) // 0 = aujourd'hui, +N = jours suivants
  const pmuDate = useMemo(() => {
    const d = new Date(); d.setDate(d.getDate() + dayOffset)
    return toPmuDate(d)
  }, [dayOffset])
  // Init synchrone depuis le cache : pas de flash de spinner quand on revient sur
  // l'onglet ou qu'on change de jour déjà consulté.
  const [prog, setProg] = useState(() => peekProgramme(pmuDate))
  const [error, setError] = useState(null)
  const [view, setView] = useState('reunions') // 'reunions' | 'courses' | 'carte'
  const [focusR, setFocusR] = useState(null) // réunion à ouvrir (depuis la carte)

  useEffect(() => {
    let dead = false
    setProg(peekProgramme(pmuDate)); setError(null) // cache immédiat si dispo, sinon spinner
    const load = (fresh) =>
      getProgramme(pmuDate, { fresh })
        .then((d) => !dead && (setProg(d), setError(null)))
        .catch((e) => !dead && setError('API PMU injoignable : ' + e.message))
    load(false)
    const t = setInterval(() => load(true), 2 * 60e3) // polling cotes/statuts
    return () => { dead = true; clearInterval(t) }
  }, [pmuDate])

  const { reunions, courses } = useMemo(() => (prog ? flattenProgramme(prog) : { reunions: [], courses: [] }), [prog])
  // Repli France Galop : pour aujourd'hui ou un jour à venir, si le PMU n'a pas
  // (encore) publié son programme — erreur 502 / corps vide, ou réunions vides —
  // on affiche les engagements déclarés à France Galop, dispos plusieurs jours
  // avant le PMU. (Comme l'onglet Plat IA.) Pas de repli sur le passé.
  const showFgFallback = dayOffset >= 0 && !reunions.length && (!!error || !!prog)
  // Comme sur PMU : courses en cours puis à venir EN HAUT, terminées en bas
  // (assombries dans CourseRow). Tri secondaire = heure de départ croissante.
  const coursesByTime = useMemo(() => {
    const order = { encours: 0, avenir: 1, terminee: 2 }
    return [...courses].sort((a, b) => {
      const sa = order[raceStatus(a.heureDepart, !!a.ordreArrivee)] ?? 1
      const sb = order[raceStatus(b.heureDepart, !!b.ordreArrivee)] ?? 1
      return sa - sb || (a.heureDepart || 0) - (b.heureDepart || 0)
    })
  }, [courses])

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h2 className="heading text-lg text-green-deep capitalize">{frDate(fromPmuDate(pmuDate))}</h2>
        <div className="flex gap-2">
          <ViewPill active={view === 'reunions'} onClick={() => setView('reunions')} label="Réunions" count={reunions.length} />
          <ViewPill active={view === 'courses'} onClick={() => setView('courses')} label="Courses" count={courses.length} />
          <ViewPill active={view === 'carte'} onClick={() => setView('carte')} label="Carte" />
        </div>
      </div>

      <div className="flex items-center gap-3 flex-wrap">
        <DayNav offset={dayOffset} setOffset={setDayOffset} />
        <input
          type="date"
          className="input max-w-44"
          value={pmuToIso(pmuDate)}
          onChange={(e) => e.target.value && setDayOffset(offsetFromIso(e.target.value))}
          title="Choisir une date — une date passée affiche les archives (résultats + notes)"
        />
      </div>

      {error && !showFgFallback && <ErrorBanner message={error} />}
      {!prog && !error && !showFgFallback && <Spinner label="Chargement du programme PMU…" />}

      {showFgFallback && (
        <div className="space-y-3">
          <div className="rounded-xl border border-gold/40 bg-gold-soft/50 p-3 text-sm text-ink">
            <span className="font-semibold text-green-deep">Partants PMU pas encore publiés.</span>{' '}
            Voici les engagements déclarés à France Galop (plat) pour ce jour — France Galop publie plusieurs jours avant le PMU.
          </div>
          <FgReunionsBrowser date={pmuToIso(pmuDate)} autoOpenSingle />
        </div>
      )}

      {prog && !reunions.length && !showFgFallback && (
        <EmptyState icon="🏇" title="Aucune réunion ce jour" hint="Le programme PMU n'est pas (encore) publié pour cette date." />
      )}

      {prog && reunions.length > 0 && view === 'reunions' &&
        reunions.map((r, i) => (
          <ReunionBlock
            key={`${r.numOfficiel}-${focusR ?? ''}`}
            reunion={r}
            pmuDate={pmuDate}
            defaultOpen={focusR != null ? r.numOfficiel === focusR : i === 0}
          />
        ))}

      {prog && reunions.length > 0 && view === 'courses' && <CoursesByTime courses={coursesByTime} pmuDate={pmuDate} />}

      {prog && reunions.length > 0 && view === 'carte' && (
        <FranceMap reunions={reunions} onSelect={(num) => { setFocusR(num); setView('reunions') }} />
      )}
    </div>
  )
}

// Décalage en jours entre aujourd'hui et une date ISO (midi pour éviter le DST).
function offsetFromIso(iso) {
  const today = new Date(); today.setHours(12, 0, 0, 0)
  const picked = new Date(iso + 'T12:00:00')
  return Math.round((picked - today) / 86400e3)
}

// Navigation par jour, façon PMU : Hier · Auj. · Demain · jours suivants.
function DayNav({ offset, setOffset }) {
  const today = new Date()
  const label = (o) => {
    if (o === -1) return 'Hier'
    if (o === 0) return "Aujourd'hui"
    if (o === 1) return 'Demain'
    const d = new Date(today); d.setDate(today.getDate() + o)
    return d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' })
  }
  const days = []
  for (let o = -1; o <= 7; o++) days.push(o)
  return (
    <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1">
      {days.map((o) => (
        <button
          key={o}
          onClick={() => setOffset(o)}
          className={`rounded-full px-3.5 py-2 text-sm font-medium whitespace-nowrap capitalize transition ${
            o === offset ? 'bg-green text-white' : 'bg-page text-muted border border-line hover:bg-green-soft'
          }`}
        >
          {label(o)}
        </button>
      ))}
    </div>
  )
}

function ViewPill({ active, onClick, label, count }) {
  return (
    <button
      onClick={onClick}
      className={`rounded-full px-3.5 py-2 text-sm font-medium transition ${active ? 'bg-green text-white' : 'bg-page text-muted border border-line hover:bg-green-soft'}`}
    >
      {label}{count != null && <span className="ml-1.5 opacity-70">{count}</span>}
    </button>
  )
}

// Ligne de course réutilisée par les deux vues. `showHippo` ajoute l'hippodrome
// (utile dans la vue « Courses » qui n'est pas groupée par réunion).
function CourseRow({ pmuDate, R, C, hippo, c, showHippo }) {
  const { openCourse } = useApp()
  const status = raceStatus(c.heureDepart, !!c.ordreArrivee)
  const rated = getRating(pmuDate, R, C)
  return (
    <button
      onClick={() => openCourse({
        pmuDate, R, C,
        hippodrome: hippo, libelle: c.libelle, heure: c.heureDepart,
        discipline: c.discipline, distance: c.distance, status,
      })}
      className={`w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-green-soft/50 transition ${status === 'terminee' ? 'opacity-50 hover:opacity-100' : ''}`}
    >
      <span className="heading text-green font-semibold w-14 shrink-0">{showHippo ? `R${R}C${C}` : `C${C}`}</span>
      <span className="font-semibold text-sm flex-1 truncate">
        {showHippo && <span className="text-muted font-normal">{hippo} · </span>}
        {c.libelle}
        {rated && <span className="ml-2 text-gold" title="Course notée">★ {rated.stars}</span>}
      </span>
      <span className="hidden sm:block text-xs text-muted">{disciplineLabel(c.discipline)}</span>
      <span className="hidden sm:block text-xs text-muted w-20 text-right">{metres(c.distance)}</span>
      <span className="text-sm font-semibold gold-text w-14 text-right">{hhmm(c.heureDepart)}</span>
      <StatusChip status={status} />
    </button>
  )
}

function ReunionBlock({ reunion, pmuDate, defaultOpen }) {
  const { openReunionRecap } = useApp()
  const [open, setOpen] = useState(!!defaultOpen)
  const [cordesAvail, setCordesAvail] = useState(undefined)
  const hippo = reunion.hippodrome?.libelleCourt || reunion.hippodrome?.libelleLong || '—'
  const list = reunion.courses || []
  return (
    <div className="card overflow-hidden">
      <button
        onClick={() => setOpen((o) => !o)}
        className="w-full banner-green px-4 py-2.5 flex items-baseline gap-3 text-left hover:brightness-110 transition"
      >
        <span className="heading text-lg font-semibold">R{reunion.numOfficiel}</span>
        <span className="heading text-lg">{hippo}</span>
        <span className="text-white/70 text-xs">· {list.length} courses</span>
        <span className="text-white/70 text-xs ml-auto">{reunion.pays?.libelle || ''}</span>
        <span className="text-white/90 text-base">{open ? '▴' : '▾'}</span>
      </button>
      {open && (
        <>
          <div className="px-4 py-2 border-b border-line">
            <button
              onClick={() => openReunionRecap(reunion, pmuDate)}
              className="chip border border-green text-green hover:bg-green-soft font-semibold"
              title="Toutes les courses de la réunion sur une page, avec la sélection IA — imprimable"
            >
              👁️ Coup d'œil imprimable
            </button>
          </div>
          <ul className="divide-y divide-line">
            {list.map((c) => (
              <li key={c.numOrdre}>
                <CourseRow pmuDate={pmuDate} R={reunion.numOfficiel} C={c.numOrdre} hippo={hippo} c={c} />
              </li>
            ))}
          </ul>
          <div className={`px-4 ${cordesAvail ? 'py-3 border-t border-line' : ''}`}>
            <CourseCordesInner hippodrome={hippo} onAvail={setCordesAvail} />
          </div>
        </>
      )}
    </div>
  )
}

function CoursesByTime({ courses, pmuDate }) {
  if (!courses.length) return <EmptyState icon="🏁" title="Aucune course" />
  return (
    <div className="card overflow-hidden">
      <ul className="divide-y divide-line">
        {courses.map((c) => (
          <li key={c.id}>
            <CourseRow pmuDate={pmuDate} R={c.R} C={c.C} hippo={c.hippodrome} c={c} showHippo />
          </li>
        ))}
      </ul>
    </div>
  )
}
