// Petits composants UI réutilisables (thème Equidia clair).
import { useEffect, useState } from 'react'
import { isFollowed, toggleFollow, onWatchlistChange } from '../services/watchlist.js'
import { useApp } from './AppContext.jsx'

export function Card({ className = '', children, ...props }) {
  return <div className={`card ${className}`} {...props}>{children}</div>
}

export function Section({ title, right, children, className = '' }) {
  return (
    <section className={`card p-4 ${className}`}>
      <div className="flex items-center justify-between mb-3">
        <h3 className="heading text-sm text-green-deep">{title}</h3>
        {right}
      </div>
      {children}
    </section>
  )
}

export function Spinner({ label = 'Chargement…' }) {
  return (
    <div className="flex items-center gap-3 text-muted text-sm py-8 justify-center">
      <span className="inline-block h-5 w-5 rounded-full border-2 border-green border-t-transparent animate-spin" />
      {label}
    </div>
  )
}

export function EmptyState({ icon = 'ℹ️', title, hint }) {
  return (
    <div className="text-center py-10 text-muted">
      <div className="text-3xl mb-2">{icon}</div>
      <div className="font-semibold text-ink">{title}</div>
      {hint && <div className="text-sm mt-1">{hint}</div>}
    </div>
  )
}

export function ErrorBanner({ message }) {
  return (
    <div className="rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-sm px-4 py-3">
      ⚠️ {message}
    </div>
  )
}

export function Badge({ children, className = '' }) {
  return <span className={`chip ${className}`}>{children}</span>
}

// Pastille de position : 1er = or, podium = vert, sinon gris.
export function PosBadge({ pos }) {
  if (pos == null) return <span className="text-muted">—</span>
  const cls = pos === 1 ? 'bg-gold text-ink' : pos <= 3 ? 'bg-green text-white' : 'bg-page text-muted border border-line'
  return <span className={`inline-flex h-6 min-w-6 px-1 items-center justify-center rounded-full text-xs font-bold ${cls}`}>{pos === 1 ? '1er' : `${pos}e`}</span>
}

// Casaque (silk) d'un partant — image PMU, masquée proprement si indisponible.
export function Casaque({ url, alt = '', size = 'h-6 w-6' }) {
  if (!url) return null
  return (
    <img
      src={url}
      alt={alt}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={(e) => { e.currentTarget.style.display = 'none' }}
      className={`${size} max-w-none object-contain rounded-sm bg-white shrink-0`}
    />
  )
}

// Étoile de suivi, réactive au store watchlist.
export function FollowStar({ nom, size = 'text-lg' }) {
  const [, force] = useState(0)
  useEffect(() => onWatchlistChange(() => force((x) => x + 1)), [])
  const followed = isFollowed(nom)
  return (
    <button
      title={followed ? 'Ne plus suivre' : 'Suivre ce cheval'}
      onClick={(e) => { e.stopPropagation(); toggleFollow(nom) }}
      className={`${size} leading-none transition hover:scale-110 ${followed ? 'text-gold' : 'text-line hover:text-gold'}`}
    >
      ★
    </button>
  )
}

// Nom de cheval cliquable + étoile dorée si suivi.
export function HorseName({ nom, onClick, className = '' }) {
  const [, force] = useState(0)
  useEffect(() => onWatchlistChange(() => force((x) => x + 1)), [])
  return (
    <span className={`inline-flex items-center gap-1 ${className}`}>
      <button onClick={onClick} className="font-semibold hover:text-green hover:underline text-left">
        {nom}
      </button>
      {isFollowed(nom) && <span className="text-gold" title="Cheval suivi">★</span>}
    </span>
  )
}

// Nom de jockey/entraîneur cliquable -> fiche (PersonSheet). Réutilisable partout :
// récupère openPerson du contexte lui-même (pas besoin de le passer en prop).
export function PersonName({ nom, kind, className = '', title }) {
  const { openPerson } = useApp()
  if (!nom || nom === '—') return <span className={className}>—</span>
  return (
    <button
      onClick={(e) => { e.stopPropagation(); openPerson(kind, nom) }}
      className={`hover:text-green hover:underline text-left ${className}`}
      title={title || `Fiche ${kind === 'jockey' ? 'jockey' : 'entraîneur'}`}
    >
      {nom}
    </button>
  )
}

export function Stars({ value = 0, onChange, size = 'text-2xl' }) {
  return (
    <div className="inline-flex gap-0.5">
      {[1, 2, 3, 4, 5].map((i) => (
        <button
          key={i}
          disabled={!onChange}
          onClick={() => onChange?.(i)}
          className={`${size} ${i <= value ? 'text-gold' : 'text-line'} ${onChange ? 'hover:text-gold-deep' : ''}`}
        >
          ★
        </button>
      ))}
    </div>
  )
}

export function StatusChip({ status }) {
  const map = {
    avenir: ['À venir', 'bg-green-soft text-green'],
    encours: ['En cours', 'bg-gold-soft text-gold-deep animate-pulse'],
    terminee: ['Terminée', 'bg-page text-muted'],
  }
  const [label, cls] = map[status] || map.avenir
  return <span className={`chip ${cls}`}>{label}</span>
}
