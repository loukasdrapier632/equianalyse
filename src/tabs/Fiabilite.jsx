// Onglet « Fiabilité » : mesure honnête de la performance prédictive du Score
// EquiAnalyse sur des courses PASSÉES à arrivée définitive. Compare le favori-Score
// au favori-cote et au favori-ELO (taux de victoire / podium) et trace la courbe de
// calibration. 100 % données réelles : aucune course non courue/non définitive n'est
// comptée, rien n'est simulé.
import { useRef, useState } from 'react'
import { runBacktest, pmuRange } from '../services/backtest.js'
import { pct } from '../utils/format.js'
import { Section, Spinner, EmptyState, Badge, ErrorBanner } from '../components/ui.jsx'
import { CalibrationChart } from '../components/charts.jsx'

const DEPTHS = [[1, '1 jour'], [3, '3 jours'], [7, '7 jours']]

const yesterdayIso = () => new Date(Date.now() - 86400e3).toISOString().slice(0, 10)

export default function Fiabilite() {
  const [endIso, setEndIso] = useState(yesterdayIso)
  const [days, setDays] = useState(3)
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState(null) // { done, total }
  const [result, setResult] = useState(null)
  const [error, setError] = useState(null)
  const stopRef = useRef(false)

  const run = async () => {
    setRunning(true); setError(null); setResult(null); setProgress({ done: 0, total: 0 })
    stopRef.current = false
    try {
      const dates = pmuRange(endIso, days)
      const r = await runBacktest(dates, {
        onProgress: (p) => setProgress(p),
        shouldStop: () => stopRef.current,
      })
      setResult(r)
    } catch (e) {
      setError('Backtest interrompu : ' + (e?.message || e))
    } finally {
      setRunning(false)
    }
  }

  const stop = () => { stopRef.current = true }

  return (
    <div className="space-y-4">
      <div className="card p-4">
        <h2 className="heading text-lg text-green-deep mb-1">🎯 Fiabilité du Score</h2>
        <p className="text-xs text-muted">
          Sur des courses déjà courues (arrivée <b>définitive</b>), le favori désigné par le Score EquiAnalyse
          gagne-t-il plus souvent que le favori du marché (cote) ou le meilleur ELO turf.bzh ? Et quand le score
          annonce « 30 % de chances », cela arrive-t-il ~30 % du temps ? 100 % données réelles — rien n'est simulé.
        </p>
      </div>

      <Section title="⚙️ Période à analyser">
        <div className="flex flex-wrap items-end gap-3">
          <label className="block">
            <span className="text-xs text-muted block mb-1">Jusqu'au</span>
            <input type="date" className="input max-w-44" value={endIso} max={yesterdayIso()} disabled={running}
              onChange={(e) => setEndIso(e.target.value)} />
          </label>
          <label className="block">
            <span className="text-xs text-muted block mb-1">Profondeur</span>
            <select className="input-sm" value={days} disabled={running} onChange={(e) => setDays(Number(e.target.value))}>
              {DEPTHS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          {!running ? (
            <button className="btn-gold" onClick={run}>Lancer l'analyse</button>
          ) : (
            <button className="btn-ghost" onClick={stop}>Annuler</button>
          )}
        </div>
        <p className="text-[11px] text-muted mt-2">
          ⏳ L'analyse interroge les sources réelles course par course (cote, ELO, musique, historique, arrivée).
          Comptez ~1 min par jour analysé au premier passage ; les exécutions suivantes sont quasi instantanées (cache).
        </p>
      </Section>

      {running && progress && (
        <Section title="Analyse en cours…">
          <Progress done={progress.done} total={progress.total} />
        </Section>
      )}

      {error && <ErrorBanner message={error} />}

      {result && <Results r={result} />}
    </div>
  )
}

function Progress({ done, total }) {
  const ppct = total ? Math.round((done / total) * 100) : 0
  return (
    <div>
      <div className="flex justify-between text-xs text-muted mb-1">
        <span>{done} / {total || '…'} courses balayées</span>
        <span>{ppct} %</span>
      </div>
      <div className="h-2 rounded bg-page overflow-hidden">
        <div className="h-full bg-green-bright transition-all" style={{ width: `${ppct}%` }} />
      </div>
      <p className="text-[11px] text-muted mt-2">Les courses non encore courues ou à résultat provisoire sont automatiquement écartées.</p>
    </div>
  )
}

function Results({ r }) {
  if (!r.courses) {
    return (
      <EmptyState
        icon="🗂️"
        title="Aucune course exploitable"
        hint={`${r.scanned} courses balayées, mais aucune avec arrivée définitive ET score calculable sur cette période. Choisis une date plus ancienne.`}
      />
    )
  }

  const strategies = [
    { key: 'score', label: '🟡 Score EquiAnalyse', s: r.score, hero: true },
    { key: 'cote', label: '💶 Favori cote (marché)', s: r.cote },
    { key: 'elo', label: '🔵 Meilleur ELO turf.bzh', s: r.elo },
  ].filter((x) => x.s.n > 0)

  const bestWin = Math.max(...strategies.map((x) => x.s.winRate ?? 0))

  return (
    <>
      <Section
        title="🏆 Qui désigne le mieux le gagnant ?"
        right={<Badge className="bg-green-soft text-green">{r.courses} courses · arrivées définitives</Badge>}
      >
        <p className="text-xs text-muted mb-3">
          Pour chaque course, on prend le favori de chaque méthode et on regarde s'il gagne (1er) ou se place (top 3).
          Référence « au hasard » : <b>{r.baselineWin != null ? pct(r.baselineWin) : '—'}</b> de victoire
          (peloton moyen {r.avgField != null ? r.avgField.toFixed(1) : '—'} partants).
        </p>
        <div className="grid sm:grid-cols-3 gap-3">
          {strategies.map((x) => (
            <StrategyCard key={x.key} label={x.label} s={x.s} best={x.s.winRate === bestWin} hero={x.hero} />
          ))}
        </div>
      </Section>

      {r.calibration.length > 0 && (
        <Section
          title="📈 Calibration du Score"
          right={r.brier != null && <Badge className="bg-page text-muted">Brier {r.brier.toFixed(3)}</Badge>}
        >
          <p className="text-xs text-muted mb-3">
            Le Score de chaque partant est ramené à une probabilité de victoire dans sa course. On regroupe les
            {' '}{r.sampleRunners} partants par tranche de probabilité prédite et on la compare au taux de gagnants
            réellement observé. Plus les points collent à la diagonale, mieux le score est calibré.
            {r.brier != null && ' (Brier : plus bas = meilleur, 0 = parfait.)'}
          </p>
          <CalibrationChart data={r.calibration} />
          <div className="overflow-x-auto mt-3">
            <table className="w-full">
              <thead><tr><th className="th">Proba prédite</th><th className="th">Prédit (moy)</th><th className="th">Observé</th><th className="th">Partants</th></tr></thead>
              <tbody>
                {r.calibration.map((b) => (
                  <tr key={b.lo} className="hover:bg-green-soft/40">
                    <td className="td font-mono text-sm">{Math.round(b.lo * 100)}–{Math.round(b.hi * 100)} %</td>
                    <td className="td text-sm text-muted">{pct(b.predicted)}</td>
                    <td className="td text-sm font-semibold">{pct(b.observed)}</td>
                    <td className="td text-sm text-muted">{b.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      )}

      <p className="text-[11px] text-muted px-1">
        ⚠️ Mesure rétrospective sur données réelles, pas une garantie de performance future. Échantillon : {r.courses} courses
        {r.stopped && ' (analyse interrompue avant la fin)'}.
      </p>
    </>
  )
}

function StrategyCard({ label, s, best, hero }) {
  return (
    <div className={`rounded-lg p-3 border ${best ? 'border-gold bg-gold-soft/40' : hero ? 'border-green/40 bg-green-soft/30' : 'border-line bg-page'}`}>
      <div className="flex items-center justify-between mb-2">
        <h4 className="text-xs font-semibold text-ink">{label}</h4>
        {best && <span className="chip bg-gold text-ink text-[10px]">Meilleur</span>}
      </div>
      <div className="grid grid-cols-2 gap-2 text-center">
        <div>
          <div className="font-bold text-xl gold-text">{s.winRate != null ? pct(s.winRate) : '—'}</div>
          <div className="text-[10px] text-muted uppercase">Gagnant</div>
          <div className="text-[10px] text-muted">{s.wins}/{s.n}</div>
        </div>
        <div>
          <div className="font-bold text-xl text-green-deep">{s.top3Rate != null ? pct(s.top3Rate) : '—'}</div>
          <div className="text-[10px] text-muted uppercase">Podium</div>
          <div className="text-[10px] text-muted">{s.top3}/{s.n}</div>
        </div>
      </div>
    </div>
  )
}
