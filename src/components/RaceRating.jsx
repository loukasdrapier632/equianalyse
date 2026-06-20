// Notation d'une course : étoiles, qualité, indicateurs, commentaire.
import { useState } from 'react'
import { getRating, setRating, deleteRating } from '../services/ratings.js'
import { Section, Stars } from './ui.jsx'

const QUALITES = ['Spectaculaire', 'Ordinaire', 'Décevante']

export default function RaceRating({ pmuDate, R, C, hippodrome, libelle, partants }) {
  const [r, setR] = useState(() => getRating(pmuDate, R, C) || {})
  const save = (patch) => {
    // On mémorise les partants avec la note : c'est ce qui permet de retrouver,
    // depuis la fiche d'un cheval, les notes des courses où il a couru.
    const next = { ...r, ...patch, hippodrome, libelle, partants: partants?.length ? partants : r.partants }
    setR(next)
    setRating(pmuDate, R, C, next)
  }
  return (
    <Section
      title="Ma note de course"
      right={r.stars ? (
        <button onClick={() => { deleteRating(pmuDate, R, C); setR({}) }} className="text-xs text-rose-600 hover:underline">
          Supprimer
        </button>
      ) : null}
    >
      <div className="flex flex-wrap items-center gap-4">
        <Stars value={r.stars || 0} onChange={(v) => save({ stars: v })} />
        <div className="flex gap-1.5">
          {QUALITES.map((q) => (
            <button
              key={q}
              onClick={() => save({ qualite: q })}
              className={`chip border ${r.qualite === q ? 'bg-green text-white border-green' : 'border-line text-muted hover:border-green'}`}
            >
              {q}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-1.5 text-sm text-muted cursor-pointer">
          <input type="checkbox" checked={!!r.terrainAdapte} onChange={(e) => save({ terrainAdapte: e.target.checked })} />
          Terrain adapté
        </label>
        <label className="flex items-center gap-1.5 text-sm text-muted cursor-pointer">
          <input type="checkbox" checked={!!r.favorisRespectes} onChange={(e) => save({ favorisRespectes: e.target.checked })} />
          Favoris respectés
        </label>
      </div>
      <textarea
        className="input mt-3"
        rows={2}
        placeholder="Commentaire libre sur la course…"
        value={r.comment || ''}
        onChange={(e) => save({ comment: e.target.value })}
      />
    </Section>
  )
}
