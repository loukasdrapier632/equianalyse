// Onglet « Homme/Chevaux » : palmarès France Galop de l'année (propriétaires,
// éleveurs, cravache d'or, étalons, chevaux). Données réelles scrapées côté
// serveur derrière le login FG ; si la session est absente/expirée la section
// est masquée avec un message clair (jamais de données inventées).
import { useEffect, useMemo, useState } from 'react'
import { fgClassement } from '../services/external.js'
import { Spinner, EmptyState, ErrorBanner } from '../components/ui.jsx'

const CATEGORIES = [
  ['proprietaires', '👤 Propriétaires'],
  ['eleveurs', '🌱 Éleveurs'],
  ['cravache-d-or-jockeys', '🏆 Cravache d\'or'],
  ['etalons', '🐎 Étalons'],
  ['chevaux', '🥇 Chevaux'],
]

const CURRENT_YEAR = new Date().getFullYear()
const YEARS = Array.from({ length: 6 }, (_, i) => String(CURRENT_YEAR - i))

// Colonnes dont l'entête évoque un montant/compte -> alignées à droite.
const isNumericCol = (label) => /allocation|prime|gain|gains|victoires|places|partants|chevaux|courses|rang|montant|nb|€/i.test(label)

export default function HommeChevaux() {
  const [type, setType] = useState(CATEGORIES[0][0])
  const [annee, setAnnee] = useState(String(CURRENT_YEAR))
  const [data, setData] = useState(null)

  useEffect(() => {
    let dead = false
    setData(null)
    fgClassement(type, annee).then((d) => { if (!dead) setData(d) })
    return () => { dead = true }
  }, [type, annee])

  const label = useMemo(() => CATEGORIES.find((c) => c[0] === type)?.[1].replace(/^\S+\s/, '') || '', [type])

  return (
    <div className="space-y-4">
      <div className="card p-4">
        <h2 className="heading text-lg text-green-deep mb-1">🏇 Homme / Chevaux</h2>
        <p className="text-sm text-muted mb-3">Palmarès officiels France Galop, par année.</p>
        <div className="flex flex-wrap gap-1 mb-3">
          {CATEGORIES.map(([id, lbl]) => (
            <button
              key={id}
              onClick={() => setType(id)}
              className={`heading text-sm px-3 py-1.5 rounded-lg whitespace-nowrap transition ${
                type === id ? 'bg-green text-white font-semibold' : 'bg-page text-ink hover:bg-green-soft'
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>
        <label className="text-sm text-muted">
          Année&nbsp;
          <select className="input inline-block w-auto" value={annee} onChange={(e) => setAnnee(e.target.value)}>
            {YEARS.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </label>
      </div>

      <ClassementTable data={data} label={label} annee={annee} />
    </div>
  )
}

function ClassementTable({ data, label, annee }) {
  if (!data) return <div className="card p-4"><Spinner label="Classement France Galop…" /></div>
  if (!data.available) {
    return (
      <div className="card p-4">
        <ErrorBanner message="Classement France Galop indisponible — session non configurée ou expirée. Les palmarès sont réservés aux membres connectés." />
        {data.reason && <p className="text-xs text-muted mt-2">Détail : {data.reason}</p>}
      </div>
    )
  }
  const { columns, rows } = data
  if (!columns?.length || !rows?.length) {
    return <div className="card p-4"><EmptyState icon="📭" title="Aucune donnée pour cette sélection" /></div>
  }
  return (
    <div className="card p-0 overflow-hidden">
      <div className="px-4 py-3 border-b border-line flex items-center justify-between">
        <h3 className="heading text-sm text-green-deep">Palmarès {label} · {annee}</h3>
        <span className="text-xs text-muted">{rows.length} classés · source France Galop</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-page text-muted text-xs uppercase tracking-wide">
              {columns.map((c, i) => (
                <th key={i} className={`px-3 py-2 font-semibold whitespace-nowrap ${i === 0 ? 'text-center' : isNumericCol(c) ? 'text-right' : 'text-left'}`}>
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, ri) => (
              <tr key={ri} className="border-t border-line hover:bg-green-soft/40">
                {row.cells.map((cell, ci) => {
                  const numeric = ci !== 0 && isNumericCol(columns[ci])
                  const isName = ci === 1
                  return (
                    <td key={ci} className={`px-3 py-2 whitespace-nowrap ${ci === 0 ? 'text-center text-muted' : numeric ? 'text-right tabular-nums' : 'text-left'} ${isName ? 'font-semibold text-ink' : ''}`}>
                      {isName && row.href
                        ? <a href={`https://www.france-galop.com${row.href}`} target="_blank" rel="noreferrer" className="hover:text-green hover:underline">{cell}</a>
                        : cell}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
