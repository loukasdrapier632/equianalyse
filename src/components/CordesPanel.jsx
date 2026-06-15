// Statistiques de cordes TurfData (api.turfdata.fr — données réelles).
// CordesExplorer : tous les hippodromes (onglet Data).
// CourseCordes : panneau compact pour l'hippodrome d'une course (CourseView).
import { useEffect, useMemo, useState } from 'react'
import { turfdataHippodromes, turfdataCordes } from '../services/external.js'
import { Section, Spinner, EmptyState, Badge } from './ui.jsx'
import { euros } from '../utils/format.js'

export const CORDE_CATEGORIES = {
  S: 'Sprints',
  M: 'Mile',
  I: 'Intermédiaires',
  T: 'Tenue',
  L: 'Longue distance',
}

// Catégorie probable d'une course selon sa distance (mêmes familles que TurfData).
export function categoryForDistance(d) {
  if (d == null) return null
  if (d <= 1200) return 'S'
  if (d <= 1700) return 'M'
  if (d <= 2100) return 'I'
  if (d <= 2800) return 'T'
  return 'L'
}

// « Deauville » / « PARISLONGCHAMP » → clé de comparaison sans accents ni espaces.
export function normHippo(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]/g, '')
}

export function findHippoPath(list, name) {
  const target = normHippo(name)
  if (!target) return null
  const exact = list.find((h) => normHippo(h.libelle) === target || normHippo(h.path) === target)
  if (exact) return exact
  return list.find((h) => target.includes(normHippo(h.libelle)) || normHippo(h.libelle).includes(target)) || null
}

// --- Classement (liste de barres) ----------------------------------------------

function CordesRanking({ rows, compact = false }) {
  const shown = compact ? rows.slice(0, 8) : rows
  const max = Math.max(...rows.map((r) => r.nbvictoires), 1)
  return (
    <ol className="space-y-1.5">
      {shown.map((r, i) => (
        <li key={r.corde} className="flex items-center gap-2">
          <span
            className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
              i === 0 ? 'bg-gold text-ink' : i < 3 ? 'bg-green text-white' : 'bg-page text-muted border border-line'
            }`}
          >
            {i + 1}
          </span>
          <span className="w-20 text-sm font-semibold shrink-0">Corde {r.corde}</span>
          <div className="flex-1 h-2.5 rounded bg-page overflow-hidden">
            <div className="h-full bg-green-bright" style={{ width: `${(r.nbvictoires / max) * 100}%` }} />
          </div>
          <span className="w-16 text-right text-sm font-bold text-green-deep shrink-0">{r.nbvictoires}</span>
          {!compact && <span className="w-28 text-right text-xs text-muted shrink-0 hidden sm:inline">{euros(r.gains)}</span>}
        </li>
      ))}
    </ol>
  )
}

function useCordes(path) {
  const [data, setData] = useState(null)
  useEffect(() => {
    if (!path) return
    let dead = false
    setData(null)
    turfdataCordes(path).then((d) => !dead && setData(d))
    return () => { dead = true }
  }, [path])
  return data
}

function sortedRows(data, cat) {
  const src = cat === 'G' ? data.cordes : data.parDistance?.[cat] || []
  return src.slice().sort((a, b) => b.nbvictoires - a.nbvictoires || b.gains - a.gains)
}

function CategoryChips({ data, cat, setCat }) {
  const cats = ['G', ...Object.keys(CORDE_CATEGORIES).filter((k) => data.parDistance?.[k]?.length)]
  return (
    <div className="flex items-center gap-1.5 flex-wrap">
      {cats.map((k) => (
        <button
          key={k}
          onClick={() => setCat(k)}
          className={`chip ${cat === k ? 'bg-green text-white' : 'bg-page text-muted hover:bg-green-soft'}`}
        >
          {k === 'G' ? 'Global' : CORDE_CATEGORIES[k]}
        </button>
      ))}
    </div>
  )
}

// --- Explorateur complet (onglet Data) ------------------------------------------

export function CordesExplorer() {
  const [hippos, setHippos] = useState(null)
  const [query, setQuery] = useState('')
  const [path, setPath] = useState('')
  const [cat, setCat] = useState('G')

  useEffect(() => {
    let dead = false
    turfdataHippodromes().then((d) => {
      if (dead) return
      setHippos(d)
      if (d.available) {
        // Premier hippodrome avec des données de cordes par défaut.
        const first = d.hippodromes.find((h) => h.date_maj_cordes)
        if (first) setPath((p) => p || first.path)
      }
    })
    return () => { dead = true }
  }, [])

  const list = hippos?.available ? hippos.hippodromes : []
  const filtered = useMemo(() => {
    const q = normHippo(query)
    return q ? list.filter((h) => normHippo(h.libelle).includes(q)) : list
  }, [list, query])
  const current = list.find((h) => h.path === path)
  const data = useCordes(path)

  return (
    <Section
      title="🟢 Meilleures cordes par hippodrome — TurfData"
      right={current?.date_maj_cordes && (
        <Badge className="bg-page text-muted">
          maj {new Date(current.date_maj_cordes).toLocaleDateString('fr-FR')}
        </Badge>
      )}
    >
      {!hippos && <Spinner label="Hippodromes TurfData…" />}
      {hippos && !hippos.available && (
        <EmptyState icon="📡" title="TurfData injoignable" hint={`${hippos.reason}. Aucune donnée simulée n'est affichée.`} />
      )}
      {hippos?.available && (
        <>
          <div className="grid sm:grid-cols-2 gap-2 mb-3">
            <input
              className="input"
              placeholder={`Rechercher parmi ${list.length} hippodromes…`}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <select className="input" value={path} onChange={(e) => setPath(e.target.value)}>
              {filtered.map((h) => (
                <option key={h.path} value={h.path} disabled={!h.date_maj_cordes}>
                  {h.libelle}{h.date_maj_cordes ? '' : ' (pas de données)'}
                </option>
              ))}
            </select>
          </div>
          {path && (
            <>
              {data?.available && <div className="mb-3"><CategoryChips data={data} cat={cat} setCat={setCat} /></div>}
              {!data && <Spinner label="Stats de cordes…" />}
              {data && !data.available && (
                <EmptyState icon="📡" title="Cordes indisponibles pour cet hippodrome" hint={data.reason} />
              )}
              {data?.available && (
                <CordesBody data={data} cat={cat} />
              )}
            </>
          )}
        </>
      )}
    </Section>
  )
}

function CordesBody({ data, cat }) {
  const rows = sortedRows(data, cat)
  if (!rows.length) return <EmptyState icon="📭" title="Pas de statistiques pour cette catégorie" />
  return (
    <>
      <p className="text-xs text-muted mb-2">
        Classement par nombre de victoires{cat !== 'G' ? ` — catégorie ${CORDE_CATEGORIES[cat]}` : ' — toutes distances'} (gains cumulés à droite).
      </p>
      <CordesRanking rows={rows} />
    </>
  )
}

// --- Panneau compact pour une course --------------------------------------------

// Corps SANS Section : le classement de cordes pour l'hippodrome d'une course,
// destiné à être intégré dans un panneau plus large (Stats hippodrome).
// `onAvail(bool|undefined)` remonte la disponibilité (undefined = en cours).
export function CourseCordesInner({ hippodrome, distance, onAvail }) {
  const [hippos, setHippos] = useState(null)
  const [cat, setCat] = useState(null)

  useEffect(() => {
    let dead = false
    turfdataHippodromes().then((d) => !dead && setHippos(d))
    return () => { dead = true }
  }, [])

  const match = hippos?.available ? findHippoPath(hippos.hippodromes, hippodrome) : null
  const noStats = !!hippos && (!match || !match.date_maj_cordes)
  const data = useCordes(!noStats && match?.date_maj_cordes ? match.path : null)
  const autoCat = categoryForDistance(distance)
  const activeCat = cat || (data?.available && autoCat && data.parDistance?.[autoCat]?.length ? autoCat : 'G')

  const avail = noStats ? false : (data ? !!data.available : undefined)
  useEffect(() => { if (onAvail) onAvail(avail) }, [avail]) // eslint-disable-line react-hooks/exhaustive-deps

  if (noStats) return null
  if (!data) return <Spinner label="Stats de cordes…" />
  if (!data.available) return null
  return (
    <div>
      <div className="flex items-center gap-2 mb-2">
        <span className="text-xs font-semibold text-green-deep uppercase">🎯 Meilleures cordes{match?.libelle ? ` — ${match.libelle}` : ''}</span>
        <Badge className="bg-green-soft text-green">✓ turfdata.fr</Badge>
      </div>
      <div className="mb-2"><CategoryChips data={data} cat={activeCat} setCat={setCat} /></div>
      <CordesRanking rows={sortedRows(data, activeCat)} compact />
      {autoCat && activeCat === autoCat && (
        <p className="text-[11px] text-muted mt-2">
          Catégorie {CORDE_CATEGORIES[autoCat]} présélectionnée d'après la distance de la course ({distance} m).
        </p>
      )}
    </div>
  )
}

export function CourseCordes({ hippodrome, distance }) {
  const [hippos, setHippos] = useState(null)
  const [cat, setCat] = useState(null)

  useEffect(() => {
    let dead = false
    turfdataHippodromes().then((d) => !dead && setHippos(d))
    return () => { dead = true }
  }, [])

  const match = hippos?.available ? findHippoPath(hippos.hippodromes, hippodrome) : null
  const data = useCordes(match?.date_maj_cordes ? match.path : null)
  const autoCat = categoryForDistance(distance)
  const activeCat = cat || (data?.available && autoCat && data.parDistance?.[autoCat]?.length ? autoCat : 'G')

  // Hippodrome inconnu de TurfData ou sans stats : on ne montre rien (honnête).
  if (hippos && (!match || !match.date_maj_cordes)) return null
  if (data && !data.available) return null

  return (
    <Section
      title={`🎯 Meilleures cordes à ${match?.libelle || hippodrome}`}
      right={data?.available && <Badge className="bg-green-soft text-green">✓ turfdata.fr</Badge>}
    >
      {!data && <Spinner label="Stats de cordes…" />}
      {data?.available && (
        <>
          <div className="mb-3"><CategoryChips data={data} cat={activeCat} setCat={setCat} /></div>
          <CordesRanking rows={sortedRows(data, activeCat)} compact />
          {autoCat && activeCat === autoCat && (
            <p className="text-[11px] text-muted mt-2">
              Catégorie {CORDE_CATEGORIES[autoCat]} présélectionnée d'après la distance de la course ({distance} m).
            </p>
          )}
        </>
      )}
    </Section>
  )
}
