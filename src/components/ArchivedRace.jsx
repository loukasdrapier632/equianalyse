// Page « course archivée » : entête + arrivée complète (via PastRaceField).
// Conservée pour compatibilité ; l'accès principal aux arrivées passées se fait
// désormais en bloc déroulant inline (CourseView / HorseSheet).
import { useApp } from './AppContext.jsx'
import { Section } from './ui.jsx'
import { equidiaSearchUrl } from '../services/equidia.js'
import PastRaceField from './PastRaceField.jsx'

export default function ArchivedRace({ race, highlight }) {
  const { pop } = useApp()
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
        <div className="p-3">
          <PastRaceField race={race} highlight={highlight} />
        </div>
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
