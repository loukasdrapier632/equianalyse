// Recherche : autocomplétion sur la base mémorielle locale (chevaux réels
// déjà croisés via PMU) + annuaire Geny des jockeys et entraîneurs.
import { useEffect, useState } from 'react'
import { searchHorses, horseCount, onDbChange } from '../services/horsesDB.js'
import { isFollowed } from '../services/watchlist.js'
import { genySearch } from '../services/external.js'
import { useApp } from '../components/AppContext.jsx'
import { EmptyState, Spinner } from '../components/ui.jsx'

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
        <h2 className="heading text-lg text-green-deep mb-2">Rechercher un cheval</h2>
        <input
          className="input text-base"
          placeholder="Nom du cheval (min. 2 lettres)…"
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
          {!results.length && <EmptyState icon="🔍" title="Aucun cheval trouvé" hint="Ce cheval n'a pas encore été croisé. Parcourez le programme du jour ou les archives pour enrichir la mémoire." />}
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

      {q.length >= 3 && <PersonResults q={q} />}

      {q.length < 2 && count === 0 && (
        <EmptyState icon="🧠" title="La mémoire est vide" hint="Ouvrez l'onglet Aujourd'hui : les partants seront automatiquement indexés." />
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
