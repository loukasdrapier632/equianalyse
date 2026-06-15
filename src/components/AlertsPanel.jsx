// Panneau latéral "Alertes" : chutes de cote détectées en direct (steam / gros
// décrochage) sur les courses que l'app relève (Baisses + fiches course). Clic =
// ouvre la course. In-app uniquement (pas de notification système).
import { useEffect, useState } from 'react'
import { getAlerts, onAlertsChange, markAllRead, dismissAlert, clearAlerts } from '../services/alerts.js'
import { hhmm } from '../utils/dates.js'
import { cote as fmtCote } from '../utils/format.js'
import { useApp } from './AppContext.jsx'
import { EmptyState } from './ui.jsx'

export default function AlertsPanel() {
  const { alertsOpen, setAlertsOpen, openCourse } = useApp()
  const [, force] = useState(0)
  useEffect(() => onAlertsChange(() => force((x) => x + 1)), [])
  // À l'ouverture, on marque tout comme lu (le badge retombe à 0).
  useEffect(() => { if (alertsOpen) markAllRead() }, [alertsOpen])

  if (!alertsOpen) return null
  const alerts = getAlerts()

  const goCourse = (a) => {
    setAlertsOpen(false)
    openCourse({ pmuDate: a.pmuDate, R: a.R, C: a.C, hippodrome: a.hippodrome, libelle: a.libelle })
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end" onClick={() => setAlertsOpen(false)}>
      <div className="absolute inset-0 bg-ink/30" />
      <aside className="relative w-full max-w-sm bg-surface h-full shadow-2xl flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="banner-green px-4 py-3 flex items-center justify-between">
          <h2 className="heading text-lg">
            🔔 Alertes cote {alerts.length > 0 && <span className="text-white/70 text-sm">({alerts.length})</span>}
          </h2>
          <div className="flex items-center gap-2">
            {alerts.length > 0 && (
              <button onClick={clearAlerts} className="text-white/80 hover:text-white text-xs underline">Tout effacer</button>
            )}
            <button onClick={() => setAlertsOpen(false)} className="text-white/80 hover:text-white text-xl">✕</button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {!alerts.length && (
            <EmptyState
              icon="🔔"
              title="Aucune alerte"
              hint="Les chutes de cote (steam / gros décrochage) apparaissent ici dès que tu ouvres une course ou l'onglet Baisses. Suivre un cheval (★) abaisse son seuil d'alerte."
            />
          )}
          {alerts.map((a) => (
            <div key={a.id} className={`card border-l-4 p-3 ${a.steam ? 'border-l-gold bg-gold-soft/30' : 'border-l-green'}`}>
              <div className="flex items-center justify-between gap-2">
                <button onClick={() => goCourse(a)} className="font-bold hover:text-green hover:underline text-left truncate">
                  {a.followed ? '★ ' : ''}{a.nom}
                </button>
                <button onClick={() => dismissAlert(a.id)} className="text-xs text-muted hover:text-rose-600 shrink-0" title="Ignorer">✕</button>
              </div>
              <div className="flex items-center gap-2 mt-1">
                {a.steam ? (
                  <span className="chip font-bold bg-gold text-ink">🔥 Steam −{Math.round(a.dropPct * 100)}%</span>
                ) : (
                  <span className="chip font-semibold bg-green-soft text-green">▼ −{Math.round(a.dropPct * 100)}%</span>
                )}
                <span className="text-sm text-muted">
                  <span className="line-through">{fmtCote(a.from)}</span> → <span className="font-bold gold-text">{fmtCote(a.cote)}</span>
                </span>
              </div>
              <button onClick={() => goCourse(a)} className="text-xs text-green-deep hover:underline text-left mt-1">
                R{a.R}C{a.C}{a.hippodrome ? ` ${a.hippodrome}` : ''} · {hhmm(a.ts)} →
              </button>
            </div>
          ))}
        </div>

        <div className="px-4 py-2 border-t border-line text-[11px] text-muted">
          🔥 <b>Steam</b> = baisse forte et rapide (argent informé). Les alertes ne couvrent que les courses relevées
          par l'app (suivi en direct depuis l'ouverture), sans scan en arrière-plan.
        </div>
      </aside>
    </div>
  )
}
