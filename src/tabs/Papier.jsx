// Onglet « Papier » : ma feuille de pronostics. Pour chaque réunion/course du jour
// (ou d'une date choisie), je note ma sélection de chevaux et je PRÉVOIS mon pari
// (type + mise + confiance + commentaire). Bouton « Ajouter au Journal » pour
// transformer le prono prévu en pari fictif réglé automatiquement. 100 % réel.
import { useEffect, useState } from 'react'
import { getProgramme, flattenProgramme, getParticipants, normParticipant, lbl, disciplineLabel } from '../services/pmu.js'
import { isoToPmu, hhmm, raceStatus } from '../utils/dates.js'
import { cote as fmtCote, euros, metres } from '../utils/format.js'
import { BET_DEFS, addBet } from '../services/journal.js'
import { getPaper, setPaper, deletePaper, onPapierChange, papersForDate, paperFilled } from '../services/papier.js'
import { useApp } from '../components/AppContext.jsx'
import { Spinner, ErrorBanner, EmptyState, Stars, HorseName, StatusChip } from '../components/ui.jsx'

// Nombre de chevaux conseillé selon le type de pari (indicatif), dérivé du catalogue.
const MIN_PICKS = Object.fromEntries(BET_DEFS.map((d) => [d.type, d.picks]))

export default function Papier() {
  const [iso, setIso] = useState(() => new Date().toISOString().slice(0, 10))
  const pmuDate = isoToPmu(iso)
  const [prog, setProg] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(false)
  const [, bump] = useState(0)

  useEffect(() => onPapierChange(() => bump((x) => x + 1)), [])

  useEffect(() => {
    let dead = false
    setLoading(true); setError(null); setProg(null)
    getProgramme(pmuDate)
      .then((d) => !dead && setProg(d))
      .catch((e) => !dead && setError('Programme indisponible : ' + e.message))
      .finally(() => !dead && setLoading(false))
    return () => { dead = true }
  }, [pmuDate])

  const { reunions } = prog ? flattenProgramme(prog) : { reunions: [] }
  const dayPapers = papersForDate(pmuDate).filter(paperFilled)
  const stakePlanned = dayPapers.reduce((s, p) => s + (Number(p.stake) || 0), 0)

  return (
    <div className="space-y-4">
      <div className="card p-4">
        <div className="flex items-center gap-3 flex-wrap">
          <h2 className="heading text-lg text-green-deep">📝 Papier — mes pronostics</h2>
          <input type="date" className="input max-w-44" value={iso} onChange={(e) => setIso(e.target.value)} />
          <div className="ml-auto flex gap-2">
            <span className="chip bg-green-soft text-green">{dayPapers.length} prono(s)</span>
            {stakePlanned > 0 && <span className="chip bg-gold-soft text-gold-deep">Mise prévue {euros(stakePlanned)}</span>}
          </div>
        </div>
        <p className="text-xs text-muted mt-2">
          Note ta sélection et prévois ton pari pour chaque course. Tout est privé et synchronisé entre tes appareils.
          « Ajouter au Journal » transforme un prono en pari fictif réglé sur les rapports réels.
        </p>
      </div>

      {loading && <Spinner label="Chargement du programme…" />}
      {error && <ErrorBanner message={error} />}
      {prog && !reunions.length && <EmptyState icon="🏇" title="Aucune réunion à cette date" />}

      {reunions.map((r) => {
        const hippo = lbl(r.hippodrome) || '—'
        return (
          <div key={r.numOfficiel} className="card overflow-hidden">
            <div className="banner-green px-4 py-2.5 flex items-baseline gap-3">
              <span className="heading text-lg font-semibold">R{r.numOfficiel}</span>
              <span className="heading text-lg">{hippo}</span>
              <span className="text-white/70 text-xs ml-auto">{lbl(r.pays)}</span>
            </div>
            <ul className="divide-y divide-line">
              {(r.courses || []).map((c) => (
                <li key={c.numOrdre}>
                  <CoursePaper pmuDate={pmuDate} R={r.numOfficiel} C={c.numOrdre} hippo={hippo} c={c} />
                </li>
              ))}
            </ul>
          </div>
        )
      })}
    </div>
  )
}

function CoursePaper({ pmuDate, R, C, hippo, c }) {
  const { openHorse } = useApp()
  const [open, setOpen] = useState(false)
  const [parts, setParts] = useState(null) // null = pas chargé ; [] = aucun partant publié
  const [added, setAdded] = useState(false)

  const paper = getPaper(pmuDate, R, C) || {}
  const picks = paper.picks || []
  const filled = paperFilled(paper)
  const status = raceStatus(c.heureDepart, !!c.ordreArrivee)

  useEffect(() => {
    if (!open || parts) return
    let dead = false
    getParticipants(pmuDate, R, C)
      .then((d) => !dead && setParts((d?.participants || []).map(normParticipant).filter((p) => !p.nonPartant)))
      .catch(() => !dead && setParts([]))
    return () => { dead = true }
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const save = (patch) => setPaper(pmuDate, R, C, { hippodrome: hippo, libelle: c.libelle, ...patch })
  const togglePick = (num) => {
    save({ picks: picks.includes(num) ? picks.filter((n) => n !== num) : [...picks, num] })
    setAdded(false)
  }
  const setManual = (str) => {
    const nums = [...new Set(str.split(/[^0-9]+/).filter(Boolean).map(Number))]
    save({ picks: nums }); setAdded(false)
  }

  const nameOf = (num) => parts?.find((p) => p.num === num)?.nom || `N°${num}`
  const canJournal = picks.length > 0 && paper.betType && (Number(paper.stake) || 0) > 0

  const toJournal = () => {
    addBet({
      pmuDate, R, C, hippodrome: hippo,
      cheval: nameOf(picks[0]),
      type: paper.betType, nums: picks,
      mise: Number(paper.stake),
      cote: parts?.find((p) => p.num === picks[0])?.cote ?? null,
      nbPartants: parts?.length || c.nombreDeclaresPartants || null,
    })
    setAdded(true)
  }

  return (
    <div>
      <button onClick={() => setOpen((o) => !o)} className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-green-soft/50 transition">
        <span className="heading text-green font-semibold w-9 shrink-0">C{C}</span>
        <span className="flex-1 min-w-0">
          <span className="font-semibold text-sm block truncate">{c.libelle}</span>
          {filled ? (
            <span className="text-xs text-muted">
              {picks.length > 0 && <span className="font-mono text-green-deep">{picks.join('-')}</span>}
              {paper.betType && <span> · {paper.betType}</span>}
              {(Number(paper.stake) || 0) > 0 && <span> · {euros(Number(paper.stake))}</span>}
            </span>
          ) : (
            <span className="text-xs text-muted">Aucun prono — clique pour en ajouter</span>
          )}
        </span>
        <span className="hidden sm:block text-xs text-muted w-20 text-right">{metres(c.distance)}</span>
        <span className="text-sm gold-text font-semibold w-12 text-right">{hhmm(c.heureDepart)}</span>
        <StatusChip status={status} />
        <span className="text-muted">{open ? '▴' : '▾'}</span>
      </button>

      {open && (
        <div className="px-4 pb-4 pt-1 bg-page/40 space-y-3">
          <div className="text-xs text-muted">{disciplineLabel(c.discipline)} · {metres(c.distance)}</div>

          {/* Sélection des chevaux */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <h4 className="text-xs font-semibold text-muted uppercase">Ma sélection {picks.length > 0 && `(${picks.length})`}</h4>
              {picks.length > 0 && <button onClick={() => { save({ picks: [] }); setAdded(false) }} className="text-xs text-muted hover:text-rose-600">Vider</button>}
            </div>

            {picks.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mb-2">
                {picks.map((num, i) => (
                  <span key={num} className="chip bg-green text-white text-xs">
                    {i + 1}. <button className="font-semibold hover:underline" onClick={() => openHorse(nameOf(num), { perfCtx: { pmuDate, R, C } })}>{num} {parts && nameOf(num)}</button>
                    <button onClick={() => togglePick(num)} className="ml-1 opacity-80 hover:opacity-100">✕</button>
                  </span>
                ))}
              </div>
            )}

            {parts === null ? (
              <Spinner label="Partants…" />
            ) : parts.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {parts.map((p) => (
                  <button
                    key={p.num}
                    onClick={() => togglePick(p.num)}
                    className={`chip text-xs border ${picks.includes(p.num) ? 'bg-green-soft text-green border-green' : 'bg-surface text-ink border-line hover:bg-green-soft/60'}`}
                    title={p.nom}
                  >
                    <span className="font-bold">{p.num}</span> {p.nom}
                    {p.cote != null && <span className="gold-text ml-1">{fmtCote(p.cote)}</span>}
                  </button>
                ))}
              </div>
            ) : (
              <input
                className="input text-sm"
                placeholder="Numéros (ex : 1-7-3-12) — partants non publiés"
                defaultValue={picks.join('-')}
                onBlur={(e) => setManual(e.target.value)}
              />
            )}
          </div>

          {/* Pari prévu */}
          <div className="grid sm:grid-cols-3 gap-3">
            <label className="block">
              <span className="text-xs text-muted block mb-1">Type de pari</span>
              <select className="input-sm w-full" value={paper.betType || ''} onChange={(e) => { save({ betType: e.target.value }); setAdded(false) }}>
                <option value="">— Aucun —</option>
                {BET_DEFS.map((d) => <option key={d.type} value={d.type}>{d.type}</option>)}
              </select>
              {paper.betType && MIN_PICKS[paper.betType] > picks.length && (
                <span className="text-[11px] text-gold-deep">≥ {MIN_PICKS[paper.betType]} chevaux conseillés</span>
              )}
            </label>
            <label className="block">
              <span className="text-xs text-muted block mb-1">Mise (€)</span>
              <input type="number" min="0" step="0.5" className="input-sm w-full" value={paper.stake ?? ''} onChange={(e) => { save({ stake: e.target.value === '' ? '' : Number(e.target.value) }); setAdded(false) }} />
            </label>
            <div>
              <span className="text-xs text-muted block mb-1">Confiance</span>
              <Stars value={paper.confidence || 0} onChange={(v) => save({ confidence: v })} size="text-xl" />
            </div>
          </div>

          <textarea
            className="input text-sm"
            rows={2}
            placeholder="Commentaire / analyse perso…"
            value={paper.comment || ''}
            onChange={(e) => save({ comment: e.target.value })}
          />

          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={toJournal}
              disabled={!canJournal || added}
              className="btn-green text-sm disabled:opacity-50"
              title={canJournal ? 'Créer un pari fictif (réglé sur les rapports réels)' : 'Renseigne une sélection, un type et une mise'}
            >
              {added ? '✓ Ajouté au Journal' : '➕ Ajouter au Journal'}
            </button>
            {filled && (
              <button onClick={() => { deletePaper(pmuDate, R, C); setAdded(false) }} className="btn-ghost text-sm">
                🗑️ Effacer le prono
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
