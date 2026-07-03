// Recherche : autocomplétion sur la base mémorielle locale (chevaux réels
// déjà croisés via PMU) + TOUT l'index PMU Supabase (chevaux jamais croisés,
// à la France Galop) + annuaire Geny des jockeys et entraîneurs.
import { useEffect, useMemo, useState } from 'react'
import { searchHorses, horseCount, onDbChange } from '../services/horsesDB.js'
import { isFollowed } from '../services/watchlist.js'
import { searchIndexHorses, historyConfigured } from '../services/history.js'
import { genySearch } from '../services/external.js'
import { getProgramme, flattenProgramme } from '../services/pmu.js'
import { toPmuDate, fromPmuDate, frDate } from '../utils/dates.js'
import { useApp } from '../components/AppContext.jsx'
import { EmptyState, Spinner } from '../components/ui.jsx'

// Normalise pour une comparaison insensible à la casse et aux accents.
const norm = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

export default function Search() {
  const { openHorse } = useApp()
  const [q, setQ] = useState('')
  const [, force] = useState(0)
  useEffect(() => onDbChange(() => force((x) => x + 1)), [])

  const results = searchHorses(q)
  const count = horseCount()

  return (
    <div className="space-y-4 max-w-2xl mx-auto">
      <div className="card p-4">
        <h2 className="heading text-lg text-green-deep mb-2">Recherche</h2>
        <input
          className="input text-base"
          placeholder="Cheval, jockey, entraîneur ou hippodrome (min. 2 lettres)…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          autoFocus
        />
        <div className="text-xs text-muted mt-2">
          🧠 {count.toLocaleString('fr-FR')} {count > 1 ? 'chevaux' : 'cheval'} en mémoire — la base s'enrichit automatiquement
          à chaque course consultée (données réelles PMU).
        </div>
      </div>

      {q.length >= 2 && (
        <div className="card divide-y divide-line overflow-hidden">
          {!results.length && <EmptyState icon="🔍" title="Aucun cheval en mémoire locale" hint="Pas encore croisé dans l'app — la section « Tous les chevaux (index PMU) » ci-dessous cherche dans tout l'historique indexé." />}
          {results.map((h) => (
            <button
              key={h.nom}
              onClick={() => openHorse(h.nom)}
              className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-green-soft/50"
            >
              <span className="font-bold flex-1">
                {h.nom} {isFollowed(h.nom) && <span className="text-gold">★</span>}
              </span>
              <span className="text-xs text-muted">{h.entraineur || ''}</span>
              {h.dernierePosition != null && (
                <span className="chip bg-page text-muted">Dern. : {h.dernierePosition === 1 ? '1er' : h.dernierePosition + 'e'}</span>
              )}
              {h.prochaineCourse && <span className="chip bg-green-soft text-green">Engagé R{h.prochaineCourse.R}C{h.prochaineCourse.C}</span>}
            </button>
          ))}
        </div>
      )}

      {q.length >= 3 && historyConfigured() && (
        <IndexHorseResults q={q} exclude={new Set(results.map((h) => (h.nom || '').toUpperCase().trim()))} openHorse={openHorse} />
      )}

      {q.length >= 2 && <HippoResults q={q} />}

      {q.length >= 3 && <PersonResults q={q} />}

      {q.length < 2 && count === 0 && (
        <EmptyState icon="🧠" title="La mémoire est vide" hint="Ouvrez l'onglet Aujourd'hui : les partants seront automatiquement indexés." />
      )}
    </div>
  )
}

// Chevaux de TOUT l'index PMU (Supabase pmu_perf) : trouve un cheval jamais
// croisé localement et ouvre sa fiche complète (identité + carrière reconstruites
// depuis l'index, à la France Galop). Debounce pour ménager la RPC. Les noms déjà
// listés en mémoire locale sont exclus (pas de doublon à l'écran).
const dShort = (iso) => (iso ? new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: '2-digit' }) : null)

function IndexHorseResults({ q, exclude, openHorse }) {
  const [res, setRes] = useState(null)

  useEffect(() => {
    let dead = false
    setRes(null)
    const t = setTimeout(() => {
      searchIndexHorses(q).then((d) => !dead && setRes(d))
    }, 400)
    return () => { dead = true; clearTimeout(t) }
  }, [q])

  const rows = (res?.rows || []).filter((r) => !exclude.has((r.nom || '').toUpperCase().trim()))
  if (res?.available && !rows.length) return null
  if (res && !res.available && !res.needsSetup) return null
  return (
    <div className="card overflow-hidden">
      <div className="px-4 py-2 text-xs font-semibold text-muted uppercase border-b border-line">
        Tous les chevaux (index PMU complet)
      </div>
      {!res && <Spinner label="Recherche dans l'index PMU…" />}
      {res?.needsSetup && (
        <EmptyState icon="🛠️" title="Index à préparer" hint="Exécute supabase_horse_search.sql dans Supabase (SQL Editor → Run) pour activer la recherche sur tout l'index." />
      )}
      {rows.length > 0 && (
        <div className="divide-y divide-line">
          {rows.map((h) => (
            <button
              key={h.nom}
              onClick={() => openHorse(h.nom)}
              className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-green-soft/50"
            >
              <span>🐎</span>
              <span className="font-bold flex-1">
                {h.nom} {isFollowed(h.nom) && <span className="text-gold">★</span>}
              </span>
              {h.entraineur && <span className="text-xs text-muted truncate max-w-[10rem]">{h.entraineur}</span>}
              <span className="chip bg-page text-muted">{h.runs} crs · {h.wins} v.</span>
              {dShort(h.lastDate) && (
                <span className="chip bg-green-soft text-green">
                  Dern. {dShort(h.lastDate)}{h.lastRang != null ? ` · ${h.lastRang === 1 ? '1er' : h.lastRang + 'e'}` : ''}
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// Hippodromes en course aujourd'hui ou dans les jours à venir (programme PMU réel).
// Taper un hippodrome ouvre directement la vue « coup d'œil » de sa réunion.
const HIPPO_DAYS = 5 // aujourd'hui + 4 jours suivants

function HippoResults({ q }) {
  const { openReunionRecap } = useApp()
  const [reunions, setReunions] = useState(null) // [{ reunion, pmuDate }]

  // Charge une seule fois la fenêtre de jours (cache PMU partagé côté service).
  useEffect(() => {
    let dead = false
    const dates = Array.from({ length: HIPPO_DAYS }, (_, i) => {
      const d = new Date(); d.setDate(d.getDate() + i)
      return toPmuDate(d)
    })
    Promise.all(dates.map((pmuDate) =>
      getProgramme(pmuDate)
        .then((prog) => flattenProgramme(prog).reunions.map((reunion) => ({ reunion, pmuDate })))
        .catch(() => [])
    ))
      .then((lists) => !dead && setReunions(lists.flat()))
      .catch(() => !dead && setReunions([]))
    return () => { dead = true }
  }, [])

  const matches = useMemo(() => {
    if (!reunions) return null
    const nq = norm(q)
    return reunions
      .filter(({ reunion }) => norm(reunion.hippodrome?.libelleCourt || reunion.hippodrome?.libelleLong).includes(nq))
      .slice(0, 8)
  }, [reunions, q])

  if (matches && !matches.length) return null
  return (
    <div className="card overflow-hidden">
      <div className="px-4 py-2 text-xs font-semibold text-muted uppercase border-b border-line">
        Hippodromes (programme PMU à venir)
      </div>
      {!matches && <Spinner label="Lecture du programme…" />}
      {matches && (
        <div className="divide-y divide-line">
          {matches.map(({ reunion, pmuDate }) => (
            <button
              key={`${pmuDate}-${reunion.numOfficiel}`}
              onClick={() => openReunionRecap(reunion, pmuDate)}
              className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-green-soft/50"
            >
              <span>🏟️</span>
              <span className="font-bold flex-1">{reunion.hippodrome?.libelleCourt || reunion.hippodrome?.libelleLong}</span>
              <span className="chip bg-page text-muted capitalize">{frDate(fromPmuDate(pmuDate))}</span>
              <span className="chip bg-green-soft text-green">R{reunion.numOfficiel} · {(reunion.courses || []).length} c.</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// Jockeys & entraîneurs correspondants dans l'annuaire Geny (avec léger debounce
// pour ne pas marteler la recherche à chaque frappe).
function PersonResults({ q }) {
  const { openPerson } = useApp()
  const [res, setRes] = useState(null)

  useEffect(() => {
    let dead = false
    setRes(null)
    const t = setTimeout(() => {
      genySearch(q).then((d) => !dead && setRes(d))
    }, 400)
    return () => { dead = true; clearTimeout(t) }
  }, [q])

  if (res && (!res.available || !res.results.length)) return null
  return (
    <div className="card overflow-hidden">
      <div className="px-4 py-2 text-xs font-semibold text-muted uppercase border-b border-line">
        Jockeys & entraîneurs (annuaire Geny)
      </div>
      {!res && <Spinner label="Recherche Geny…" />}
      {res?.results && (
        <div className="divide-y divide-line">
          {res.results.slice(0, 8).map((r) => (
            <button
              key={`${r.kind}:${r.id}`}
              onClick={() => openPerson(r.kind, r.nom, r.id)}
              className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-green-soft/50"
            >
              <span>{r.kind === 'jockey' ? '🏇' : '🎓'}</span>
              <span className="font-bold flex-1">{r.nom}</span>
              <span className="chip bg-page text-muted">{r.kind === 'jockey' ? 'Jockey' : 'Entraîneur'}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
