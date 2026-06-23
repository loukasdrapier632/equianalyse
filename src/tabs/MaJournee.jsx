// Onglet « Ma Journée » : le résumé matinal préparé par le cron Plat IA. Une
// seule page = le Quinté+ du jour, les coups sûrs (meilleur cheval des courses
// bien notées) et les value bets (chevaux sous-cotés selon l'algo). Tout est
// pré-calculé côté serveur (digest) : ici on ne fait qu'afficher et naviguer.
import { useEffect, useMemo, useState } from 'react'
import { getDigest } from '../services/platia.js'
import { isSupported, getStatus, enable, disable, sendTest } from '../services/push.js'
import { isoToPmu, frDate, fromPmuDate, hhmm } from '../utils/dates.js'
import { useApp } from '../components/AppContext.jsx'
import { Spinner, ErrorBanner, EmptyState, Badge } from '../components/ui.jsx'

const FAMILY_ICON = { plat: '🏇', trot: '🛺', obstacle: '🚧' }
const isoOf = (offset) => {
  const d = new Date(); d.setDate(d.getDate() + offset)
  return d.toISOString().slice(0, 10)
}

export default function MaJournee() {
  const [offset, setOffset] = useState(0)
  const date = useMemo(() => isoOf(offset), [offset])
  const [digest, setDigest] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let dead = false
    setLoading(true); setError(null); setDigest(null)
    getDigest(date)
      .then((d) => !dead && setDigest(d))
      .catch((e) => !dead && setError(e.message))
      .finally(() => !dead && setLoading(false))
    return () => { dead = true }
  }, [date])

  const empty = digest && !digest.quinte && !digest.coupsSurs?.length && !digest.valueBets?.length

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h2 className="heading text-lg text-green-deep capitalize">☀️ Ma journée — {frDate(fromPmuDate(isoToPmu(date)))}</h2>
        <DayNav offset={offset} setOffset={setOffset} />
      </div>

      <NotificationToggle />

      {digest && <FamilySummary parFamille={digest.parFamille} nbCourses={digest.nbCourses} />}

      {loading && <Spinner label="Chargement du résumé du jour…" />}
      {error && <ErrorBanner message={error} />}
      {empty && (
        <EmptyState
          icon="🌙"
          title="Pas encore de résumé pour ce jour"
          hint="Le résumé est préparé chaque matin par l'Analyse IA (plat · trot · obstacle). Lance « run-platia » pour ce jour si besoin."
        />
      )}

      {digest?.topCoups?.length > 0 && <TopCoups rows={digest.topCoups} date={date} />}
      {digest?.quinte && <QuinteCard q={digest.quinte} date={date} />}
      {digest?.coupsSurs?.length > 0 && <CoupsSurs rows={digest.coupsSurs} date={date} />}
      {digest?.valueBets?.length > 0 && <ValueBets rows={digest.valueBets} date={date} />}
    </div>
  )
}

function useOpen(date) {
  const { openCourse } = useApp()
  return (row) => openCourse({
    pmuDate: isoToPmu(date), R: row.reunion, C: row.course,
    hippodrome: row.hippodrome, libelle: row.libelle, heure: row.heureDepart,
    discipline: row.discipline,
  })
}

function RaceLine({ row, children, onClick }) {
  return (
    <button onClick={onClick} className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-green-soft/50 transition">
      <span className="heading text-green font-semibold w-12 shrink-0">R{row.reunion}C{row.course}</span>
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-semibold truncate">
          {FAMILY_ICON[row.famille] || '🏇'} {row.nom}
        </span>
        <span className="block text-xs text-muted truncate">
          {row.hippodrome} · {row.libelle} {row.heureDepart ? `· ${hhmm(row.heureDepart)}` : ''}
        </span>
      </span>
      {children}
    </button>
  )
}

// Récap matinal : les 3 meilleurs coups du jour (confiance + value), mis en avant.
const MEDAL = ['🥇', '🥈', '🥉']
function TopCoups({ rows, date }) {
  const open = useOpen(date)
  return (
    <div className="card overflow-hidden border-gold/60">
      <div className="banner-green px-4 py-2.5 flex items-baseline gap-2">
        <span className="heading text-lg font-semibold">⭐ Top {rows.length} coups du jour</span>
        <span className="text-white/70 text-xs">· le récap du matin</span>
      </div>
      <ul className="divide-y divide-line">
        {rows.map((r, i) => (
          <li key={`${r.reunion}-${r.course}-${r.num}`}>
            <RaceLine row={r} onClick={() => open(r)}>
              <span className="flex items-center gap-2 shrink-0">
                <span className="text-lg" aria-hidden>{MEDAL[i] || '•'}</span>
                {r.isValue && r.edge != null && (
                  <span className="chip text-[10px] bg-emerald-100 text-emerald-800">📈 +{Math.round(r.edge * 100)}%</span>
                )}
                {r.cote != null && <span className="text-xs text-muted">{r.cote.toFixed(1)}</span>}
                <ScorePill score={r.score} />
              </span>
            </RaceLine>
          </li>
        ))}
      </ul>
      <p className="px-4 py-2 text-xs text-muted border-t border-line">
        Classés par confiance, bonus si le cheval est aussi <b>sous-coté</b> (value). C'est la sélection à regarder en priorité.
      </p>
    </div>
  )
}

function CoupsSurs({ rows, date }) {
  const open = useOpen(date)
  return (
    <div className="card overflow-hidden">
      <div className="banner-green px-4 py-2.5 flex items-baseline gap-2">
        <span className="heading text-lg font-semibold">🎯 Coups sûrs</span>
        <span className="text-white/70 text-xs">· {rows.length} sélection(s)</span>
      </div>
      <ul className="divide-y divide-line">
        {rows.map((r) => (
          <li key={`${r.reunion}-${r.course}`}>
            <RaceLine row={r} onClick={() => open(r)}>
              <span className="flex items-center gap-2 shrink-0">
                {r.cote != null && <span className="text-xs text-muted">{r.cote.toFixed(1)}</span>}
                {r.ecartSecond != null && r.ecartSecond >= 8 && <Badge className="bg-green-soft text-green-deep">net</Badge>}
                <ScorePill score={r.score} />
              </span>
            </RaceLine>
          </li>
        ))}
      </ul>
    </div>
  )
}

function ValueBets({ rows, date }) {
  const open = useOpen(date)
  return (
    <div className="card overflow-hidden">
      <div className="banner-green px-4 py-2.5 flex items-baseline gap-2">
        <span className="heading text-lg font-semibold">💎 Value bets</span>
        <span className="text-white/70 text-xs">· sous-cotés selon l'algo</span>
      </div>
      <ul className="divide-y divide-line">
        {rows.map((r) => (
          <li key={`${r.reunion}-${r.course}-${r.num}`}>
            <RaceLine row={r} onClick={() => open(r)}>
              <span className="flex items-center gap-2 shrink-0 text-right">
                <span className="text-xs text-muted">
                  cote <span className="font-semibold text-ink">{r.cote.toFixed(1)}</span>
                </span>
                <span className="gold-text text-sm font-semibold w-12">+{Math.round(r.edge * 100)}%</span>
                <ScorePill score={r.score} />
              </span>
            </RaceLine>
          </li>
        ))}
      </ul>
      <p className="px-4 py-2 text-xs text-muted border-t border-line">
        « edge » = écart entre la probabilité estimée par l'algo et celle de la cote PMU. Plus c'est haut, plus le cheval est jugé sous-coté.
      </p>
    </div>
  )
}

function QuinteCard({ q, date }) {
  const open = useOpen(date)
  return (
    <div className="card overflow-hidden border-gold/50">
      <button onClick={() => open(q)} className="w-full bg-gold-soft px-4 py-3 text-left hover:brightness-105 transition">
        <div className="flex items-baseline gap-2">
          <span className="heading text-lg font-semibold text-green-deep">➕ Quinté+ du jour</span>
          <span className="text-xs text-muted ml-auto">{q.heureDepart ? hhmm(q.heureDepart) : ''}</span>
        </div>
        <div className="text-sm text-ink mt-0.5">R{q.reunion}C{q.course} · {q.hippodrome} — {q.libelle}</div>
      </button>
      {q.base?.length > 0 && (
        <ul className="divide-y divide-line">
          {q.base.map((p, i) => (
            <li key={p.num} className="flex items-center gap-3 px-4 py-2.5">
              <span className="heading text-muted w-6 text-center">{i + 1}</span>
              <span className="font-semibold text-sm flex-1 truncate">N°{p.num} {p.nom}</span>
              {p.cote != null && <span className="text-xs text-muted">{p.cote.toFixed(1)}</span>}
              <ScorePill score={p.score} />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function FamilySummary({ parFamille = {}, nbCourses }) {
  const entries = Object.entries(parFamille).filter(([, n]) => n > 0)
  if (!entries.length) return null
  return (
    <div className="flex flex-wrap gap-2 text-xs text-muted">
      <span className="chip bg-page border border-line">{nbCourses} course(s) analysée(s)</span>
      {entries.map(([fam, n]) => (
        <span key={fam} className="chip bg-page border border-line">{FAMILY_ICON[fam] || '🏇'} {fam} · {n}</span>
      ))}
    </div>
  )
}

// Opt-in notifications « Top 3 du jour ». Discret quand déjà activé / non
// supporté ; bouton d'activation sinon, + envoi d'un test une fois abonné.
function NotificationToggle() {
  const [status, setStatus] = useState(null) // { supported, permission, subscribed }
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)
  const [err, setErr] = useState(null)

  useEffect(() => {
    if (!isSupported()) { setStatus({ supported: false }); return }
    getStatus().then(setStatus).catch(() => setStatus({ supported: false }))
  }, [])

  if (!status) return null
  // Sur navigateur non compatible (ex. iPhone hors PWA installée) : conseil discret.
  if (!status.supported) {
    return (
      <p className="text-xs text-muted px-1">
        🔔 Pour recevoir le « Top 3 du matin », ajoute l'app à l'écran d'accueil puis rouvre-la depuis l'icône.
      </p>
    )
  }

  const run = (fn, ok) => async () => {
    setBusy(true); setErr(null); setMsg(null)
    try { await fn(); setStatus(await getStatus()); if (ok) setMsg(ok) }
    catch (e) { setErr(e.message) }
    finally { setBusy(false) }
  }

  return (
    <div className="card px-4 py-3 flex flex-wrap items-center gap-3">
      <span className="text-sm flex-1 min-w-[12rem]">
        🔔 <b>Notifications « Top 3 du jour »</b>
        <span className="block text-xs text-muted">
          {status.subscribed ? 'Activées sur cet appareil — un push chaque matin.' : 'Reçois le récap du matin directement sur ce téléphone.'}
        </span>
      </span>
      <div className="flex items-center gap-2">
        {status.subscribed ? (
          <>
            <button onClick={run(sendTest, 'Test envoyé !')} disabled={busy}
              className="rounded-full px-3 py-1.5 text-sm font-medium bg-page border border-line hover:bg-green-soft disabled:opacity-50">
              Tester
            </button>
            <button onClick={run(disable)} disabled={busy}
              className="rounded-full px-3 py-1.5 text-sm font-medium text-muted hover:text-red-600 disabled:opacity-50">
              Désactiver
            </button>
          </>
        ) : (
          <button onClick={run(enable, 'Notifications activées ✅')} disabled={busy}
            className="rounded-full px-4 py-1.5 text-sm font-semibold bg-green text-white hover:brightness-110 disabled:opacity-50">
            {busy ? '…' : 'Activer'}
          </button>
        )}
      </div>
      {msg && <span className="w-full text-xs text-green-deep">{msg}</span>}
      {err && <span className="w-full text-xs text-red-600">{err}</span>}
    </div>
  )
}

function ScorePill({ score }) {
  if (score == null) return <span className="text-muted text-sm">n/c</span>
  const tone = score >= 75 ? 'bg-green text-white' : score >= 60 ? 'bg-green-soft text-green-deep' : 'bg-page text-muted border border-line'
  return <span className={`inline-flex items-center justify-center w-10 h-7 rounded-lg text-sm font-bold ${tone}`}>{score}</span>
}

function DayNav({ offset, setOffset }) {
  const label = (o) => (o === -1 ? 'Hier' : o === 0 ? "Auj." : o === 1 ? 'Demain' : `+${o}j`)
  return (
    <div className="flex gap-1.5">
      {[-1, 0, 1, 2].map((o) => (
        <button
          key={o}
          onClick={() => setOffset(o)}
          className={`rounded-full px-3 py-1.5 text-sm font-medium transition ${
            o === offset ? 'bg-green text-white' : 'bg-page text-muted border border-line hover:bg-green-soft'
          }`}
        >
          {label(o)}
        </button>
      ))}
    </div>
  )
}
