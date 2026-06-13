// Lecteur replay flottant, façon « picture-in-picture » PMU : reste dans l'app,
// pas de fenêtre externe. On embarque la page replay PMU en iframe SANDBOXÉE
// (allow-scripts + allow-same-origin SANS allow-top-navigation → neutralise le
// frame-busting du SPA PMU). La vidéo elle-même peut exiger une connexion PMU :
// d'où les liens de repli « ouvrir ↗ » toujours visibles.
import { useState } from 'react'
import { useApp } from './AppContext.jsx'
import { pmuReplayUrl, equidiaCourseUrl } from '../services/equidia.js'

export default function ReplayPanel() {
  const { replay, closeReplay } = useApp()
  const [big, setBig] = useState(false)
  if (!replay) return null
  const { pmuDate, R, C, label, url, kind } = replay
  const isPdf = kind === 'pdf'
  // Soit une URL directe (PDF tracking, Le Grand Direct), soit le replay PMU.
  const src = url || pmuReplayUrl(pmuDate, R, C)
  const title = isPdf ? '📊 Tracking' : '▶ Replay'

  return (
    <div
      className={`fixed z-50 bg-surface border border-line rounded-xl shadow-2xl overflow-hidden flex flex-col ${
        big ? 'inset-3 sm:inset-10' : 'bottom-3 right-3 left-3 sm:left-auto sm:w-[480px] h-[58vh] sm:h-[340px]'
      }`}
    >
      <div className="flex items-center gap-2 px-3 py-1.5 banner-green text-white">
        <span className="heading text-sm">{title}</span>
        <span className="truncate text-white/85 text-xs">{label || `R${R}C${C}`}</span>
        <div className="ml-auto flex items-center gap-1">
          <a
            href={src} target="_blank" rel="noreferrer"
            className="chip border border-white/30 text-white hover:bg-white/10 text-[11px]"
            title="Ouvrir dans un onglet"
          >↗</a>
          <button
            onClick={() => setBig((b) => !b)}
            className="chip border border-white/30 text-white hover:bg-white/10 text-[11px]"
            title={big ? 'Réduire' : 'Agrandir'}
          >{big ? '▢' : '⤢'}</button>
          <button
            onClick={closeReplay}
            className="chip border border-white/30 text-white hover:bg-white/10 text-[11px]"
            title="Fermer"
          >✕</button>
        </div>
      </div>
      {/* PDF (tracking) : iframe NON sandboxée pour laisser le viewer PDF du
          navigateur fonctionner (source = notre proxy same-origin, donc sûr). */}
      <iframe
        src={src}
        title={isPdf ? `Tracking ${label || ''}` : `Replay ${label || ''}`}
        className={`flex-1 w-full ${isPdf ? 'bg-white' : 'bg-black'}`}
        sandbox={isPdf ? undefined : 'allow-scripts allow-same-origin allow-forms allow-popups allow-presentation'}
        allow="autoplay; fullscreen; picture-in-picture"
        referrerPolicy="no-referrer"
      />
      <div className="px-3 py-1 text-[10px] text-muted bg-page/70 border-t border-line">
        {isPdf ? (
          <a href={src} target="_blank" rel="noreferrer" className="underline">Ouvrir le PDF ↗</a>
        ) : (
          <>
            Vidéo absente (connexion requise) ?{' '}
            {url ? (
              <a href={url} target="_blank" rel="noreferrer" className="underline">Ouvrir ↗</a>
            ) : (
              <>
                <a href={src} target="_blank" rel="noreferrer" className="underline">PMU ↗</a>{' · '}
                <a href={equidiaCourseUrl(pmuDate, R, C)} target="_blank" rel="noreferrer" className="underline">Equidia ↗</a>
              </>
            )}
          </>
        )}
      </div>
    </div>
  )
}
