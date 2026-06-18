// Lecteur replay flottant, façon « picture-in-picture » PMU : reste dans l'app,
// pas de fenêtre externe.
//
// Replay d'une course : on résout le MP4 DIRECT via Equidia (chaîne publique,
// sans login — voir /api/replay) et on le joue dans un <video autoplay> → la
// vidéo démarre toute seule au clic. Si la résolution échoue (course trop
// ancienne, indispo…), on retombe sur la page replay PMU embarquée en iframe.
//
// Les autres cas (PDF tracking, Le Grand Direct) gardent l'iframe : ils passent
// une `url` directe via openReplay({ url, ... }).
import { useState, useEffect } from 'react'
import { useApp } from './AppContext.jsx'
import { pmuReplayUrl, equidiaCourseUrl, fetchReplay } from '../services/equidia.js'

export default function ReplayPanel() {
  const { replay, closeReplay } = useApp()
  const [big, setBig] = useState(false)
  // État de résolution du MP4 direct : null tant qu'on charge, puis l'objet
  // { src, poster, ... } ou false si on bascule sur l'iframe de repli.
  const [video, setVideo] = useState(null)
  const [loading, setLoading] = useState(false)
  const [showComment, setShowComment] = useState(false) // panneau commentaire de course

  const { pmuDate, R, C, label, url, kind, comment, runners } = replay || {}
  const isPdf = kind === 'pdf'
  // Cas « course » : pas d'url directe fournie → on tente la vidéo Equidia.
  const isCourse = !url && pmuDate && R != null && C != null
  // Commentaire d'après-course disponible (course-level et/ou par cheval).
  const hasComment = isCourse && !!(comment || (runners && runners.length))

  useEffect(() => {
    if (!isCourse) { setVideo(false); return }
    let alive = true
    setVideo(null)
    setLoading(true)
    fetchReplay(pmuDate, R, C)
      .then((v) => { if (alive) setVideo(v || false) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [isCourse, pmuDate, R, C])

  if (!replay) return null

  // Source de l'iframe de repli (PDF, Grand Direct, ou page PMU si pas de MP4).
  const iframeSrc = url || pmuReplayUrl(pmuDate, R, C)
  const title = isPdf ? '📊 Tracking' : '▶ Replay'
  // On affiche le lecteur vidéo dès qu'on a une source MP4 résolue.
  const showVideo = isCourse && video && video.src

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
          {hasComment && (
            <button
              onClick={() => setShowComment((v) => !v)}
              className={`chip border text-[11px] ${showComment ? 'bg-white/20 border-white/50 text-white' : 'border-white/30 text-white hover:bg-white/10'}`}
              title="Commentaire de course (relire l'action)"
            >📻</button>
          )}
          <a
            href={showVideo ? video.src : iframeSrc} target="_blank" rel="noreferrer"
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

      {showVideo ? (
        // Vidéo directe : démarre automatiquement (muted pour satisfaire les
        // politiques d'autoplay des navigateurs ; l'utilisateur remet le son).
        <video
          key={video.src}
          src={video.src}
          poster={video.poster || undefined}
          className="flex-1 w-full bg-black"
          controls
          autoPlay
          muted
          playsInline
        />
      ) : isCourse && (loading || video === null) ? (
        <div className="flex-1 w-full bg-black grid place-items-center text-white/70 text-sm">
          <span className="animate-pulse">Chargement de la vidéo…</span>
        </div>
      ) : (
        // Repli : PDF (iframe non sandboxée pour le viewer PDF), Grand Direct, ou
        // page replay PMU si aucun MP4 n'a pu être résolu.
        <iframe
          src={iframeSrc}
          title={isPdf ? `Tracking ${label || ''}` : `Replay ${label || ''}`}
          className={`flex-1 w-full ${isPdf ? 'bg-white' : 'bg-black'}`}
          sandbox={isPdf ? undefined : 'allow-scripts allow-same-origin allow-forms allow-popups allow-presentation'}
          allow="autoplay; fullscreen; picture-in-picture"
          referrerPolicy="no-referrer"
        />
      )}

      {hasComment && showComment && (
        <div className="border-t border-line bg-surface px-3 py-2 overflow-y-auto text-sm" style={{ maxHeight: big ? '40vh' : '34%' }}>
          <div className="text-[11px] font-semibold text-green-deep uppercase mb-1">📻 Commentaire de course</div>
          {comment && <p className="text-ink leading-relaxed mb-2">{comment}</p>}
          {runners?.length > 0 && (
            <ul className="space-y-1">
              {runners.map((r) => (
                <li key={r.num} className="text-xs leading-relaxed">
                  <span className="font-semibold text-green-deep">{r.pos}. {r.nom}</span>
                  <span className="text-muted"> — {r.comment}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="px-3 py-1 text-[10px] text-muted bg-page/70 border-t border-line">
        {isPdf ? (
          <a href={iframeSrc} target="_blank" rel="noreferrer" className="underline">Ouvrir le PDF ↗</a>
        ) : showVideo ? (
          <>Replay Equidia · <a href={video.src} target="_blank" rel="noreferrer" className="underline">ouvrir la vidéo ↗</a></>
        ) : url ? (
          <a href={url} target="_blank" rel="noreferrer" className="underline">Ouvrir ↗</a>
        ) : (
          <>
            Vidéo absente (connexion requise) ?{' '}
            <a href={iframeSrc} target="_blank" rel="noreferrer" className="underline">PMU ↗</a>{' · '}
            <a href={equidiaCourseUrl(pmuDate, R, C)} target="_blank" rel="noreferrer" className="underline">Equidia ↗</a>
          </>
        )}
      </div>
    </div>
  )
}
