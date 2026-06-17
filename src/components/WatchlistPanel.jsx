// Panneau latéral « Mes chevaux suivis » — vue façon Equidia : onglets par jour
// (Aujourd'hui / Demain / Après-demain), engagements groupés par course, cartes
// cheval (numéro + casaque + jockey/entraîneur + notes) avec accès fiche & résultats.
// Un mode « gestion » liste tous les suivis (forme + retrait). 100 % données réelles.
import { useEffect, useState } from 'react'
import { followedHorses, onWatchlistChange, toggleFollow, getNotes } from '../services/watchlist.js'
import { getHorse, onDbChange } from '../services/horsesDB.js'
import { findUpcomingEngagements } from '../services/engagements.js'
import { fromPmuDate, hhmm, raceStatus } from '../utils/dates.js'
import { useApp } from './AppContext.jsx'
import { EmptyState, Spinner, Casaque } from './ui.jsx'

const DAYS = 3
const DAY = 864e5
const K = (n) => (n || '').toUpperCase().trim()
const DAY_TABS = ["Aujourd'hui", 'Demain', 'Après-demain']
const todayMidnight = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d }

// Libellé d'état d'une course (2 lignes possibles) à partir du statut PMU + l'heure.
function statusLines(e) {
  if (/DEFINITIF|DEFINITIVE/.test(e.statut || '')) return ['Arrivée', 'Définitive']
  const fini = /ARRIVEE|FIN_COURSE|RESULTAT/.test(e.statut || '')
  const s = raceStatus(e.heure, fini)
  if (s === 'terminee') return ['Arrivée', '']
  if (s === 'encours') return ['En cours', '']
  return ['À venir', '']
}

const posColor = (p) =>
  p == null ? 'bg-page text-muted border border-line'
    : p === 1 ? 'bg-green text-white'
    : p <= 3 ? 'bg-gold text-ink'
    : 'bg-page text-muted border border-line'

// Pastilles de forme : dernières positions réelles (la plus récente à gauche).
function FormDots({ courses }) {
  const last = (courses || []).slice(0, 6)
  if (!last.length) return null
  return (
    <div className="flex items-center gap-1 mt-1" title="Dernières performances (la plus récente à gauche)">
      {last.map((c, i) => (
        <span key={c.id || i} className={`inline-flex items-center justify-center min-w-4 h-4 px-1 rounded-full text-[9px] font-bold ${posColor(c.position)}`}>
          {c.position ?? '·'}
        </span>
      ))}
    </div>
  )
}

export default function WatchlistPanel() {
  const { watchlistOpen, setWatchlistOpen, openHorse, openCourse } = useApp()
  const [mode, setMode] = useState('engagements') // 'engagements' | 'manage'
  const [day, setDay] = useState(0)
  const [eng, setEng] = useState(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [, force] = useState(0)

  useEffect(() => {
    const o1 = onWatchlistChange(() => force((x) => x + 1))
    const o2 = onDbChange(() => force((x) => x + 1))
    return () => { o1(); o2() }
  }, [])

  const load = async () => {
    const names = followedHorses().map((w) => w.nom)
    if (!names.length) { setEng({}); return }
    setBusy(true)
    try {
      const r = await findUpcomingEngagements(names, DAYS, (i, t) => setMsg(`Jour ${i}/${t}…`))
      setEng(r)
    } finally { setBusy(false); setMsg('') }
  }

  // Chargement auto des engagements à l'ouverture du panneau (cache 3 h côté client).
  useEffect(() => {
    if (watchlistOpen && eng == null && !busy) load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watchlistOpen])

  if (!watchlistOpen) return null

  const horses = followedHorses()
  const dayBase = todayMidnight().getTime()
  const offsetOf = (pmu) => { try { return Math.round((fromPmuDate(pmu).getTime() - dayBase) / DAY) } catch { return -1 } }

  // Tous les engagements à plat, enrichis du nom d'affichage du cheval suivi.
  const all = horses.flatMap((w) => (eng?.[K(w.nom)] || []).map((e) => ({ ...e, nom: w.nom })))
  const byDay = [[], [], []]
  for (const e of all) { const o = offsetOf(e.date); if (o >= 0 && o < DAYS) byDay[o].push(e) }

  // Jour sélectionné : regroupement par course (R-C), trié par heure de départ.
  const groups = []
  const gmap = new Map()
  byDay[day].sort((a, b) => (a.heure || 0) - (b.heure || 0))
  for (const e of byDay[day]) {
    const key = `${e.R}-${e.C}`
    if (!gmap.has(key)) {
      const g = { key, R: e.R, C: e.C, hippodrome: e.hippodrome, libelle: e.libelle, heure: e.heure, statut: e.statut, horses: [] }
      gmap.set(key, g); groups.push(g)
    }
    gmap.get(key).horses.push(e)
  }

  const goHorse = (nom) => { setWatchlistOpen(false); openHorse(nom) }
  const goCourse = (e) => {
    setWatchlistOpen(false)
    openCourse({ pmuDate: e.date, R: e.R, C: e.C, hippodrome: e.hippodrome, heure: e.heure, libelle: e.libelle, discipline: e.discipline })
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end" onClick={() => setWatchlistOpen(false)}>
      <div className="absolute inset-0 bg-ink/30" />
      <aside className="relative w-full max-w-sm bg-surface h-full shadow-2xl flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="px-4 py-3 flex items-center justify-between border-b border-line">
          <h2 className="heading text-lg text-green-deep">
            Mes chevaux suivis {horses.length > 0 && <span className="text-muted text-sm">({horses.length})</span>}
          </h2>
          <div className="flex items-center gap-2">
            {mode === 'engagements' && (
              <button onClick={load} disabled={busy} className="text-muted hover:text-green text-lg disabled:opacity-40" title="Rafraîchir les engagements">↻</button>
            )}
            <button onClick={() => setWatchlistOpen(false)} className="text-muted hover:text-ink text-xl">✕</button>
          </div>
        </div>

        {mode === 'engagements' ? (
          <>
            {/* Onglets jours */}
            <div className="flex border-b border-line">
              {DAY_TABS.map((label, i) => (
                <button
                  key={i}
                  onClick={() => setDay(i)}
                  className={`flex-1 py-2.5 text-center border-b-2 transition ${
                    day === i ? 'border-green text-green-deep' : 'border-transparent text-muted hover:text-green'
                  }`}
                >
                  <div className="text-sm font-semibold leading-tight">{label}</div>
                  <div className="text-xs">({byDay[i].length})</div>
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto p-3">
              {!horses.length && (
                <EmptyState icon="⭐" title="Aucun cheval suivi" hint="Cliquez sur l'étoile à côté d'un nom de cheval pour le suivre." />
              )}
              {horses.length > 0 && busy && eng == null && (
                <Spinner label={`Scan des partants PMU… ${msg} (peut prendre ~1 min la 1ʳᵉ fois)`} />
              )}
              {horses.length > 0 && eng != null && !groups.length && (
                <p className="text-sm text-muted text-center py-8">
                  Aucun de tes suivis n'est engagé {day === 0 ? "aujourd'hui" : day === 1 ? 'demain' : 'après-demain'}.
                </p>
              )}
              {groups.map((g) => {
                const [l1, l2] = statusLines(g)
                return (
                  <div key={g.key} className="mb-4">
                    <div className="flex items-baseline justify-between gap-2 px-1 pb-2">
                      <span className="heading text-sm font-semibold text-ink truncate">
                        R{g.R}C{g.C} · {g.hippodrome}
                      </span>
                      <span className="text-right text-xs text-green-deep leading-tight shrink-0">
                        {hhmm(g.heure)} - {l1}{l2 && <><br />{l2}</>}
                      </span>
                    </div>
                    {g.horses.map((e) => (
                      <EngagementCard key={`${g.key}-${e.nom}`} e={e} onHorse={goHorse} onCourse={goCourse} />
                    ))}
                  </div>
                )
              })}
            </div>
          </>
        ) : (
          <ManageList horses={horses} onHorse={goHorse} />
        )}

        <div className="p-3 border-t border-line">
          <button
            onClick={() => setMode((m) => (m === 'manage' ? 'engagements' : 'manage'))}
            className="w-full rounded-full bg-green-deep text-white font-semibold py-3 hover:brightness-110 transition"
          >
            {mode === 'manage' ? '← Retour aux engagements' : 'Gérer tous mes chevaux suivis'}
          </button>
        </div>
      </aside>
    </div>
  )
}

// Carte d'un engagement : numéro + casaque, nom, jockey/entraîneur, notes,
// puis boutons Fiche cheval / Résultats. Façon programme Equidia.
function EngagementCard({ e, onHorse, onCourse }) {
  const nbNotes = getNotes(e.nom).length
  const struck = e.nonPartant ? 'line-through opacity-60' : ''
  return (
    <div className="card p-3 mb-3">
      <div className="flex items-start gap-3">
        <div className="flex flex-col items-center gap-1.5 w-10 shrink-0">
          <span className={`inline-flex h-9 w-9 items-center justify-center rounded-lg bg-page text-ink font-bold italic ${struck}`}>
            {e.num ?? '—'}
          </span>
          <Casaque url={e.casaque} alt={`Casaque ${e.nom}`} size="h-7 w-7" />
        </div>
        <div className="min-w-0 flex-1">
          <button onClick={() => onHorse(e.nom)} className={`font-bold text-ink hover:text-green hover:underline text-left truncate block ${struck}`}>
            {e.nom}
          </button>
          <div className="text-xs text-muted truncate mt-0.5">
            {e.jockey || '—'} / {e.entraineur || '—'}
          </div>
          {nbNotes > 0 && (
            <button onClick={() => onHorse(e.nom)} className="text-xs text-green hover:underline inline-flex items-center gap-1 mt-1">
              📝 {nbNotes} note{nbNotes > 1 ? 's' : ''}
            </button>
          )}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 mt-3">
        <button
          onClick={() => onHorse(e.nom)}
          className="rounded-lg border border-green/40 text-green-deep font-semibold py-2 text-sm hover:bg-green-soft transition"
        >
          Fiche cheval
        </button>
        <button
          onClick={() => onCourse(e)}
          className="rounded-lg border border-green/40 text-green-deep font-semibold py-2 text-sm hover:bg-green-soft transition"
        >
          Résultats
        </button>
      </div>
    </div>
  )
}

// Mode gestion : liste de tous les chevaux suivis (forme + retrait + filtre).
function ManageList({ horses, onHorse }) {
  const [q, setQ] = useState('')
  const needle = q.trim().toUpperCase()
  const shown = needle ? horses.filter((h) => K(h.nom).includes(needle)) : horses
  return (
    <div className="flex-1 overflow-y-auto p-3 space-y-2">
      {horses.length > 0 && (
        <div className="relative mb-1">
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Rechercher un cheval suivi…"
            className="input text-sm pr-7"
          />
          {q && <button onClick={() => setQ('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-muted hover:text-ink" title="Effacer">✕</button>}
        </div>
      )}
      {!horses.length && <EmptyState icon="⭐" title="Aucun cheval suivi" hint="Cliquez sur l'étoile à côté d'un nom de cheval." />}
      {horses.length > 0 && !shown.length && (
        <p className="text-sm text-muted text-center py-4">Aucun cheval suivi ne correspond à « {q} ».</p>
      )}
      {shown.map((h) => {
        const mem = getHorse(h.nom)
        const nbNotes = getNotes(h.nom).length
        return (
          <div key={h.nom} className="card p-3">
            <div className="flex items-center justify-between gap-2">
              <button onClick={() => onHorse(h.nom)} className="font-bold hover:text-green hover:underline text-left truncate">
                ★ {h.nom}
              </button>
              <button onClick={() => toggleFollow(h.nom)} className="text-xs text-rose-600 hover:underline shrink-0">Retirer</button>
            </div>
            <FormDots courses={mem?.coursesConnues} />
            <div className="text-xs text-muted mt-1 space-y-0.5">
              {mem?.entraineur && <div>Entraîneur : {mem.entraineur}</div>}
              {nbNotes > 0 && <div>{nbNotes} note{nbNotes > 1 ? 's' : ''}</div>}
            </div>
          </div>
        )
      })}
    </div>
  )
}
