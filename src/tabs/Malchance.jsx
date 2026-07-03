// Onglet « Malchance » : scanne TOUTES les courses courues d'un jour (toutes
// disciplines) et détecte les chevaux malchanceux à partir des comptes rendus
// officiels d'après-course (PMU source GENY — la relecture professionnelle du
// replay de chaque course). L'algorithme (services/malchance.js) score les
// tournures de gêne/parcours raté ; chaque détection ouvre le replay vidéo
// intégré pour vérifier l'incident à l'image. Scan à la demande (bouton),
// concurrence limitée — les courses passées sont immuables donc bien cachées.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  getProgramme, flattenProgramme, getCourse, getParticipants,
  normParticipant, parseArrivee, normRaceReport, disciplineLabel,
} from '../services/pmu.js'
import { analyseComment, lengthBand } from '../services/malchance.js'
import { toPmuDate, fromPmuDate, frDate } from '../utils/dates.js'
import { metres } from '../utils/format.js'
import { useApp } from '../components/AppContext.jsx'
import { Spinner, EmptyState, ErrorBanner, HorseName, FollowStar, Badge } from '../components/ui.jsx'

const dateAtOffset = (offset) => {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  return d
}

// Couleur des pastilles selon le poids du signal (3 = incident franc).
const hitClass = (w) =>
  w >= 3 ? 'bg-rose-100 text-rose-800' : w === 2 ? 'bg-amber-100 text-amber-800' : 'bg-sky-100 text-sky-800'

export default function Malchance() {
  const { openHorse, openCourse, openReplay } = useApp()
  const [offset, setOffset] = useState(0) // aujourd'hui : les comptes rendus tombent juste après chaque course
  const pmuDate = useMemo(() => toPmuDate(dateAtOffset(offset)), [offset])

  const [prog, setProg] = useState(null)
  const [error, setError] = useState(null)
  const [scanning, setScanning] = useState(false)
  const [progress, setProgress] = useState({ done: 0, total: 0 })
  const [results, setResults] = useState(null) // null = pas encore scanné
  const [skipped, setSkipped] = useState(0) // courses pas encore courues/commentées
  const cancelRef = useRef(false)

  // Charge le programme du jour sélectionné (réinitialise le scan).
  useEffect(() => {
    let dead = false
    cancelRef.current = true
    setProg(null); setError(null); setResults(null); setScanning(false); setSkipped(0)
    getProgramme(pmuDate)
      .then((d) => !dead && setProg(d))
      .catch((e) => !dead && setError('Programme PMU injoignable : ' + e.message))
    return () => { dead = true }
  }, [pmuDate])

  const courses = useMemo(() => (prog ? flattenProgramme(prog).courses : []), [prog])

  const scan = useCallback(async () => {
    cancelRef.current = false
    setScanning(true)
    setResults([])
    setSkipped(0)
    setProgress({ done: 0, total: courses.length })
    const found = []
    const queue = [...courses]
    let done = 0
    let skip = 0
    const worker = async () => {
      while (queue.length && !cancelRef.current) {
        const c = queue.shift()
        try {
          // Détail de course : arrivée officielle + commentaire de course. Pas
          // d'arrivée = course pas encore courue → on passe (comptée à part).
          const detail = await getCourse(pmuDate, c.R, c.C)
          if (!detail?.ordreArrivee?.length) { skip++; setSkipped(skip) }
          else {
            const order = new Map(parseArrivee(detail).map((a) => [a.num, a.position]))
            const report = normRaceReport(detail)
            const pData = await getParticipants(pmuDate, c.R, c.C)
            const parts = (pData?.participants || []).map(normParticipant)
            const partants = parts.filter((p) => !p.nonPartant)
            const commented = partants.filter((p) => p.commentaire)
            // Compte rendu complet de la course, réutilisé par le panneau replay.
            const runners = commented
              .map((p) => ({ num: p.num, pos: order.get(p.num) ?? '—', nom: p.nom, comment: p.commentaire }))
              .sort((a, b) => (order.get(a.num) ?? 999) - (order.get(b.num) ?? 999))
            for (const p of commented) {
              const a = analyseComment(p.commentaire)
              if (!a.retenu) continue
              found.push({
                course: c, num: p.num, nom: p.nom, cote: p.cote,
                pos: order.get(p.num) ?? null, nbPartants: partants.length,
                score: a.score, longueurs: a.longueurs, hits: a.hits, segments: a.segments,
                raceComment: report?.commentaire || null, runners,
              })
            }
          }
        } catch { /* course injoignable : on ignore */ }
        if (cancelRef.current) return
        done++
        setProgress({ done, total: courses.length })
        // Tri : plus de longueurs perdues estimées d'abord (préjudice le plus lourd),
        // puis score de détection, puis les mieux cotés — pour hiérarchiser les rachats.
        setResults([...found].sort(
          (a, b) => (b.longueurs ?? 0) - (a.longueurs ?? 0) || b.score - a.score ||
            (a.cote ?? 999) - (b.cote ?? 999) || (a.pos ?? 99) - (b.pos ?? 99)
        ))
      }
    }
    await Promise.all([worker(), worker(), worker()])
    if (!cancelRef.current) setScanning(false)
  }, [courses, pmuDate])

  useEffect(() => () => { cancelRef.current = true }, [])

  return (
    <div className="space-y-4">
      <div>
        <h2 className="heading text-lg text-green-deep">🍀 Malchance — chevaux gênés repérés au replay</h2>
        <p className="text-sm text-muted mt-1">
          Scan de <b>toutes les courses courues du jour</b> : l'algorithme lit le <b>compte rendu officiel
          d'après-course</b> de chaque cheval (la relecture du replay, source PMU/Geny) et détecte les
          malchanceux — gêné, enfermé, bousculé, sans ouverture, lancé trop tard… Chaque détection ouvre
          le <b>replay vidéo</b> pour vérifier l'incident à l'image.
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
              <span className="text-sm text-muted">{courses.length} course(s) au programme</span>
              {courses.length > 0 && !scanning && (
                <button
                  onClick={scan}
                  className="chip ml-auto bg-green text-white font-semibold hover:bg-green-deep transition"
                >
                  {results ? '🔄 Relancer le scan' : '🍀 Scanner les comptes rendus'}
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

            {scanning && (
              <div className="mt-3">
                <div className="h-2 rounded-full bg-green-soft overflow-hidden">
                  <div
                    className="h-full bg-green transition-all"
                    style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }}
                  />
                </div>
                <div className="text-xs text-muted mt-1">
                  Analyse {progress.done}/{progress.total} courses… ({(results || []).length} malchanceux trouvé(s)
                  {skipped > 0 ? ` · ${skipped} pas encore courue(s)` : ''})
                </div>
              </div>
            )}

            {!scanning && results && skipped > 0 && (
              <div className="text-xs text-muted mt-2">
                {skipped} course(s) pas encore courue(s) ou sans compte rendu — relance le scan plus tard pour les couvrir.
              </div>
            )}
          </div>

          {results && results.length > 0 && (
            <ResultsList
              results={results}
              openHorse={openHorse}
              openCourse={openCourse}
              openReplay={openReplay}
              pmuDate={pmuDate}
            />
          )}

          {results && results.length === 0 && !scanning && (
            <EmptyState
              icon="✅"
              title="Aucun malchanceux détecté"
              hint="Les comptes rendus des courses courues ne signalent pas d'incident notable — ou les courses du jour ne sont pas encore commentées."
            />
          )}
        </>
      )}

      <p className="text-xs text-muted">
        🍀 <b>Malchance</b> = score de gêne calculé sur le compte rendu officiel d'après-course (rédigé par des
        professionnels qui visionnent le replay). <span className="chip bg-rose-100 text-rose-800 text-[10px]">rouge</span> incident
        subi · <span className="chip bg-amber-100 text-amber-800 text-[10px]">ambre</span> parcours défavorable ·{' '}
        <span className="chip bg-sky-100 text-sky-800 text-[10px]">bleu</span> a fini fort. Le badge{' '}
        <span className="chip bg-amber-100 text-amber-800 text-[10px]">≈ L perdues</span> est une <b>estimation</b> de
        l'ampleur du préjudice (déduite de la nature des incidents, pas une mesure) qui classe les rachats du plus lésé
        au moins lésé. Clique ▶ pour vérifier au replay, le nom pour ouvrir la fiche du cheval.
      </p>
    </div>
  )
}

function DayNav({ offset, setOffset, disabled }) {
  const labels = { 0: "Aujourd'hui", '-1': 'Hier', '-2': 'Avant-hier' }
  return (
    <div className="flex flex-wrap gap-1.5">
      {[0, -1, -2, -3, -4, -5, -6, -7].map((o) => {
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

function ResultsList({ results, openHorse, openCourse, openReplay, pmuDate }) {
  return (
    <div className="card overflow-hidden">
      <div className="banner-green px-4 py-2.5">
        <span className="heading text-lg font-semibold">🍀 {results.length} cheval(aux) malchanceux</span>
      </div>
      <ul className="divide-y divide-line">
        {results.map((r) => (
          <li key={`${r.course.id}-${r.num}`} className="p-3 sm:p-4 hover:bg-green-soft/30">
            <div className="flex items-center gap-2 flex-wrap">
              <button
                onClick={() => openCourse(r.course)}
                className="text-left hover:underline"
                title={`${r.course.hippodrome} · ${disciplineLabel(r.course.discipline)} · ${metres(r.course.distance)}`}
              >
                <span className="heading text-green font-semibold">R{r.course.R}C{r.course.C}</span>
                <span className="text-xs text-muted ml-1">{r.course.hippodrome}</span>
              </button>
              <span className="num-badge">{r.num}</span>
              <FollowStar nom={r.nom} />
              <HorseName nom={r.nom} onClick={() => openHorse(r.nom, { perfCtx: { pmuDate, R: r.course.R, C: r.course.C } })} />
              <span className="text-sm text-muted">
                {r.pos != null ? `${r.pos}ᵉ/${r.nbPartants}` : 'non classé'}
                {r.cote != null && ` · cote ${r.cote}`}
              </span>
              {r.cote != null && r.cote <= 4 && (r.pos == null || r.pos > 3) && (
                <Badge className="bg-gold text-ink" title="Bien coté au départ mais battu — la malchance a coûté cher">
                  Favori battu
                </Badge>
              )}
              <button
                onClick={() => openReplay({
                  pmuDate, R: r.course.R, C: r.course.C,
                  label: `${r.course.hippodrome} R${r.course.R}C${r.course.C}`,
                  comment: r.raceComment,
                  runners: r.runners,
                })}
                className="chip bg-green text-white text-[11px] hover:bg-green-deep ml-auto"
                title="Vérifier l'incident au replay vidéo"
              >▶ Replay</button>
            </div>

            <div className="flex flex-wrap gap-1 mt-2">
              <Badge className="bg-green text-white" title="Score de malchance (somme des signaux)">🍀 {r.score}</Badge>
              {r.longueurs > 0 && (
                <Badge
                  className={lengthBand(r.longueurs).cls}
                  title="Longueurs perdues ESTIMÉES d'après la nature des incidents (heuristique, pas une mesure) — sert à hiérarchiser les rachats"
                >
                  ≈ {r.longueurs} L perdue{r.longueurs >= 2 ? 's' : ''}
                </Badge>
              )}
              {r.hits.map((h) => (
                <Badge key={h.label} className={hitClass(h.w)}>{h.label}</Badge>
              ))}
            </div>

            <p className="text-sm text-ink leading-relaxed mt-2">
              {r.segments.map((s, i) =>
                s.hit ? <mark key={i} className="bg-gold/40 text-ink rounded px-0.5">{s.text}</mark> : <span key={i}>{s.text}</span>
              )}
            </p>
          </li>
        ))}
      </ul>
    </div>
  )
}
