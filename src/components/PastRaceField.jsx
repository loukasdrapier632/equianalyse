// Arrivée COMPLÈTE d'une course passée, en bloc déroulant (pas une nouvelle page).
// PMU `performances-detaillees` ne détaille que ~5 partants : on affiche d'abord
// cette arrivée partielle puis on reconstruit la liste entière (getFullPastRace),
// le tout dans une zone scrollable.
import { Fragment, useEffect, useState } from 'react'
import { getFullPastRace } from '../services/pmu.js'
import { unluckyRun } from '../services/stats.js'
import { useApp } from './AppContext.jsx'
import { HorseName, PosBadge, Casaque, Badge, PersonName } from './ui.jsx'

export default function PastRaceField({ race, highlight }) {
  const { openHorse, openReplay } = useApp()
  const hl = (highlight || '').toUpperCase().trim()
  const [field, setField] = useState(race.field || [])
  const [report, setReport] = useState(null)
  const [ref, setRef] = useState(null)
  const [loading, setLoading] = useState(false)
  const [complete, setComplete] = useState(false)

  useEffect(() => {
    let dead = false
    setField(race.field || [])
    setReport(null)
    setRef(null)
    setComplete(false)
    const partial = (race.field || []).length
    if (race.nbPartants && partial < race.nbPartants) {
      setLoading(true)
      getFullPastRace(race)
        .then((res) => {
          if (!dead && res?.field?.length) {
            setField(res.field)
            setReport(res.report)
            setRef(res.ref)
            setComplete(true)
          }
        })
        .finally(() => !dead && setLoading(false))
    } else {
      setComplete(true)
    }
    return () => { dead = true }
  }, [race])

  const partants = field.filter((f) => !f.nonPartant)

  return (
    <div className="rounded-lg border border-line bg-surface overflow-hidden">
      <div className="flex items-center justify-between px-3 py-1.5 bg-page/60 border-b border-line">
        <span className="text-xs font-semibold text-green-deep">
          {complete && race.nbPartants ? `Arrivée complète · ${partants.length} partants` : 'Arrivée'}
        </span>
        <div className="flex items-center gap-2">
          {ref && (
            <button
              onClick={() => openReplay({ ...ref, label: `${race.hippodrome || ''} R${ref.R}C${ref.C}` })}
              className="chip bg-green text-white text-[10px] hover:bg-green-deep"
              title="Voir le replay (lecteur PMU intégré)"
            >▶ Replay</button>
          )}
          {loading && <Badge className="bg-gold-soft text-gold-deep animate-pulse text-[10px]">Tous les partants…</Badge>}
          {!loading && !complete && race.nbPartants && (
            <span className="text-[10px] text-muted">{race.nbPartants} au départ</span>
          )}
        </div>
      </div>
      {report?.photo && (
        <a
          href={report.photoOriginal || report.photo}
          target="_blank"
          rel="noreferrer"
          className="block p-2 border-b border-line"
          title="Voir la photo d'arrivée en grand"
        >
          <img
            src={report.photo}
            alt="Photo d'arrivée"
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={(e) => { e.currentTarget.parentElement.style.display = 'none' }}
            className="w-full max-w-xl rounded border border-line mx-auto"
          />
        </a>
      )}
      {report?.commentaire && (
        <div className="px-3 py-2 bg-green-soft/50 border-b border-line text-xs text-green-deep leading-relaxed">
          {report.commentaire}
        </div>
      )}
      <div className="max-h-72 overflow-auto">
        <table className="w-full">
          <thead className="sticky top-0 bg-surface z-10">
            <tr>
              <th className="th w-12">Cls.</th>
              <th className="th w-7"></th>
              <th className="th w-9">N°</th>
              <th className="th hidden sm:table-cell w-12" title="Numéro de corde">Corde</th>
              <th className="th">Cheval</th>
              <th className="th hidden sm:table-cell">Jockey</th>
              <th className="th hidden md:table-cell">Poids</th>
              <th className="th">Écart</th>
            </tr>
          </thead>
          <tbody>
            {field.map((f, i) => {
              const isHl = (f.nom || '').toUpperCase().trim() === hl || f.itsHim
              const rowCls = isHl ? 'bg-gold-soft/80' : f.nonPartant ? 'opacity-40' : ''
              const unlucky = f.commentaire ? unluckyRun(f.commentaire) : null
              const flag = unlucky?.follow && f.place !== 1
              return (
                <Fragment key={`${f.num ?? f.nom ?? i}`}>
                  <tr className={rowCls}>
                    <td className="td">{f.nonPartant ? <span className="text-muted text-xs">NP</span> : <PosBadge pos={f.place} />}</td>
                    <td className="td"><Casaque url={f.casaque} alt={`Casaque ${f.nom}`} size="h-5 w-5" /></td>
                    <td className="td"><span className="num-badge">{f.num ?? '—'}</span></td>
                    <td className="td hidden sm:table-cell text-sm text-muted">{f.corde ?? '—'}</td>
                    <td className="td">
                      <span className="inline-flex items-center gap-1.5 flex-wrap">
                        <HorseName nom={f.nom} onClick={() => openHorse(f.nom)} />
                        {flag && (
                          <span className="chip bg-green text-white text-[10px]" title={`À suivre : ${unlucky.reasons.join(' · ')} (commentaire d'après-course)`}>🍀</span>
                        )}
                      </span>
                      {/* Sur mobile, les colonnes Jockey/Poids/Corde sont masquées : on
                          les réaffiche en sous-ligne compacte pour tout voir sans scroll. */}
                      <div className="text-xs text-muted sm:hidden flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                        {f.jockey && <PersonName nom={f.jockey} kind="jockey" />}
                        {f.poids != null && <span>{f.poids} kg</span>}
                        {f.corde != null && <span>Corde {f.corde}</span>}
                      </div>
                    </td>
                    <td className="td hidden sm:table-cell text-sm"><PersonName nom={f.jockey} kind="jockey" /></td>
                    <td className="td hidden md:table-cell text-sm">{f.poids != null ? f.poids + ' kg' : '—'}</td>
                    <td className="td text-xs text-muted">{f.ecart}</td>
                  </tr>
                  {f.commentaire && (
                    <tr className={rowCls}>
                      <td className="td"></td>
                      <td className="td" colSpan={7}>
                        <p className={`text-xs leading-relaxed pb-1 ${flag ? 'text-green-deep' : 'text-muted italic'}`}>{f.commentaire}</p>
                      </td>
                    </tr>
                  )}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
