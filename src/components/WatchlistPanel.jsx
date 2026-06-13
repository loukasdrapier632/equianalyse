// Panneau latéral "Mes chevaux suivis".
import { useEffect, useState } from 'react'
import { followedHorses, onWatchlistChange, toggleFollow } from '../services/watchlist.js'
import { getHorse } from '../services/horsesDB.js'
import { useApp } from './AppContext.jsx'
import { EmptyState } from './ui.jsx'

export default function WatchlistPanel() {
  const { watchlistOpen, setWatchlistOpen, openHorse } = useApp()
  const [sort, setSort] = useState('nom')
  const [, force] = useState(0)
  useEffect(() => onWatchlistChange(() => force((x) => x + 1)), [])

  if (!watchlistOpen) return null

  const horses = followedHorses().map((w) => ({ ...w, mem: getHorse(w.nom) }))
  horses.sort((a, b) => {
    if (sort === 'nom') return a.nom.localeCompare(b.nom)
    if (sort === 'ajout') return (b.addedAt || '').localeCompare(a.addedAt || '')
    const pa = a.mem?.prochaineCourse?.date || '99999999'
    const pb = b.mem?.prochaineCourse?.date || '99999999'
    return pa.localeCompare(pb)
  })

  return (
    <div className="fixed inset-0 z-50 flex justify-end" onClick={() => setWatchlistOpen(false)}>
      <div className="absolute inset-0 bg-ink/30" />
      <aside className="relative w-full max-w-sm bg-surface h-full shadow-2xl flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="banner-green px-4 py-3 flex items-center justify-between">
          <h2 className="heading text-lg">🔖 Mes chevaux suivis</h2>
          <button onClick={() => setWatchlistOpen(false)} className="text-white/80 hover:text-white text-xl">✕</button>
        </div>
        <div className="px-4 py-2 flex gap-1.5 border-b border-line text-xs">
          {[['nom', 'Nom'], ['ajout', "Date d'ajout"], ['course', 'Prochaine course']].map(([k, l]) => (
            <button key={k} onClick={() => setSort(k)} className={`chip border ${sort === k ? 'bg-green text-white border-green' : 'border-line text-muted'}`}>{l}</button>
          ))}
        </div>
        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {!horses.length && <EmptyState icon="⭐" title="Aucun cheval suivi" hint="Cliquez sur l'étoile à côté d'un nom de cheval." />}
          {horses.map((h) => (
            <div key={h.nom} className="card border-l-4 border-l-gold p-3">
              <div className="flex items-center justify-between">
                <button onClick={() => { setWatchlistOpen(false); openHorse(h.nom) }} className="font-bold hover:text-green hover:underline">
                  ★ {h.nom}
                </button>
                <button onClick={() => toggleFollow(h.nom)} className="text-xs text-rose-600 hover:underline">Retirer</button>
              </div>
              <div className="text-xs text-muted mt-1 space-y-0.5">
                {h.mem?.entraineur && <div>Entraîneur : {h.mem.entraineur}</div>}
                {h.mem?.dernierePosition != null && <div>Dernier résultat : {h.mem.dernierePosition === 1 ? '1er' : h.mem.dernierePosition + 'e'}</div>}
                {h.mem?.prochaineCourse && (
                  <div className="text-green font-semibold">
                    Prochaine : R{h.mem.prochaineCourse.R}C{h.mem.prochaineCourse.C} {h.mem.prochaineCourse.hippodrome}
                  </div>
                )}
                {h.notes?.[0] && <div className="italic truncate">« {h.notes[0].text} »</div>}
              </div>
            </div>
          ))}
        </div>
      </aside>
    </div>
  )
}
