// Affiche le résumé de course généré par IA EN LOCAL (server/summarize.mjs) puis
// stocké dans Supabase. L'app ne fait que lire. Masqué proprement s'il n'existe
// pas encore (available:false) — aucun appel LLM, aucun coût côté app.
import { useEffect, useState } from 'react'
import { courseSummary, summaryConfigured } from '../services/summary.js'

export default function CourseSummary({ pmuDate, R, C }) {
  const [data, setData] = useState(null)

  useEffect(() => {
    if (!summaryConfigured()) return
    let dead = false
    setData(null)
    courseSummary(pmuDate, R, C).then((d) => !dead && setData(d))
    return () => { dead = true }
  }, [pmuDate, R, C])

  if (!data?.available) return null // pas généré / non configuré → rien

  const when = data.createdAt
    ? new Date(data.createdAt).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
    : null

  return (
    <div className="px-4 pt-2">
      <div className="rounded-lg bg-green-soft/40 border border-green/20 p-3">
        <div className="flex items-center gap-2 mb-1">
          <span className="text-xs font-semibold text-green-deep uppercase">🤖 Résumé IA</span>
          <span className="chip bg-green-soft text-green text-[10px]">généré en local</span>
        </div>
        <p className="text-sm text-green-deep leading-relaxed whitespace-pre-line">{data.summary}</p>
        {when && (
          <div className="text-[11px] text-muted mt-2">
            Généré le {when}{data.model ? ` · ${data.model}` : ''} — analyse algorithmique, pas une certitude.
          </div>
        )}
      </div>
    </div>
  )
}
