// Course archivée : arrivée complète réelle d'une course passée d'un cheval
// (issue de performances-detaillees), cheval consulté surligné en or.
import { useApp } from './AppContext.jsx'
import { HorseName, PosBadge } from './ui.jsx'
import { Section } from './ui.jsx'
import { equidiaSearchUrl } from '../services/equidia.js'
import { getRating } from '../services/ratings.js'
import { Stars } from './ui.jsx'

export default function ArchivedRace({ race, highlight }) {
  const { pop, openHorse } = useApp()
  const hl = (highlight || '').toUpperCase().trim()
  return (
    <div className="space-y-4">
      <div className="card overflow-hidden">
        <div className="banner-green px-4 py-3">
          <div className="flex items-center gap-3 flex-wrap">
            <button onClick={pop} className="chip border border-white/30 text-white hover:bg-white/10">← Retour</button>
            <span className="heading text-lg font-semibold">{race.hippodrome}</span>
            <span className="text-white/85 text-sm">{race.date}</span>
          </div>
          <div className="mt-1 text-sm text-white/85">
            {race.nomPrix && <span className="font-semibold">{race.nomPrix} · </span>}
            {race.type} · {race.distance ? race.distance + ' m' : ''} {race.terrain !== '—' ? `· Terrain ${race.terrain?.toLowerCase()}` : ''}
            {race.allocation ? ` · ${race.allocation.toLocaleString('fr-FR')} €` : ''}
          </div>
        </div>
        <table className="w-full">
          <thead>
            <tr><th className="th w-14">Cls.</th><th className="th w-10">N°</th><th className="th">Cheval</th><th className="th hidden sm:table-cell">Jockey</th><th className="th hidden sm:table-cell">Poids</th><th className="th">Écart</th></tr>
          </thead>
          <tbody>
            {(race.field || []).map((f, i) => {
              const isHl = (f.nom || '').toUpperCase().trim() === hl || f.itsHim
              return (
                <tr key={i} className={isHl ? 'bg-gold-soft/80' : ''}>
                  <td className="td"><PosBadge pos={f.place} /></td>
                  <td className="td"><span className="num-badge">{f.num ?? '—'}</span></td>
                  <td className="td"><HorseName nom={f.nom} onClick={() => openHorse(f.nom)} /></td>
                  <td className="td hidden sm:table-cell text-sm">{f.jockey || '—'}</td>
                  <td className="td hidden sm:table-cell text-sm">{f.poids != null ? f.poids + ' kg' : '—'}</td>
                  <td className="td text-xs text-muted">{f.ecart}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        <div className="px-4 py-3 border-t border-line">
          <a
            href={equidiaSearchUrl(`${race.nomPrix || race.hippodrome} ${race.date}`)}
            target="_blank" rel="noreferrer" className="btn-ghost text-sm"
          >
            ▶ Chercher le replay sur Equidia
          </a>
        </div>
      </div>
    </div>
  )
}
