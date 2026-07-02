// « Dernières performances » façon PMU/Equidia : une carte par course passée,
// onglets optionnels (Courses / Victoires / Places), déroulé de l'arrivée complète
// en place. Données 100 % réelles PMU (extractHorseHistory). Partagé par la fiche
// cheval (HorseSheet) et la vue course (CourseView).
import { useState } from 'react'
import { getFullPastRace } from '../services/pmu.js'
import { reductionKmSeconds, trotSpeedIndex, fmtReductionKm } from '../services/stats.js'
import { ordinal } from '../utils/format.js'
import { Spinner, EmptyState, PersonName } from './ui.jsx'
import PastRaceField from './PastRaceField.jsx'
import { useApp } from './AppContext.jsx'

// Réduction kilométrique → pastille de vitesse (trot/monté uniquement).
function SpeedCell({ sec }) {
  const idx = trotSpeedIndex(sec)
  const cls = idx >= 75 ? 'bg-green-soft text-green' : idx >= 55 ? 'bg-gold-soft text-gold-deep' : 'bg-page text-muted border border-line'
  return (
    <span className={`chip text-[11px] font-mono ${cls}`} title={`Indice vitesse ${idx}/100 · réduction ${fmtReductionKm(sec)} au km`}>
      {fmtReductionKm(sec)}
    </span>
  )
}

// Pastille de classement style PMU : « 3e/5 » (or = victoire, vert = placé).
function PlacePill({ pos, total }) {
  if (pos == null) return <span className="chip text-xs border border-line bg-page text-muted">NP</span>
  const cls = pos === 1 ? 'bg-gold text-ink' : pos <= 3 ? 'bg-green text-white' : 'bg-ink text-white'
  return (
    <span className={`chip text-xs font-bold ${cls}`}>
      {ordinal(pos)}{total ? `/${total}` : ''}
    </span>
  )
}

// Onglet de filtre (Courses / Victoires / Places).
function FilterTab({ active, onClick, label }) {
  return (
    <button
      onClick={onClick}
      className={`heading text-sm px-3 py-2 border-b-2 -mb-px whitespace-nowrap transition ${
        active ? 'border-green text-green-deep font-semibold' : 'border-transparent text-muted hover:text-ink'
      }`}
    >
      {label}
    </button>
  )
}

// Une course passée présentée en carte. Clic = déroule l'arrivée complète en place ;
// bouton = ouvre la page complète de la course.
function RaceCard({ h, nom, expanded, loading, onToggle, onOpen }) {
  const poids = h.field?.find((f) => f.itsHim)?.poids
  const sec = reductionKmSeconds(h.reductionKm)
  const cond = [
    h.type,
    h.distance ? h.distance + ' m' : null,
    h.terrain && h.terrain !== '—' ? h.terrain : null,
  ].filter(Boolean).join(' · ')

  return (
    <div className={`rounded-xl border overflow-hidden transition ${expanded ? 'border-green' : 'border-line'}`}>
      {/* div role=button (et non <button>) : la carte contient des PersonName qui
          sont eux-mêmes des <button> — un bouton imbriqué est du HTML invalide
          (warning React + clics erratiques selon le navigateur). */}
      <div
        role="button"
        tabIndex={0}
        onClick={onToggle}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onToggle() } }}
        className="w-full text-left px-3 py-2.5 flex items-start gap-3 hover:bg-green-soft/30 transition cursor-pointer"
      >
        <div className="min-w-0 flex-1">
          <div className="text-xs text-muted">
            {h.fromIndex && <span title="Issue de l'index PMU (au-delà des 10 dernières de l'API)">📚 </span>}
            {h.date}
          </div>
          <div className="font-semibold text-green-deep truncate">{h.hippodrome}</div>
          <div className="text-xs text-muted mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            {cond && <span>{cond}</span>}
            {sec && <SpeedCell sec={sec} />}
          </div>
          <div className="text-xs text-muted mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
            {h.jockey && h.jockey !== '—' && <PersonName nom={h.jockey} kind="jockey" />}
            {poids != null && <span>{poids} kg</span>}
            {h.corde != null && <span>Corde {h.corde}</span>}
          </div>
          {h.nomPrix && <div className="text-[11px] text-muted mt-0.5 truncate" title={h.nomPrix}>{h.nomPrix}</div>}
        </div>
        <div className="shrink-0 flex flex-col items-end gap-1">
          <PlacePill pos={h.position} total={h.nbPartants} />
          <span className="text-muted text-xs">{expanded ? '▴' : '▾'}</span>
        </div>
      </div>
      {expanded && (
        <div className="border-t border-line p-2 bg-page/30 space-y-2">
          <PastRaceField race={h} highlight={nom} />
          <button onClick={onOpen} disabled={loading} className="btn-ghost text-xs">
            {loading ? '…' : '→ Voir la page complète de la course'}
          </button>
        </div>
      )}
    </div>
  )
}

// Liste de cartes (façon PMU). `tabs` ajoute les onglets Courses/Victoires/Places ;
// `limit` borne le nombre de cartes affichées (ex. 5 dernières). Pas de wrapper :
// l'appelant décide de l'encadrer dans une Section ou non.
export default function RaceHistory({ hist, nom, loading, tabs = false, limit = null, emptyHint }) {
  const { openCourse, openArchivedRace } = useApp()
  const [filter, setFilter] = useState('all') // all | wins | places
  const [loadingId, setLoadingId] = useState(null)
  const [expandedId, setExpandedId] = useState(null)
  const rows = hist || []

  const wins = rows.filter((h) => h.position === 1).length
  const places = rows.filter((h) => h.position >= 2 && h.position <= 3).length
  let filtered = rows.filter((h) =>
    filter === 'wins' ? h.position === 1
    : filter === 'places' ? (h.position >= 2 && h.position <= 3)
    : true
  )
  if (limit != null) filtered = filtered.slice(0, limit)

  // Ouvre la PAGE COMPLÈTE de la course en résolvant ses R/C réels.
  const goRace = async (h) => {
    if (!h) return
    setLoadingId(h.id)
    try {
      const res = await getFullPastRace(h)
      if (res?.ref) {
        openCourse({
          pmuDate: res.ref.pmuDate, R: res.ref.R, C: res.ref.C,
          hippodrome: h.hippodrome, libelle: h.nomPrix, discipline: h.discipline, distance: h.distance,
        })
      } else {
        openArchivedRace(h, nom) // repli : page d'arrivée (course introuvable au programme)
      }
    } finally {
      setLoadingId(null)
    }
  }

  if (loading) return <Spinner label="Historique PMU…" />
  if (!rows.length) {
    return (
      <EmptyState
        icon="📄"
        title="Aucun historique publié"
        hint={emptyHint || "PMU ne fournit les performances détaillées que pour les chevaux engagés dans une course chargée."}
      />
    )
  }

  return (
    <>
      {tabs && (
        <div className="flex gap-1 border-b border-line mb-3 overflow-x-auto">
          <FilterTab active={filter === 'all'} onClick={() => setFilter('all')} label={`${rows.length} course${rows.length > 1 ? 's' : ''}`} />
          <FilterTab active={filter === 'wins'} onClick={() => setFilter('wins')} label={`${wins} victoire${wins > 1 ? 's' : ''}`} />
          <FilterTab active={filter === 'places'} onClick={() => setFilter('places')} label={`${places} place${places > 1 ? 's' : ''}`} />
        </div>
      )}
      <div className="space-y-2">
        {filtered.map((h) => (
          <RaceCard
            key={h.id}
            h={h}
            nom={nom}
            expanded={expandedId === h.id}
            loading={loadingId === h.id}
            onToggle={() => setExpandedId((id) => (id === h.id ? null : h.id))}
            onOpen={() => goRace(h)}
          />
        ))}
        {!filtered.length && <div className="text-sm text-muted py-2">Aucune course dans cette catégorie.</div>}
      </div>
    </>
  )
}
