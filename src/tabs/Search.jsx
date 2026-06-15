// Recherche : autocomplétion sur la base mémorielle locale (chevaux réels
// déjà croisés via PMU) + annuaire Geny des jockeys et entraîneurs.
import { useEffect, useRef, useState } from 'react'
import { searchHorses, horseCount, onDbChange } from '../services/horsesDB.js'
import { isFollowed } from '../services/watchlist.js'
import { genySearch } from '../services/external.js'
import { exportAll, importAll } from '../services/storage.js'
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
        <BackupControls />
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

// Sauvegarde / restauration de TOUTES les données perso (suivis, mémoire de
// recherche, journal, notations, papier…) dans un fichier JSON. Filet de sécurité
// fiable quand la sync cloud échoue (gros store horsesDB) : Exporter sur l'appareil
// qui a les données → transférer le fichier → Importer sur l'autre (fusion, sans perte).
function BackupControls() {
  const fileRef = useRef(null)
  const [msg, setMsg] = useState(null)

  const doExport = () => {
    const data = exportAll()
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `equianalyse-sauvegarde-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const doImport = (e) => {
    const file = e.target.files?.[0]
    e.target.value = '' // permet de réimporter le même fichier
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const n = importAll(JSON.parse(reader.result))
        setMsg(`✅ ${n} ensemble(s) importé(s). Rechargement…`)
        setTimeout(() => location.reload(), 1200)
      } catch {
        setMsg('❌ Fichier invalide (JSON attendu).')
      }
    }
    reader.readAsText(file)
  }

  return (
    <div className="mt-3 pt-3 border-t border-line flex items-center gap-2 flex-wrap">
      <span className="text-[11px] text-muted mr-1">Sauvegarde / transfert d'appareil :</span>
      <button onClick={doExport} className="chip bg-green-soft text-green hover:bg-green hover:text-white text-xs">⬇️ Exporter</button>
      <button onClick={() => fileRef.current?.click()} className="chip bg-page text-ink border border-line hover:bg-green-soft text-xs">⬆️ Importer</button>
      <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={doImport} />
      {msg && <span className="text-[11px] text-muted">{msg}</span>}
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
