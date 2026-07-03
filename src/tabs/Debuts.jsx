// Onglet « Débuts à fort potentiel » : le radar des INÉDITS du jour classés par
// potentiel GÉNÉTIQUE. Là où le marché est le plus aveugle (aucune ligne de
// courses), on combine les signaux d'élevage déjà produits par l'analyse et le
// cache — lignée (origines), nicking (croisement père × père de mère), souche
// maternelle (black-type) et « étalon du moment » — en une note composite, plus la
// pastille « écurie qui lance bien » (réussite de l'entraîneur avec ses débutants,
// index PMU). 100 % données réelles, servi par /api/platia/debuts (cache serveur).
import { useEffect, useMemo, useState } from 'react'
import { getDebuts } from '../services/platia.js'
import { trainerDebutFor } from '../services/history.js'
import { debutVerdict } from '../services/stats.js'
import { localISO, isoToPmu } from '../utils/dates.js'
import { useApp } from '../components/AppContext.jsx'
import { Spinner, EmptyState, ErrorBanner, HorseName, FollowStar, Badge } from '../components/ui.jsx'

const dISO = (offset) => localISO(offset)
const frLong = (iso) => {
  try { return new Date(iso + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }) }
  catch { return iso }
}

// Couleur d'un score 0-100 (potentiel + axes) : vert soutenu → ambre → gris.
const scoreCls = (s) =>
  s == null ? 'bg-page text-muted'
    : s >= 75 ? 'bg-green text-white'
      : s >= 55 ? 'bg-green-soft text-green'
        : s >= 40 ? 'bg-amber-100 text-amber-800'
          : 'bg-page text-muted'

export default function Debuts() {
  const { openHorse } = useApp()
  const [offset, setOffset] = useState(0)
  const iso = useMemo(() => dISO(offset), [offset])

  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let dead = false
    setData(null); setError(null); setLoading(true)
    getDebuts(iso)
      .then((d) => !dead && setData(d))
      .catch((e) => !dead && setError(e.message || String(e)))
      .finally(() => !dead && setLoading(false))
    return () => { dead = true }
  }, [iso])

  const debuts = data?.debuts || []

  return (
    <div className="space-y-4">
      <div>
        <h2 className="heading text-lg text-green-deep">🌱 Débuts à fort potentiel</h2>
        <p className="text-sm text-muted mt-1">
          Les <b>inédits du jour</b> classés par <b>potentiel génétique</b> — on croise la <b>lignée</b> (origines), le{' '}
          <b>nicking</b> (croisement père × père de mère), la <b>souche maternelle</b> (black-type de la mère) et l'
          <b>étalon du moment</b>. C'est là où le marché a le moins de repères et où l'élevage parle le plus fort.
        </p>
      </div>

      <DayNav offset={offset} setOffset={setOffset} disabled={loading} />

      {error && <ErrorBanner message={error} />}
      {loading && <Spinner label="Chargement des inédits…" />}

      {!loading && !error && (
        <>
          <div className="card p-4">
            <div className="flex items-center gap-3 flex-wrap">
              <span className="heading text-green-deep capitalize">{frLong(iso)}</span>
              {debuts.length > 0 ? (
                <span className="text-sm text-muted">
                  {debuts.length} inédit(s) avec signal génétique · {data.courses} course(s)
                  {data.juges > 0 ? ` · ${data.juges} déjà jugé(s)` : ''}
                </span>
              ) : (
                <span className="text-sm text-muted">aucun inédit analysé ce jour</span>
              )}
            </div>
          </div>

          {debuts.length === 0 && (
            <EmptyState
              icon="🌱"
              title="Aucun inédit à fort potentiel ce jour-là"
              hint="Le radar s'alimente des courses d'inédits analysées (algo « inédits ») : lance/planifie les analyses de plat, ou choisis une autre journée."
            />
          )}

          {debuts.map((d, i) => (
            <DebutCard key={`${d.reunion}c${d.course}-${d.numPmu}`} d={d} rank={i + 1} iso={iso} openHorse={openHorse} />
          ))}
        </>
      )}

      <p className="text-xs text-muted">
        🌱 <b>Potentiel génétique</b> = note composite pondérée des signaux d'élevage disponibles (lignée 40 %, nicking
        25 %, souche 20 %, étalon du moment 15 %), renormalisée sur les axes présents. Un inédit sans nicking noté n'est
        pas pénalisé. Le rang d'arrivée (si la course est jugée) valide le signal après coup. Données : analyses IA +
        caches d'élevage, servies par le serveur — aucune donnée inventée.
      </p>
    </div>
  )
}

function DayNav({ offset, setOffset, disabled }) {
  const labels = { 0: "Aujourd'hui", '-1': 'Hier', '-2': 'Avant-hier' }
  const shortFr = (o) => {
    try { return new Date(dISO(o) + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'short', day: '2-digit', month: '2-digit' }) }
    catch { return dISO(o) }
  }
  return (
    <div className="flex flex-wrap gap-1.5">
      {[0, -1, -2, -3, -4, -5, -6, -7].map((o) => (
        <button
          key={o}
          onClick={() => setOffset(o)}
          disabled={disabled}
          className={`chip transition disabled:opacity-50 ${o === offset ? 'bg-green text-white font-semibold' : 'border border-line hover:bg-green-soft/50'}`}
        >
          {labels[o] || shortFr(o).replace(/^\w/, (m) => m.toUpperCase())}
        </button>
      ))}
    </div>
  )
}

// Barre d'un axe génétique (score 0-100) ou « — » si le signal manque pour ce cheval.
function AxisBar({ label, axe, title }) {
  const s = axe?.score ?? null
  return (
    <div className="flex items-center gap-2" title={title}>
      <span className="w-16 shrink-0 text-[11px] text-muted">{label}</span>
      <div className="h-2 flex-1 rounded-full bg-page overflow-hidden">
        {s != null && <div className="h-full bg-green" style={{ width: `${s}%` }} />}
      </div>
      <span className={`w-9 shrink-0 text-right text-[11px] font-semibold ${s == null ? 'text-muted' : 'text-green-deep'}`}>
        {s == null ? '—' : s}
      </span>
    </div>
  )
}

function DebutCard({ d, rank, iso, openHorse }) {
  // « Écurie qui lance bien » : réussite de l'entraîneur avec ses débutants (index
  // PMU, 1 seul appel réseau caché et mémorisé côté service).
  const [debut, setDebut] = useState(null)
  useEffect(() => {
    if (!d.entraineur || d.entraineur === '—') { setDebut(null); return }
    let dead = false
    trainerDebutFor(d.entraineur).then((s) => { if (!dead) setDebut(debutVerdict(s)) })
    return () => { dead = true }
  }, [d.entraineur])

  const perfCtx = { pmuDate: isoToPmu(iso), R: d.reunion, C: d.course }
  const nick = d.axes.nick
  const souche = d.axes.souche
  const lignee = d.axes.lignee
  return (
    <div className="card p-3 sm:p-4">
      <div className="flex items-start gap-3">
        <div className="flex flex-col items-center gap-1 pt-0.5">
          <span className="text-xs text-muted">#{rank}</span>
          <span className={`inline-flex h-11 w-11 items-center justify-center rounded-xl text-base font-bold ${scoreCls(d.potentiel)}`}>
            {d.potentiel}
          </span>
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="num-badge">{d.numPmu}</span>
            <FollowStar nom={d.nom} />
            <HorseName nom={d.nom} onClick={() => openHorse(d.nom, { perfCtx })} />
            <span className="text-xs text-muted">R{d.reunion}C{d.course} · {d.hippodrome}</span>
            {d.distance ? <span className="text-xs text-muted">· {d.distance} m</span> : null}
            {debut && (
              <Badge
                className={debut.strong ? 'bg-green text-white' : 'bg-green-soft text-green'}
                title={`Écurie qui lance bien : ${Math.round(debut.place * 100)} % placés et ${Math.round(debut.win * 100)} % gagnants sur ${debut.debuts} premières sorties (index PMU).`}
              >
                🚀 écurie qui lance {debut.strong ? 'très ' : ''}bien
              </Badge>
            )}
            {d.juge && (
              <Badge
                className={d.rang === 1 ? 'bg-gold text-ink' : d.rang <= 3 ? 'bg-green-soft text-green' : 'bg-rose-100 text-rose-700'}
                title="Résultat réel — validation du signal après coup"
              >
                arrivé {d.rang === 1 ? '1er' : `${d.rang}e`}
              </Badge>
            )}
          </div>

          <div className="mt-1 text-xs text-muted">
            {d.pere && <>père <b className="text-ink">{d.pere}</b></>}
            {d.mere && <> · mère <b className="text-ink">{d.mere}</b></>}
            {d.pereMere && <> <span className="opacity-70">(par {d.pereMere})</span></>}
          </div>

          <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
            <AxisBar label="Lignée" axe={d.axes.lignee} title={lignee?.detail || 'Note des origines (père/père de mère)'} />
            <AxisBar label="Nicking" axe={d.axes.nick} title={nick?.resume || (nick ? `Croisement noté ${nick.note}/5` : 'Croisement pas encore noté')} />
            <AxisBar label="Souche" axe={d.axes.souche} title={souche?.resume || (souche ? `Black-type mère ${souche.blackType}/5` : 'Souche maternelle pas encore notée')} />
            <AxisBar label="Étalon" axe={d.axes.etalon} title={d.axes.etalon ? `Étalon du moment : ${Math.round((d.axes.etalon.top3Rate ?? 0) * 100)} % top-3 sur ${d.axes.etalon.partants} produits analysés` : 'Père pas encore assez représenté dans les analyses'} />
          </div>

          {lignee?.detail && (
            <p className="mt-2 text-[11px] leading-relaxed text-muted line-clamp-3">{lignee.detail}</p>
          )}
        </div>
      </div>
    </div>
  )
}
