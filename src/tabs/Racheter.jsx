// Onglet « À racheter » : scanne les sectionnels McLloyd (PDF France Galop) des
// réunions de galop d'un jour passé et liste TOUS les chevaux qui ont fini bien
// plus fort que ne le dit leur rang (flag `closer` calculé dans server/tracking.mjs).
// = des « chevaux à suivre » objectifs (finisseur enfermé / lancé trop tard).
// Le tracking n'existe qu'APRÈS la course et sur les hippodromes Premium (galop),
// donc on travaille par défaut sur hier. Scan À LA DEMANDE (bouton), concurrence
// limitée, chaque PDF est mis en cache 6 h côté serveur → léger pour Render.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getProgramme, flattenProgramme, isGalop, disciplineLabel } from '../services/pmu.js'
import { trackingData } from '../services/external.js'
import { toPmuDate, fromPmuDate, frDate } from '../utils/dates.js'
import { metres } from '../utils/format.js'
import { useApp } from '../components/AppContext.jsx'
import { Spinner, EmptyState, ErrorBanner, HorseName, Badge } from '../components/ui.jsx'

const dateAtOffset = (offset) => {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  return d
}

export default function Racheter() {
  const { openHorse, openCourse } = useApp()
  const [offset, setOffset] = useState(-1) // hier par défaut (tracking = post-course)
  const pmuDate = useMemo(() => toPmuDate(dateAtOffset(offset)), [offset])

  const [prog, setProg] = useState(null)
  const [error, setError] = useState(null)
  const [scanning, setScanning] = useState(false)
  const [progress, setProgress] = useState({ done: 0, total: 0 })
  const [results, setResults] = useState(null) // null = pas encore scanné
  const cancelRef = useRef(false)

  // Charge le programme du jour sélectionné (réinitialise le scan).
  useEffect(() => {
    let dead = false
    cancelRef.current = true
    setProg(null); setError(null); setResults(null); setScanning(false)
    getProgramme(pmuDate)
      .then((d) => !dead && setProg(d))
      .catch((e) => !dead && setError('Programme PMU injoignable : ' + e.message))
    return () => { dead = true }
  }, [pmuDate])

  // Courses de galop du jour (les seules susceptibles d'avoir un PDF tracking).
  const galopCourses = useMemo(() => {
    if (!prog) return []
    return flattenProgramme(prog).courses.filter((c) => isGalop(c.discipline) && c.codeHippodrome)
  }, [prog])

  const galopReunions = useMemo(() => {
    const map = new Map()
    for (const c of galopCourses) {
      if (!map.has(c.R)) map.set(c.R, { R: c.R, hippodrome: c.hippodrome, pays: c.pays, n: 0 })
      map.get(c.R).n++
    }
    return [...map.values()].sort((a, b) => a.R - b.R)
  }, [galopCourses])

  const scan = useCallback(async () => {
    cancelRef.current = false
    setScanning(true)
    setResults([])
    setProgress({ done: 0, total: galopCourses.length })
    const found = []
    const queue = [...galopCourses]
    let done = 0
    const worker = async () => {
      while (queue.length && !cancelRef.current) {
        const c = queue.shift()
        try {
          const t = await trackingData(pmuDate, c.codeHippodrome, c.C)
          if (t?.available) {
            for (const r of t.runners) {
              if (r.closer) found.push({ ...r, course: c, courseTitre: t.course?.titre || c.libelle, paceProfile: t.pace?.profile || null })
            }
          }
        } catch { /* course sans tracking : on ignore */ }
        if (cancelRef.current) return
        done++
        setProgress({ done, total: galopCourses.length })
        // Mise à jour incrémentale (tri par places regagnées via la vitesse de fin).
        // « valeur sûre » (finish fort dans un vrai train) d'abord, puis places
        // regagnées, puis pointe de fin la plus rapide.
        const qRank = (q) => (q === 'fort' ? 0 : q === 'nuance' ? 2 : 1)
        setResults([...found].sort(
          (a, b) => qRank(a.closerQuality) - qRank(b.closerQuality) ||
            (b.finishSpeedGain - a.finishSpeedGain) || (a.finishSpeedRank - b.finishSpeedRank)
        ))
      }
    }
    await Promise.all([worker(), worker(), worker()])
    if (!cancelRef.current) setScanning(false)
  }, [galopCourses, pmuDate])

  useEffect(() => () => { cancelRef.current = true }, [])

  return (
    <div className="space-y-4">
      <div>
        <h2 className="heading text-lg text-green-deep">⭐ À racheter — chevaux qui ont fini fort en étant battus</h2>
        <p className="text-sm text-muted mt-1">
          Analyse des <b>sectionnels McLloyd</b> (France Galop) : on liste les chevaux dont la <b>pointe de fin</b>
          {' '}(dernier 600&nbsp;m) était parmi les meilleures de la course alors qu'ils ont été battus — finisseurs
          enfermés ou lancés trop tard, à suivre la prochaine fois. Galop uniquement, après la course.
        </p>
      </div>

      <DayNav offset={offset} setOffset={setOffset} disabled={scanning} />

      {error && <ErrorBanner message={error} />}
      {!prog && !error && <Spinner label="Chargement du programme…" />}

      {prog && !error && (
        <>
          <div className="card p-4">
            <div className="flex items-center gap-3 flex-wrap">
              <span className="heading text-green-deep">{frDate(fromPmuDate(pmuDate))}</span>
              <span className="text-sm text-muted">
                {galopReunions.length} réunion(s) de galop · {galopCourses.length} course(s) à analyser
              </span>
              {galopCourses.length > 0 && !scanning && (
                <button
                  onClick={scan}
                  className="chip ml-auto bg-green text-white font-semibold hover:bg-green-deep transition"
                >
                  {results ? '🔄 Relancer le scan' : '⏱️ Scanner les sectionnels'}
                </button>
              )}
              {scanning && (
                <button
                  onClick={() => { cancelRef.current = true; setScanning(false) }}
                  className="chip ml-auto border border-line hover:bg-green-soft/50 transition"
                >
                  ✋ Arrêter
                </button>
              )}
            </div>

            {galopReunions.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {galopReunions.map((r) => (
                  <span key={r.R} className="chip bg-green-soft text-green text-xs">
                    R{r.R} {r.hippodrome} · {r.n}
                  </span>
                ))}
              </div>
            )}

            {scanning && (
              <div className="mt-3">
                <div className="h-2 rounded-full bg-green-soft overflow-hidden">
                  <div
                    className="h-full bg-green transition-all"
                    style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }}
                  />
                </div>
                <div className="text-xs text-muted mt-1">
                  Analyse {progress.done}/{progress.total} courses… ({(results || []).length} à racheter trouvé(s))
                </div>
              </div>
            )}
          </div>

          {galopCourses.length === 0 && (
            <EmptyState icon="🏇" title="Aucune réunion de galop ce jour-là" hint="Le tracking McLloyd ne couvre que le galop (plat + obstacle) sur les hippodromes Premium." />
          )}

          {results && results.length > 0 && (
            <ResultsTable results={results} openHorse={openHorse} openCourse={openCourse} pmuDate={pmuDate} />
          )}

          {results && results.length === 0 && !scanning && galopCourses.length > 0 && (
            <EmptyState
              icon="✅"
              title="Aucun cheval à racheter"
              hint="Les arrivées étaient conformes aux vitesses de fin (pas de finisseur malheureux détecté), ou les hippodromes du jour ne sont pas équipés du tracking."
            />
          )}
        </>
      )}

      <p className="text-xs text-muted">
        ⭐ <b>À racheter</b> = pointe de fin (dernier 600&nbsp;m) dans le top 3 de la course, arrivé au-delà de la 4ᵉ place,
        et au moins 3 places regagnées par la vitesse de fin. Données : PDF officiel « Statistiques Tracking » France Galop /
        McLloyd, parsé côté serveur. Clique un cheval pour ouvrir sa fiche.
      </p>
    </div>
  )
}

function DayNav({ offset, setOffset, disabled }) {
  const labels = { '-1': 'Hier', '-2': 'Avant-hier' }
  return (
    <div className="flex flex-wrap gap-1.5">
      {[-1, -2, -3, -4, -5, -6, -7].map((o) => {
        const active = o === offset
        return (
          <button
            key={o}
            onClick={() => setOffset(o)}
            disabled={disabled}
            className={`chip transition disabled:opacity-50 ${active ? 'bg-green text-white font-semibold' : 'border border-line hover:bg-green-soft/50'}`}
          >
            {labels[o] || frDate(dateAtOffset(o)).replace(/^\w/, (m) => m.toUpperCase()).replace(/ \d{4}$/, '')}
          </button>
        )
      })}
    </div>
  )
}

function ResultsTable({ results, openHorse, openCourse, pmuDate }) {
  return (
    <div className="card overflow-hidden">
      <div className="banner-green px-4 py-2.5">
        <span className="heading text-lg font-semibold">⭐ {results.length} cheval(aux) à racheter</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr>
              <th className="th">Course</th>
              <th className="th w-10">N°</th>
              <th className="th">Cheval</th>
              <th className="th text-center">Arrivée → fin</th>
              <th className="th text-center">Places regagnées</th>
              <th className="th hidden sm:table-cell text-center">Dernier 600m</th>
              <th className="th hidden md:table-cell text-center">Vitesse max</th>
            </tr>
          </thead>
          <tbody>
            {results.map((r) => (
              <tr key={`${r.course.id}-${r.num}`} className="hover:bg-green-soft/40 bg-green-soft/20">
                <td className="td">
                  <button
                    onClick={() => openCourse(r.course)}
                    className="text-left hover:underline"
                    title={`${r.course.hippodrome} · ${disciplineLabel(r.course.discipline)} · ${metres(r.course.distance)}`}
                  >
                    <span className="heading text-green font-semibold">R{r.course.R}C{r.course.C}</span>
                    <span className="text-xs text-muted ml-1">{r.course.hippodrome}</span>
                  </button>
                </td>
                <td className="td"><span className="num-badge">{r.num}</span></td>
                <td className="td">
                  <HorseName nom={r.cheval} onClick={() => openHorse(r.cheval, { perfCtx: { pmuDate, R: r.course.R, C: r.course.C } })} />
                  {r.topSpeed && <Badge className="bg-gold text-ink ml-1">⚡ + rapide</Badge>}
                  {r.closerQuality === 'fort' && (
                    <Badge className="bg-sky-100 text-sky-800 ml-1" title="A fini fort dans un train soutenu — vraie valeur">✓ valeur sûre</Badge>
                  )}
                  {r.closerQuality === 'nuance' && (
                    <Badge className="bg-amber-100 text-amber-800 ml-1" title="Pointe de fin flattée par un petit train — à nuancer">~ à nuancer</Badge>
                  )}
                </td>
                <td className="td text-center text-sm">
                  <span className="text-muted">{r.rang}ᵉ</span>
                  <span className="mx-1">→</span>
                  <span className="font-bold text-green-deep">{r.finishSpeedRank}ᵉ de fin</span>
                </td>
                <td className="td text-center">
                  <Badge className="bg-green text-white">+{r.finishSpeedGain}</Badge>
                </td>
                <td className="td hidden sm:table-cell text-center text-sm font-semibold">{r.derniers600m || '—'}</td>
                <td className="td hidden md:table-cell text-center text-sm text-muted">{r.vitesseMax != null ? `${r.vitesseMax} km/h` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
