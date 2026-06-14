// Panneau latéral "Mes chevaux suivis".
import { useEffect, useState } from 'react'
import { followedHorses, onWatchlistChange, toggleFollow } from '../services/watchlist.js'
import { getHorse, onDbChange } from '../services/horsesDB.js'
import { fromPmuDate } from '../utils/dates.js'
import { useApp } from './AppContext.jsx'
import { EmptyState } from './ui.jsx'

const todayMidnight = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d }

// prochaineCourse encore à venir ? (date PMU >= aujourd'hui). Évite d'afficher comme
// « prochaine » une course déjà disputée : la donnée n'est nettoyée que si on rouvre
// cette course, donc elle reste périmée sinon.
function upcoming(pc) {
  if (!pc?.date) return false
  try { return fromPmuDate(pc.date) >= todayMidnight() } catch { return false }
}

const posColor = (p) =>
  p == null ? 'bg-page text-muted border border-line'
    : p === 1 ? 'bg-green text-white'
    : p <= 3 ? 'bg-gold text-ink'
    : 'bg-page text-muted border border-line'

// Pastilles de forme : dernières positions réelles (plus récente à gauche).
function FormDots({ courses }) {
  const last = (courses || []).slice(0, 6)
  if (!last.length) return null
  return (
    <div className="flex items-center gap-1 mt-1" title="Dernières performances (la plus récente à gauche)">
      {last.map((c, i) => (
        <span key={c.id || i} className={`inline-flex items-center justify-center min-w-4 h-4 px-1 rounded-full text-[9px] font-bold ${posColor(c.position)}`}>
          {c.position ?? '·'}
        </span>
      ))}
    </div>
  )
}

export default function WatchlistPanel() {
  const { watchlistOpen, setWatchlistOpen, openHorse, openCourse } = useApp()
  const [sort, setSort] = useState('course')
  const [, force] = useState(0)
  useEffect(() => {
    const off1 = onWatchlistChange(() => force((x) => x + 1))
    const off2 = onDbChange(() => force((x) => x + 1))
    return () => { off1(); off2() }
  }, [])

  if (!watchlistOpen) return null

  const horses = followedHorses().map((w) => {
    const mem = getHorse(w.nom)
    return { ...w, mem, next: upcoming(mem?.prochaineCourse) ? mem.prochaineCourse : null }
  })
  const byName = (a, b) => (a.nom || '').localeCompare(b.nom || '')
  horses.sort((a, b) => {
    if (sort === 'nom') return byName(a, b)
    if (sort === 'ajout') return (b.addedAt || '').localeCompare(a.addedAt || '')
    // 'course' : engagés à venir d'abord (date croissante), puis le reste par nom.
    if (a.next && b.next) return (fromPmuDate(a.next.date) - fromPmuDate(b.next.date)) || byName(a, b)
    if (a.next) return -1
    if (b.next) return 1
    return byName(a, b)
  })
  const nbNext = horses.filter((h) => h.next).length

  const goCourse = (pc) => {
    setWatchlistOpen(false)
    openCourse({ pmuDate: pc.date, R: pc.R, C: pc.C, hippodrome: pc.hippodrome, heure: pc.heure })
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end" onClick={() => setWatchlistOpen(false)}>
      <div className="absolute inset-0 bg-ink/30" />
      <aside className="relative w-full max-w-sm bg-surface h-full shadow-2xl flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="banner-green px-4 py-3 flex items-center justify-between">
          <h2 className="heading text-lg">
            🔖 Mes chevaux suivis {horses.length > 0 && <span className="text-white/70 text-sm">({horses.length})</span>}
          </h2>
          <button onClick={() => setWatchlistOpen(false)} className="text-white/80 hover:text-white text-xl">✕</button>
        </div>
        {nbNext > 0 && (
          <div className="px-4 py-1.5 bg-green-soft/60 text-green-deep text-xs font-semibold border-b border-line">
            🏇 {nbNext} engagé{nbNext > 1 ? 's' : ''} à venir
          </div>
        )}
        <div className="px-4 py-2 flex gap-1.5 border-b border-line text-xs">
          {[['course', 'Prochaine course'], ['nom', 'Nom'], ['ajout', "Date d'ajout"]].map(([k, l]) => (
            <button key={k} onClick={() => setSort(k)} className={`chip border ${sort === k ? 'bg-green text-white border-green' : 'border-line text-muted'}`}>{l}</button>
          ))}
        </div>
        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {!horses.length && <EmptyState icon="⭐" title="Aucun cheval suivi" hint="Cliquez sur l'étoile à côté d'un nom de cheval." />}
          {horses.map((h) => {
            const last = h.mem?.coursesConnues?.[0]
            return (
              <div key={h.nom} className={`card border-l-4 p-3 ${h.next ? 'border-l-green' : 'border-l-gold'}`}>
                <div className="flex items-center justify-between gap-2">
                  <button onClick={() => { setWatchlistOpen(false); openHorse(h.nom) }} className="font-bold hover:text-green hover:underline text-left truncate">
                    ★ {h.nom}
                  </button>
                  <button onClick={() => toggleFollow(h.nom)} className="text-xs text-rose-600 hover:underline shrink-0">Retirer</button>
                </div>
                <FormDots courses={h.mem?.coursesConnues} />
                <div className="text-xs text-muted mt-1 space-y-0.5">
                  {h.mem?.entraineur && <div>Entraîneur : {h.mem.entraineur}</div>}
                  {last?.position != null && (
                    <div>
                      Dernier : {last.position === 1 ? '1er' : last.position + 'e'}
                      {last.hippodrome ? ` · ${last.hippodrome}` : ''}
                      {last.date ? ` · ${fromPmuDate(last.date).toLocaleDateString('fr-FR')}` : ''}
                    </div>
                  )}
                  {h.next ? (
                    <button onClick={() => goCourse(h.next)} className="text-green font-semibold hover:underline text-left">
                      Prochaine : R{h.next.R}C{h.next.C} {h.next.hippodrome} →
                    </button>
                  ) : (
                    <div className="text-muted/70">Pas de course connue à venir</div>
                  )}
                  {h.notes?.[0] && <div className="italic truncate">« {h.notes[0].text} »</div>}
                </div>
              </div>
            )
          })}
        </div>
      </aside>
    </div>
  )
}
