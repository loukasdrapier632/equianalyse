// Panneau latéral "Mes chevaux suivis".
import { useEffect, useState } from 'react'
import { followedHorses, onWatchlistChange, toggleFollow } from '../services/watchlist.js'
import { getHorse, onDbChange } from '../services/horsesDB.js'
import { findUpcomingEngagements } from '../services/engagements.js'
import { fromPmuDate, hhmm } from '../utils/dates.js'
import { useApp } from './AppContext.jsx'
import { EmptyState, Spinner } from './ui.jsx'

const DAYS = 3 // horizon de recherche des engagements (aujourd'hui + 2 jours)
const K = (n) => (n || '').toUpperCase().trim()
const todayMidnight = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d }

// prochaineCourse encore à venir ? (date PMU >= aujourd'hui). Évite d'afficher comme
// « prochaine » une course déjà disputée (la donnée passive n'est pas toujours nettoyée).
function upcoming(pc) {
  if (!pc?.date) return false
  try { return fromPmuDate(pc.date) >= todayMidnight() } catch { return false }
}

const dayLabel = (pmu) => fromPmuDate(pmu).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })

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
  const [q, setQ] = useState('')             // filtre de recherche par nom
  const [eng, setEng] = useState(null)       // { NOM: [engagements] } après recherche
  const [engBusy, setEngBusy] = useState(false)
  const [engMsg, setEngMsg] = useState('')
  const [, force] = useState(0)
  useEffect(() => {
    const off1 = onWatchlistChange(() => force((x) => x + 1))
    const off2 = onDbChange(() => force((x) => x + 1))
    return () => { off1(); off2() }
  }, [])

  if (!watchlistOpen) return null

  const searchEngagements = async () => {
    setEngBusy(true)
    try {
      const names = followedHorses().map((w) => w.nom)
      const r = await findUpcomingEngagements(names, DAYS, (i, t) => setEngMsg(`Jour ${i}/${t}…`))
      setEng(r)
    } finally {
      setEngBusy(false)
      setEngMsg('')
    }
  }

  const horses = followedHorses().map((w) => {
    const mem = getHorse(w.nom)
    const found = eng?.[K(w.nom)]
    const ups = found && found.length ? found : (upcoming(mem?.prochaineCourse) ? [mem.prochaineCourse] : [])
    return { ...w, mem, ups, next: ups[0] || null }
  })
  const byName = (a, b) => (a.nom || '').localeCompare(b.nom || '')
  horses.sort((a, b) => {
    if (sort === 'nom') return byName(a, b)
    if (sort === 'ajout') return (b.addedAt || '').localeCompare(a.addedAt || '')
    if (a.next && b.next) return (fromPmuDate(a.next.date) - fromPmuDate(b.next.date)) || ((a.next.heure || 0) - (b.next.heure || 0)) || byName(a, b)
    if (a.next) return -1
    if (b.next) return 1
    return byName(a, b)
  })
  const nbNext = horses.filter((h) => h.next).length
  const needle = q.trim().toUpperCase()
  const shown = needle ? horses.filter((h) => K(h.nom).includes(needle)) : horses

  // Récap chronologique de tous les engagements trouvés.
  const engList = horses
    .flatMap((h) => h.ups.map((e) => ({ nom: h.nom, e })))
    .sort((a, b) => (fromPmuDate(a.e.date) - fromPmuDate(b.e.date)) || ((a.e.heure || 0) - (b.e.heure || 0)))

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

        {/* Recherche des engagements à venir (à la demande) */}
        {horses.length > 0 && (
          <div className="px-4 py-2 border-b border-line">
            <button onClick={searchEngagements} disabled={engBusy} className="btn-green text-sm w-full disabled:opacity-60">
              {engBusy ? `Recherche… ${engMsg}` : '🔎 Chercher leurs courses des prochains jours'}
            </button>
            {engBusy && <div className="mt-2"><Spinner label="Scan des partants PMU (peut prendre ~1 min la 1ʳᵉ fois)…" /></div>}
            {eng && !engBusy && (
              <p className="text-[11px] text-muted mt-1">
                {engList.length
                  ? `${engList.length} engagement${engList.length > 1 ? 's' : ''} trouvé${engList.length > 1 ? 's' : ''} sur ${DAYS} jours.`
                  : `Aucun de tes suivis n'est engagé dans les ${DAYS} prochains jours (partants déclarés).`}
              </p>
            )}
          </div>
        )}

        {/* Récap chronologique des engagements */}
        {eng && engList.length > 0 && (
          <div className="px-4 py-2 border-b border-line bg-green-soft/40">
            <div className="text-xs font-semibold text-green-deep uppercase mb-1">📅 À venir</div>
            <ul className="space-y-1">
              {engList.map(({ nom, e }, i) => (
                <li key={`${nom}-${e.date}-${e.R}-${e.C}-${i}`} className="text-xs">
                  <button onClick={() => goCourse(e)} className="text-left hover:underline">
                    <span className="font-semibold text-green-deep">{dayLabel(e.date)}</span>
                    {e.heure ? ` ${hhmm(e.heure)}` : ''} · <span className="font-semibold">{nom}</span> — R{e.R}C{e.C} {e.hippodrome} →
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {nbNext > 0 && !eng && (
          <div className="px-4 py-1.5 bg-green-soft/60 text-green-deep text-xs font-semibold border-b border-line">
            🏇 {nbNext} engagé{nbNext > 1 ? 's' : ''} connu{nbNext > 1 ? 's' : ''} à venir · lance la recherche pour les trouver tous
          </div>
        )}

        {horses.length > 0 && (
          <div className="px-4 pt-2">
            <div className="relative">
              <input
                type="text"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Rechercher un cheval suivi…"
                className="input text-sm pr-7"
              />
              {q && (
                <button onClick={() => setQ('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-muted hover:text-ink" title="Effacer">✕</button>
              )}
            </div>
          </div>
        )}

        <div className="px-4 py-2 flex gap-1.5 border-b border-line text-xs">
          {[['course', 'Prochaine course'], ['nom', 'Nom'], ['ajout', "Date d'ajout"]].map(([k, l]) => (
            <button key={k} onClick={() => setSort(k)} className={`chip border ${sort === k ? 'bg-green text-white border-green' : 'border-line text-muted'}`}>{l}</button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {!horses.length && <EmptyState icon="⭐" title="Aucun cheval suivi" hint="Cliquez sur l'étoile à côté d'un nom de cheval." />}
          {horses.length > 0 && !shown.length && (
            <p className="text-sm text-muted text-center py-4">Aucun cheval suivi ne correspond à « {q} ».</p>
          )}
          {shown.map((h) => {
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
                      Prochaine : {dayLabel(h.next.date)}{h.next.heure ? ` ${hhmm(h.next.heure)}` : ''} · R{h.next.R}C{h.next.C} {h.next.hippodrome} →
                    </button>
                  ) : eng ? (
                    <div className="text-muted/70">Pas engagé dans les {DAYS} prochains jours</div>
                  ) : (
                    <div className="text-muted/70">Course à venir inconnue (lance la recherche)</div>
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
