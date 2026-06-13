// Données TurfOStats d'une course de GALOP (compte requis côté serveur) :
// Prono IA maison + indice Keyrace + cote estimée « juste » (ePMU) vs marché PMU
// → repère les chevaux sous-cotés (value). Masqué proprement en trot/indispo.
import { useEffect, useState } from 'react'
import { turfostatsCourse } from '../services/external.js'
import { Section, Spinner, Badge } from './ui.jsx'

const pct = (x) => (x == null ? '—' : `${Math.round(x * 100)}%`)
const cote = (x) => (x == null ? '—' : x.toFixed(x < 10 ? 1 : 0))

// Value = le marché offre une cote nettement plus longue que la cote « juste »
// estimée par TurfOStats (cheval sous-coté). ratio = cotePMU / coteEstimée.
function valueRatio(p) {
  if (!p.cotePmu || !p.coteEpmu) return null
  return p.cotePmu / p.coteEpmu
}

export default function TurfostatsPanel({ course }) {
  const { pmuDate, R, C, hippodrome, discipline } = course
  const isGalop = !/TROT/i.test(discipline || '')
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!isGalop) return
    let dead = false
    setLoading(true); setData(null)
    turfostatsCourse(pmuDate, hippodrome, C).then((d) => { if (!dead) { setData(d); setLoading(false) } })
    return () => { dead = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pmuDate, R, C, hippodrome, isGalop])

  if (!isGalop) return null // TurfOStats ne couvre que le galop

  const title = '📈 TurfOStats — prono IA & cote juste'
  // TurfOStats exige un compte non configuré → presque toujours indisponible.
  // On masque entièrement le panneau (pas de message permanent qui encombre).
  if (loading) return null
  if (!data?.available) return null

  // Tri : favoris d'abord (cote PMU croissante), inconnus en fin.
  const rows = [...(data.partants || [])].sort((a, b) => (a.cotePmu ?? 999) - (b.cotePmu ?? 999))

  return (
    <Section
      title={title}
      right={<Badge className="bg-green-soft text-green">✓ TurfOStats{data.calcAt ? ` · ${data.calcAt}` : ''}</Badge>}
    >
      {data.pronoIA?.length > 0 && (
        <div className="mb-3">
          <div className="text-xs font-semibold text-muted uppercase mb-1">🤖 Prono IA TurfOStats</div>
          <div className="flex flex-wrap gap-1.5">
            {data.pronoIA.map((p, i) => (
              <span key={p.num} className={`chip ${i === 0 ? 'bg-gold text-ink' : 'bg-page text-ink'}`}>
                <span className="num-badge h-5 w-5 text-[10px]">{p.num}</span> {p.nom}
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr>
              <th className="th w-10">N°</th>
              <th className="th">Cheval</th>
              <th className="th text-center" title="Indice Keyrace TurfOStats (plus haut = mieux)">Keyrace</th>
              <th className="th text-center">Cote PMU</th>
              <th className="th text-center" title="Cote « juste » estimée par le modèle TurfOStats">Cote juste</th>
              <th className="th text-center">Value</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => {
              const r = valueRatio(p)
              const isValue = r != null && r >= 1.15
              const isShort = r != null && r <= 0.87
              return (
                <tr key={p.num} className={`hover:bg-green-soft/30 ${isValue ? 'bg-green-soft/40' : ''}`}>
                  <td className="td"><span className="num-badge">{p.num}</span></td>
                  <td className="td text-sm font-semibold">{p.nom || '—'}</td>
                  <td className="td text-center text-sm">
                    {p.keyrace ? <span className="chip bg-page text-green-deep">{pct(p.keyrace)}</span> : <span className="text-muted">—</span>}
                  </td>
                  <td className="td text-center text-sm">{cote(p.cotePmu)}</td>
                  <td className="td text-center text-sm font-medium">{cote(p.coteEpmu)}</td>
                  <td className="td text-center">
                    {isValue && <span className="chip bg-green text-white" title={`Marché ${cote(p.cotePmu)} vs juste ${cote(p.coteEpmu)} — sous-coté`}>▲ Value</span>}
                    {isShort && <span className="chip bg-rose-50 text-rose-700" title="Coté plus court que la cote juste — surcoté">▼ Surcoté</span>}
                    {!isValue && !isShort && <span className="text-muted text-xs">—</span>}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className="mt-2 text-[11px] text-muted">
        « Cote juste » = estimation du modèle TurfOStats. <b className="text-green-deep">Value</b> = le marché paie nettement plus que la cote juste (cheval potentiellement sous-coté). Galop uniquement.
      </div>
    </Section>
  )
}
