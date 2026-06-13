// Fiche cheval style Equidia : panneau identité vert à gauche, analyses à droite.
// Identité + historique = données RÉELLES PMU (participants + performances-detaillees).
import { useEffect, useMemo, useState } from 'react'
import { getParticipants, getPerformances, extractIdentity, extractHorseHistory } from '../services/pmu.js'
import { getHorse, upsertHorse } from '../services/horsesDB.js'
import { isFollowed, toggleFollow, onWatchlistChange, getNotes, addNote, editNote, deleteNote } from '../services/watchlist.js'
import { turfoStats, bzhCourse } from '../services/external.js'
import { horseStats, radarProfile } from '../services/stats.js'
import { euros, ordinal } from '../utils/format.js'
import { useApp } from './AppContext.jsx'
import { Section, Spinner, EmptyState, PosBadge, Badge } from './ui.jsx'
import { PositionsLine, Bars, ProfileRadar } from './charts.jsx'
import DeepHistory from './DeepHistory.jsx'

export default function HorseSheet({ nom, perfCtx }) {
  const { pop, push } = useApp()
  const mem = getHorse(nom)
  const ctx = perfCtx || mem?.perfCtx || null

  const [identity, setIdentity] = useState(null)
  const [history, setHistory] = useState(null)
  const [bzh, setBzh] = useState(null)
  const [loading, setLoading] = useState(!!ctx)
  const [, force] = useState(0)
  useEffect(() => onWatchlistChange(() => force((x) => x + 1)), [])

  useEffect(() => {
    let dead = false
    if (!ctx) { setLoading(false); return }
    setLoading(true)
    Promise.all([
      getParticipants(ctx.pmuDate, ctx.R, ctx.C),
      getPerformances(ctx.pmuDate, ctx.R, ctx.C),
    ]).then(([pData, perfData]) => {
      if (dead) return
      const id = pData ? extractIdentity(pData, nom) : null
      const hist = perfData ? extractHorseHistory(perfData, nom) : []
      setIdentity(id)
      setHistory(hist)
      setLoading(false)
      if (id) upsertHorse(nom, {
        age: id.age, sexe: id.sexe, entraineur: id.entraineur, jockey: id.jockey,
        identity: id, perfCtx: ctx,
      })
    }).catch(() => !dead && setLoading(false))
    bzhCourse(ctx.pmuDate, ctx.R, ctx.C).then((d) => {
      if (dead || !d?.available) return
      const h = d.horses.find((x) => (x.nom || '').toUpperCase().trim() === nom.toUpperCase().trim())
      if (h) setBzh({ horse: h, all: d.horses })
    })
    return () => { dead = true }
  }, [nom, ctx?.pmuDate, ctx?.R, ctx?.C]) // eslint-disable-line react-hooks/exhaustive-deps

  const id = identity || mem?.identity || null
  const hist = history || []
  const stats = useMemo(() => horseStats(hist), [hist])
  const followed = isFollowed(nom)

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <button onClick={pop} className="btn-ghost text-sm">← Retour</button>
        <button
          onClick={() => toggleFollow(nom)}
          className={followed ? 'btn-gold text-sm' : 'btn-green text-sm'}
        >
          {followed ? '✓ Suivi' : '⭐ Suivre'}
        </button>
        {id && <Badge className="bg-green-soft text-green">✓ Données réelles PMU</Badge>}
        {bzh && (
          <Badge className="bg-gold-soft text-gold-deep" title="Score ELO turf.bzh">
            ELO {Math.round(bzh.horse.eloCheval)} {bzh.horse.noteIA ? `· IA ${bzh.horse.noteIA}` : ''}
          </Badge>
        )}
      </div>

      <div className="grid lg:grid-cols-[320px_1fr] gap-4 items-start">
        {/* Panneau identité (style Equidia) */}
        <div className="card overflow-hidden">
          <div className="banner-green px-4 py-4">
            <div className="heading text-2xl font-semibold flex items-center gap-2">🏆 {nom}</div>
            {id && (
              <div className="text-white/80 text-sm mt-0.5">
                {id.age != null ? `${id.age} ans` : ''} {id.sexe ? `/ ${sexeLabel(id.sexe)}` : ''}
              </div>
            )}
          </div>
          {loading && <Spinner label="Identité PMU…" />}
          {!loading && !id && (
            <div className="p-4 text-sm text-muted">
              Identité indisponible : ce cheval n'a pas encore été croisé dans une course chargée.
            </div>
          )}
          {id && (
            <dl className="grid grid-cols-2 text-sm">
              <IdCell t="Jockey" v={id.jockey} />
              <IdCell t="Entraîneur" v={id.entraineur} />
              <IdCell t="Âge / Sexe" v={id.age != null ? `${id.age} / ${sexeLabel(id.sexe)}` : sexeLabel(id.sexe)} />
              <IdCell t="Musique" v={id.musique} mono />
              <IdCell t="Propriétaire" v={id.proprietaire} />
              <IdCell t="Éleveur" v={id.eleveur} />
              <IdCell t="Robe" v={id.robe} />
              <IdCell t="Race" v={id.race} />
              <IdCell t="Père" v={id.pere} />
              <IdCell t="Mère" v={id.mere} />
              <IdCell t="Père de la mère" v={id.pereMere} wide />
              <IdCell t="Gains totaux" v={id.gainsCarriere != null ? euros(id.gainsCarriere) : '—'} gold />
              <IdCell t="Pays d'entraînement" v={id.paysEntrainement || id.pays} />
            </dl>
          )}
        </div>

        <div className="space-y-4">
          {/* Palmarès résumé */}
          <Section title="Palmarès">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
              <Kpi label="Courses" value={id?.nombreCourses ?? stats.courses ?? '—'} />
              <Kpi label="Victoires" value={id?.nombreVictoires ?? stats.victoires ?? '—'} gold />
              <Kpi label="Places" value={id?.nombrePlaces ?? stats.podiums ?? '—'} />
              <Kpi label="Gains carrière" value={id?.gainsCarriere != null ? euros(id.gainsCarriere) : '—'} />
            </div>
          </Section>

          {/* Historique réel */}
          <HistoryTable hist={hist} loading={loading} nom={nom} push={push} />

          {/* Historique profond depuis notre index PMU (Supabase) */}
          <DeepHistory kind="cheval" name={nom} />

          {/* Graphiques (calculés sur l'historique réel PMU) */}
          {stats.courses > 0 && (
            <>
              <Section title="Évolution des positions (20 dernières)">
                <PositionsLine data={stats.positionsCurve} />
              </Section>
              <div className="grid md:grid-cols-2 gap-4">
                <Section title="Victoires par hippodrome"><Bars data={stats.byHippodrome.slice(0, 8)} /></Section>
                <Section title="Victoires par distance"><Bars data={stats.byDistance} color="#f4c430" /></Section>
                <Section title="Victoires par terrain"><Bars data={stats.byTerrain.slice(0, 8)} /></Section>
                <Section title="Profil de performance"><ProfileRadar data={radarProfile(stats)} /></Section>
              </div>
            </>
          )}

          {/* Évolution ELO réelle (turf.bzh) */}
          {bzh?.horse?.eloHistory?.length > 2 && (
            <Section title="Évolution du score ELO (10 dernières courses)" right={<Badge className="bg-green-soft text-green">✓ turf.bzh</Badge>}>
              <PositionsLine
                data={bzh.horse.eloHistory.map((v, i) => ({ date: `C-${bzh.horse.eloHistory.length - i}`, position: v, hippodrome: '' }))}
                rawValue
              />
              <div className="text-xs text-muted mt-1">
                Meilleur : <b className="gold-text">{bzh.horse.bestElo}</b> · Pire : <b>{bzh.horse.worstElo}</b> · Actuel : <b className="text-green">{Math.round(bzh.horse.eloCheval)}</b>
              </div>
            </Section>
          )}

          {/* Stats réelles jockey / entraîneur (turf.bzh) */}
          {(bzh?.horse?.jockeyStats || bzh?.horse?.trainerStats) && (
            <div className="grid md:grid-cols-2 gap-4">
              {bzh.horse.jockeyStats && <BzhPersonCard title="Jockey" s={bzh.horse.jockeyStats} elo={bzh.horse.eloJockey} />}
              {bzh.horse.trainerStats && <BzhPersonCard title="Entraîneur" s={bzh.horse.trainerStats} elo={bzh.horse.eloEntraineur} />}
            </div>
          )}

          {/* Stats entraîneur / jockey via TurfOStats — seulement si turf.bzh n'a rien fourni */}
          {!bzh?.horse?.trainerStats && id?.entraineur && id.entraineur !== '—' && <PersonStats kind="entraineur" name={id.entraineur} />}
          {!bzh?.horse?.jockeyStats && id?.jockey && id.jockey !== '—' && <PersonStats kind="jockey" name={id.jockey} />}

          {/* Notes personnelles */}
          <NotesSection nom={nom} />
        </div>
      </div>
    </div>
  )
}

function sexeLabel(s) {
  return { M: 'Mâle', H: 'Hongre', F: 'Femelle', MALES: 'Mâle', HONGRES: 'Hongre', FEMELLES: 'Femelle' }[s] || s || '—'
}

function IdCell({ t, v, gold, mono, wide }) {
  return (
    <div className={`px-4 py-2.5 border-t border-line ${wide ? 'col-span-2' : ''}`}>
      <dt className="text-xs text-muted">{t}</dt>
      <dd className={`font-semibold truncate ${gold ? 'gold-text' : ''} ${mono ? 'font-mono text-xs pt-0.5' : ''}`} title={typeof v === 'string' ? v : undefined}>
        {v || '—'}
      </dd>
    </div>
  )
}

function Kpi({ label, value, gold }) {
  return (
    <div className="rounded-lg bg-page px-2 py-3">
      <div className={`text-xl font-bold ${gold ? 'gold-text' : 'text-green-deep'}`}>{value}</div>
      <div className="text-xs text-muted">{label}</div>
    </div>
  )
}

// Tableau des 10 dernières courses, lignes cliquables + navigation clavier.
function HistoryTable({ hist, loading, nom, push }) {
  const [sel, setSel] = useState(0)
  const rows = hist.slice(0, 10)
  const open = (h) => push({ kind: 'archivedRace', race: h, highlight: nom })

  const onKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(rows.length - 1, s + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(0, s - 1)) }
    else if (e.key === 'Enter' && rows[sel]) open(rows[sel])
  }

  return (
    <Section title="10 dernières courses (réelles PMU)" right={<span className="text-xs text-muted">↑↓ + Entrée</span>}>
      {loading && <Spinner label="Historique PMU…" />}
      {!loading && !rows.length && (
        <EmptyState icon="📄" title="Aucun historique publié" hint="PMU ne fournit les performances détaillées que pour les chevaux engagés dans une course chargée." />
      )}
      {rows.length > 0 && (
        <div className="overflow-x-auto" tabIndex={0} onKeyDown={onKey}>
          <table className="w-full">
            <thead>
              <tr>
                <th className="th">Date</th><th className="th">Hippodrome</th><th className="th hidden sm:table-cell">Type</th>
                <th className="th">Dist.</th><th className="th hidden sm:table-cell">Terrain</th>
                <th className="th">Place</th><th className="th hidden md:table-cell">Jockey</th><th className="th">Écart</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((h, i) => (
                <tr
                  key={h.id}
                  onClick={() => { setSel(i); open(h) }}
                  className={`cursor-pointer ${i === sel ? 'bg-gold-soft/70' : 'hover:bg-green-soft/40'}`}
                >
                  <td className="td text-xs text-muted whitespace-nowrap">{h.date}</td>
                  <td className="td font-semibold text-sm">{h.hippodrome}</td>
                  <td className="td hidden sm:table-cell text-sm">{h.type}</td>
                  <td className="td text-sm">{h.distance ? h.distance + ' m' : '—'}</td>
                  <td className="td hidden sm:table-cell text-sm">{h.terrain}</td>
                  <td className="td"><PosBadge pos={h.position} /></td>
                  <td className="td hidden md:table-cell text-sm">{h.jockey}</td>
                  <td className="td text-xs text-muted">{h.ecart}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  )
}

// Stats réelles jockey/entraîneur extraites de turf.bzh.
function BzhPersonCard({ title, s, elo }) {
  return (
    <Section title={`${title} — ${s.nom}`} right={<Badge className="bg-green-soft text-green">✓ turf.bzh</Badge>}>
      <div className="grid grid-cols-3 gap-2 text-center">
        <Kpi label="Courses (période)" value={s.courses ?? '—'} />
        <Kpi label="Taux victoire" value={s.tauxVictoire != null ? s.tauxVictoire + ' %' : '—'} gold />
        <Kpi label="Taux place" value={s.tauxPlace != null ? s.tauxPlace + ' %' : '—'} />
      </div>
      {elo != null && <div className="text-xs text-muted mt-2">Score ELO {title.toLowerCase()} : <b className="gold-text">{Math.round(elo)}</b></div>}
    </Section>
  )
}

// Stats TurfOStats : affichées si le scraping réussit, sinon message discret.
function PersonStats({ kind, name }) {
  const [data, setData] = useState(null)
  useEffect(() => {
    let dead = false
    turfoStats(kind, name).then((d) => !dead && setData(d))
    return () => { dead = true }
  }, [kind, name])

  const title = `${kind === 'jockey' ? 'Jockey' : 'Entraîneur'} — ${name}`
  if (!data) return <Section title={title}><Spinner label="TurfOStats…" /></Section>
  if (!data.available) {
    return (
      <Section title={title}>
        <div className="text-sm text-muted">
          Statistiques TurfOStats indisponibles ({data.reason}). Aucune donnée simulée n'est affichée.
        </div>
      </Section>
    )
  }
  return (
    <Section title={title} right={<Badge className="bg-green-soft text-green">✓ TurfOStats</Badge>}>
      <div className="overflow-x-auto">
        <table className="w-full">
          <tbody>
            {data.stats.slice(0, 12).map((row, i) => (
              <tr key={i}>{row.map((c, j) => <td key={j} className="td text-sm">{c}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  )
}

function NotesSection({ nom }) {
  const [text, setText] = useState('')
  const [editing, setEditing] = useState(null)
  const [, force] = useState(0)
  useEffect(() => onWatchlistChange(() => force((x) => x + 1)), [])
  const notes = getNotes(nom)

  return (
    <Section title="Mes notes">
      <div className="flex gap-2">
        <textarea className="input" rows={2} placeholder="Observation, impression, point à surveiller…" value={text} onChange={(e) => setText(e.target.value)} />
        <button
          className="btn-green text-sm self-end"
          onClick={() => { if (text.trim()) { addNote(nom, text.trim()); setText('') } }}
        >
          Ajouter
        </button>
      </div>
      <ul className="mt-3 space-y-2">
        {notes.map((n) => (
          <li key={n.id} className="rounded-lg bg-page px-3 py-2">
            <div className="flex items-center justify-between text-xs text-muted">
              <span>{new Date(n.ts).toLocaleString('fr-FR')}{n.edited ? ' (modifiée)' : ''}</span>
              <span className="flex gap-2">
                <button className="hover:text-green" onClick={() => setEditing(editing === n.id ? null : n.id)}>✎</button>
                <button className="hover:text-rose-600" onClick={() => deleteNote(nom, n.id)}>🗑</button>
              </span>
            </div>
            {editing === n.id ? (
              <textarea
                className="input mt-1" rows={2} defaultValue={n.text} autoFocus
                onBlur={(e) => { editNote(nom, n.id, e.target.value); setEditing(null) }}
              />
            ) : (
              <div className="text-sm mt-1 whitespace-pre-wrap">{n.text}</div>
            )}
          </li>
        ))}
        {!notes.length && <li className="text-sm text-muted">Aucune note pour l'instant.</li>}
      </ul>
    </Section>
  )
}
