// Onglet « Tendances » : qui marche en ce moment ? Dashboard hot/cold des jockeys,
// entraîneurs et chevaux — réussite sur les 7/30 derniers jours comparée à leur
// réussite de référence (tout l'historique indexé). Delta > 0 = en forme (chaud),
// delta < 0 = en méforme (froid). 100 % données réelles PMU (RPC form_trends).
import { useEffect, useState } from 'react'
import { pct } from '../utils/format.js'
import { Section, Spinner, EmptyState, Badge } from '../components/ui.jsx'
import { useApp } from '../components/AppContext.jsx'
import { formTrends, historyConfigured } from '../services/history.js'

const FAMS = [['', 'Toutes'], ['plat', 'Plat'], ['trot', 'Trot'], ['obstacle', 'Obstacle']]

export default function Tendances() {
  const { openPerson, openHorse } = useApp()
  const [days, setDays] = useState(30)
  const [fam, setFam] = useState('')
  const [data, setData] = useState(null)

  useEffect(() => {
    if (!historyConfigured()) return
    let dead = false
    setData(null)
    formTrends(days, fam || null).then((d) => !dead && setData(d))
    return () => { dead = true }
  }, [days, fam])

  const controls = (
    <div className="flex flex-wrap gap-2 items-center">
      <div className="flex rounded-lg overflow-hidden border border-line">
        {[7, 30].map((d) => (
          <button
            key={d}
            onClick={() => setDays(d)}
            className={`px-3 py-1 text-sm heading transition ${days === d ? 'bg-gold text-ink font-semibold' : 'bg-surface text-muted hover:bg-page'}`}
          >
            {d} j
          </button>
        ))}
      </div>
      <select className="input !w-auto" value={fam} onChange={(e) => setFam(e.target.value)}>
        {FAMS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </div>
  )

  const t = data?.available ? data.trends : null
  const setupNeeded = data && !data.available && data.needsSetup

  return (
    <div className="space-y-4">
      <div className="card p-4">
        <h2 className="heading text-lg text-green-deep mb-1">🔥 Tendances — qui marche en ce moment</h2>
        <p className="text-xs text-muted">
          Réussite sur les {days} derniers jours comparée à la réussite habituelle (tout l'index PMU).
          <span className="text-green font-semibold"> Δ vert</span> = en forme,
          <span className="text-rose-600 font-semibold"> Δ rouge</span> = en méforme. 100 % données réelles.
        </p>
      </div>

      {!historyConfigured() ? (
        <Section title="🔥 Tendances">
          <EmptyState icon="🛠️" title="Index PMU non configuré" hint="Renseigne VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY puis alimente l'index." />
        </Section>
      ) : setupNeeded ? (
        <Section title="🔥 Tendances" right={controls}>
          <EmptyState icon="🛠️" title="Fonction à installer" hint="Exécute supabase_form_trends.sql dans Supabase (SQL Editor) pour activer les tendances." />
        </Section>
      ) : (
        <Section title="🔥 Forme du moment" right={controls}>
          {!data ? (
            <Spinner label="Calcul des tendances…" />
          ) : !t || (!t.topJockeys?.length && !t.topEntraineurs?.length && !t.topChevaux?.length) ? (
            <EmptyState icon="📡" title="Pas assez de données récentes" hint={`Aucune course indexée sur les ${days} derniers jours pour ce filtre. Vérifie que l'index est rafraîchi quotidiennement (run-index.cmd).`} />
          ) : (
            <div className="space-y-6">
              <TrendTable title="🏇 Jockeys" rows={t.topJockeys} onName={(n) => openPerson('jockey', n)} />
              <TrendTable title="🎓 Entraîneurs" rows={t.topEntraineurs} onName={(n) => openPerson('entraineur', n)} />
              <TrendTable title="🐎 Chevaux" rows={t.topChevaux} onName={(n) => openHorse(n)} />
            </div>
          )}
        </Section>
      )}
    </div>
  )
}

function TrendTable({ title, rows, onName }) {
  const list = rows || []
  return (
    <div>
      <h4 className="text-xs font-semibold text-muted uppercase mb-2">{title}</h4>
      {!list.length ? (
        <p className="text-sm text-muted">Pas assez de données récentes.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="th">Nom</th>
                <th className="th">Crs</th>
                <th className="th">V.</th>
                <th className="th hidden sm:table-cell">Pod.</th>
                <th className="th">%</th>
                <th className="th">Forme</th>
              </tr>
            </thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.nom} className="hover:bg-green-soft/40">
                  <td className="td">
                    <button className="font-semibold text-left hover:text-green hover:underline" onClick={() => onName(r.nom)}>{r.nom}</button>
                  </td>
                  <td className="td text-sm text-muted">{r.runs}</td>
                  <td className="td font-bold gold-text">{r.wins}</td>
                  <td className="td hidden sm:table-cell text-sm text-muted">{r.podiums}</td>
                  <td className="td text-sm">{pct(r.taux)}</td>
                  <td className="td"><DeltaBadge delta={r.delta} base={r.tauxBase} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

// Écart entre la réussite récente et la réussite de référence, en points de %.
function DeltaBadge({ delta, base }) {
  if (delta == null) return <span className="text-muted">—</span>
  const pts = Math.round(delta * 100)
  const hot = pts > 0
  const cls = pts >= 3 ? 'bg-green-soft text-green' : pts <= -3 ? 'bg-rose-50 text-rose-700' : 'bg-page text-muted'
  const sign = pts > 0 ? '+' : ''
  return (
    <span className={`chip ${cls}`} title={`Habituel : ${pct(base ?? 0)}`}>
      {hot ? '▲' : pts < 0 ? '▼' : '='} {sign}{pts} pts
    </span>
  )
}
