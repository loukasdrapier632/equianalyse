// Carte de France des réunions du jour. SVG pur (aucune lib de carto) : le contour
// et les hippodromes sont projetés par la même fonction (geo.js) → alignement
// garanti. Un point = une réunion localisée ; clic = ouvre la réunion. Les réunions
// non localisées (étranger, hippodrome absent du jeu de données) sont listées dessous.
import { useMemo } from 'react'
import { lbl } from '../services/pmu.js'
import { raceStatus } from '../utils/dates.js'
import { FRANCE_OUTLINE, hippoCoords, makeFitter } from '../services/geo.js'
import { EmptyState } from './ui.jsx'

const W = 480, H = 460

// Statut d'ensemble d'une réunion : en cours > à venir > terminée.
function reunionStatus(reunion) {
  const cs = (reunion.courses || []).map((c) => raceStatus(c.heureDepart, !!c.ordreArrivee))
  if (cs.includes('encours')) return 'encours'
  if (cs.includes('avenir')) return 'avenir'
  return 'terminee'
}

const DOT = {
  encours: { fill: '#f4c430', stroke: '#7a5b00' },
  avenir: { fill: '#19c37d', stroke: '#0f5132' },
  terminee: { fill: '#9aa7b5', stroke: '#5b6878' },
}

export default function FranceMap({ reunions, onSelect }) {
  const fit = useMemo(() => makeFitter(FRANCE_OUTLINE, W, H), [])
  const outlinePath = useMemo(() => {
    const pts = FRANCE_OUTLINE.map(([la, lo]) => fit(la, lo))
    return 'M' + pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' L') + ' Z'
  }, [fit])

  const { located, others } = useMemo(() => {
    const located = [], others = []
    for (const r of reunions || []) {
      const name = lbl(r.hippodrome) || '—'
      const coords = hippoCoords(name)
      const item = { r, name, pays: lbl(r.pays), nbCourses: (r.courses || []).length, status: reunionStatus(r) }
      if (coords) located.push({ ...item, ...fit(coords.lat, coords.lon) })
      else others.push(item)
    }
    return { located, others }
  }, [reunions, fit])

  if (!reunions?.length) return <EmptyState icon="🗺️" title="Aucune réunion à cartographier" />

  return (
    <div className="card p-3 sm:p-4">
      <div className="flex items-center gap-3 flex-wrap mb-2">
        <h3 className="heading text-sm text-green-deep">🗺️ Réunions du jour en France</h3>
        <div className="flex items-center gap-3 text-xs text-muted ml-auto">
          <Legend color={DOT.avenir.fill} label="À venir" />
          <Legend color={DOT.encours.fill} label="En cours" />
          <Legend color={DOT.terminee.fill} label="Terminée" />
        </div>
      </div>

      <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-w-xl mx-auto block" role="img" aria-label="Carte des réunions">
        <path d={outlinePath} fill="rgba(25,195,125,0.07)" stroke="#bcd6c9" strokeWidth="1.5" />
        {located.map((p) => {
          const c = DOT[p.status]
          const radius = Math.min(13, 7 + (p.nbCourses || 0) * 0.5)
          return (
            <g key={p.r.numOfficiel} className="cursor-pointer" onClick={() => onSelect?.(p.r.numOfficiel)}>
              <title>{`R${p.r.numOfficiel} · ${p.name} — ${p.nbCourses} courses`}</title>
              {p.status === 'encours' && <circle cx={p.x} cy={p.y} r={radius + 4} fill={c.fill} opacity="0.3" className="animate-pulse" />}
              <circle cx={p.x} cy={p.y} r={radius} fill={c.fill} stroke={c.stroke} strokeWidth="1.5" />
              <text x={p.x} y={p.y} textAnchor="middle" dominantBaseline="central" fontSize="10" fontWeight="700" fill={p.status === 'avenir' ? '#fff' : '#16202e'}>
                {p.r.numOfficiel}
              </text>
            </g>
          )
        })}
      </svg>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {located.map((p) => (
          <button key={p.r.numOfficiel} onClick={() => onSelect?.(p.r.numOfficiel)}
            className="chip bg-green-soft text-green hover:bg-green hover:text-white text-xs">
            R{p.r.numOfficiel} {p.name}
          </button>
        ))}
      </div>

      {others.length > 0 && (
        <div className="mt-3 border-t border-line pt-3">
          <p className="text-xs text-muted mb-1.5">Hors carte (étranger ou hippodrome non localisé) :</p>
          <div className="flex flex-wrap gap-1.5">
            {others.map((p) => (
              <button key={p.r.numOfficiel} onClick={() => onSelect?.(p.r.numOfficiel)}
                className="chip bg-page text-muted border border-line hover:bg-green-soft hover:text-green text-xs">
                R{p.r.numOfficiel} {p.name}{p.pays ? ` · ${p.pays}` : ''}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function Legend({ color, label }) {
  return (
    <span className="inline-flex items-center gap-1">
      <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: color }} />
      {label}
    </span>
  )
}
