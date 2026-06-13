// Fiche jockey / entraîneur : stats 12 mois Geny + ventilation des 100
// dernières participations réelles par hippodrome, distance, terrain, poids.
// Source unique : geny.com (sans compte). Période couverte affichée honnêtement.
import { useEffect, useMemo, useState } from 'react'
import { genyFiche, genyJockeyListes } from '../services/external.js'
import { resolveCandidates, pastRides, perfBreakdown, perfWindow, terrainLabel } from '../services/persons.js'
import { useApp } from './AppContext.jsx'
import { Section, Spinner, EmptyState, Badge, PosBadge } from './ui.jsx'
import DeepHistory from './DeepHistory.jsx'
import PersonStatsTable from './PersonStatsTable.jsx'

const dShort = (iso) => (iso ? new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '—')

const KIND_LABEL = { jockey: 'Jockey', entraineur: 'Entraîneur' }

export default function PersonSheet({ personKind, nom, genyId }) {
  const { pop, openPerson } = useApp()
  const [resolved, setResolved] = useState(genyId ? { id: genyId, nom } : null)
  const [fiche, setFiche] = useState(null)
  const [listes, setListes] = useState(null)
  const [failed, setFailed] = useState(null)
  const [showStats, setShowStats] = useState(false)

  useEffect(() => {
    let dead = false
    setFiche(null)
    setFailed(null)
    async function load() {
      // Candidats Geny (nom de famille validé). Geny héberge des doublons dont
      // des fiches VIDES (0 course) : on essaie les candidats et on garde celle
      // qui a réellement des données ; sinon la 1re disponible (état honnête).
      const candidates = genyId ? [{ id: genyId, nom }] : await resolveCandidates(personKind, nom)
      if (dead) return
      if (!candidates.length) { setFailed(`« ${nom} » introuvable dans l'annuaire Geny.`); return }
      let chosen = null
      for (const c of candidates.slice(0, 3)) {
        const f = await genyFiche(personKind, c.id)
        if (dead) return
        if (!f?.available) continue
        if (!chosen) chosen = { person: c, fiche: f } // repli : 1re fiche dispo
        const hasData = (f.statistiques?.all?.courses || 0) > 0 || (f.performances?.length || 0) > 0
        if (hasData) { chosen = { person: c, fiche: f }; break }
      }
      if (!chosen) { setFailed(`Fiche Geny indisponible pour « ${nom} ».`); return }
      setResolved(chosen.person)
      setFiche(chosen.fiche)
      if (personKind === 'jockey') {
        genyJockeyListes(chosen.person.id).then((l) => !dead && l.available && setListes(l))
      }
    }
    load().catch((e) => !dead && setFailed(String(e.message || e)))
    return () => { dead = true }
  }, [personKind, nom, genyId]) // eslint-disable-line react-hooks/exhaustive-deps

  const rides = useMemo(() => pastRides(fiche?.performances), [fiche])
  const period = useMemo(() => perfWindow(fiche?.performances), [fiche])
  const displayName = fiche?.identity?.nom || resolved?.nom || nom

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3 flex-wrap">
        <button onClick={pop} className="btn-ghost text-sm">← Retour</button>
        <button
          onClick={() => setShowStats((v) => !v)}
          className={`text-sm ${showStats ? 'btn-green' : 'btn-gold'}`}
          aria-pressed={showStats}
        >
          📊 {showStats ? 'Masquer les statistiques' : 'Statistiques par hippodrome'}
        </button>
        {fiche && <Badge className="bg-green-soft text-green">✓ Données réelles geny.com</Badge>}
      </div>

      {showStats && <PersonStatsTable kind={personKind} name={nom} />}

      <div className="card overflow-hidden">
        <div className="banner-green px-4 py-4">
          <div className="heading text-2xl font-semibold">
            {personKind === 'jockey' ? '🏇' : '🎓'} {displayName}
          </div>
          <div className="text-white/80 text-sm mt-0.5">{KIND_LABEL[personKind]}</div>
        </div>
        {!fiche && !failed && <Spinner label="Fiche Geny…" />}
        {failed && (
          <div className="p-4">
            <EmptyState icon="📡" title="Fiche indisponible" hint={`${failed} Aucune donnée simulée n'est affichée.`} />
          </div>
        )}
        {fiche?.statistiques && (
          <div className="p-4 grid sm:grid-cols-2 gap-4">
            <StatBlock title="Toutes courses PMU — 12 derniers mois" s={fiche.statistiques.all} />
            <StatBlock title="Quinté+ / Top 5 — 12 derniers mois" s={fiche.statistiques.top5} />
          </div>
        )}
      </div>

      <DeepHistory kind={personKind} name={nom} />

      {fiche?.performances?.length > 0 && (
        <BreakdownSection rides={rides} period={period} personKind={personKind} />
      )}

      {fiche && rides.length > 0 && <RecentRides rides={rides} personKind={personKind} />}

      {listes?.partants?.length > 0 && <NextRides partants={listes.partants} />}

      {listes && (listes.chevaux?.length || listes.entraineurs?.length) > 0 && (
        <AssociatesSection listes={listes} openPerson={openPerson} />
      )}
    </div>
  )
}

function StatBlock({ title, s }) {
  if (!s || !s.courses) return (
    <div className="rounded-lg border border-line p-3">
      <h4 className="text-xs font-semibold text-muted uppercase mb-2">{title}</h4>
      <div className="text-sm text-muted">Aucune course sur la période.</div>
    </div>
  )
  return (
    <div className="rounded-lg border border-line p-3">
      <h4 className="text-xs font-semibold text-muted uppercase mb-2">{title}</h4>
      <div className="grid grid-cols-3 gap-2 text-center mb-2">
        <Kpi label="Courses" value={s.courses} />
        <Kpi label="Victoires" value={`${s.victoires} (${s.reussiteGagne}%)`} gold />
        <Kpi label="Places top 3" value={`${s.places3} (${s.reussitePlace3}%)`} />
      </div>
      <dl className="text-xs text-muted space-y-0.5">
        {s.ecartGagnant != null && <div>Écart gagnant actuel : <b className="text-ink">{s.ecartGagnant}</b></div>}
        {s.rapportMoyenGagnant != null && <div>Rapport moyen gagnant : <b className="text-ink">{s.rapportMoyenGagnant} €</b></div>}
        {s.rapportMoyenPlace != null && <div>Rapport moyen placé : <b className="text-ink">{s.rapportMoyenPlace} €</b></div>}
        {s.musique && <div>Musique : <span className="font-mono text-ink">{s.musique}</span></div>}
      </dl>
    </div>
  )
}

function Kpi({ label, value, gold }) {
  return (
    <div className="rounded bg-page px-1 py-1.5">
      <div className={`font-bold ${gold ? 'gold-text' : 'text-green-deep'}`}>{value}</div>
      <div className="text-[10px] text-muted uppercase">{label}</div>
    </div>
  )
}

// --- Ventilations (style « réussite par … ») ------------------------------------

const DIMS = [
  ['hippodrome', 'Hippodrome'],
  ['distance', 'Distance'],
  ['terrain', 'Terrain'],
  ['poids', 'Poids'],
]

function BreakdownSection({ rides, period, personKind }) {
  const [dim, setDim] = useState('hippodrome')
  const rows = useMemo(() => perfBreakdown(rides, dim), [rides, dim])
  // Le poids n'a de sens que pour un jockey en galop ; masqué si non renseigné.
  const dims = DIMS.filter(([d]) => (d !== 'poids' || personKind === 'jockey') &&
    (d === dim || perfBreakdown(rides, d).length > 0))

  return (
    <Section
      title="📊 Réussite détaillée"
      right={period && (
        <Badge className="bg-page text-muted" title="Profondeur maximale publiée par Geny sans compte">
          {period.n} dernières courses · {dShort(period.from)} → {dShort(period.to)}
        </Badge>
      )}
    >
      <div className="flex items-center gap-1.5 flex-wrap mb-3">
        <span className="text-xs text-muted">Réussite par :</span>
        {dims.map(([d, label]) => (
          <button
            key={d}
            onClick={() => setDim(d)}
            className={`chip ${dim === d ? 'bg-green text-white' : 'bg-page text-muted hover:bg-green-soft'}`}
          >
            {label}
          </button>
        ))}
      </div>
      {!rows.length && <EmptyState icon="📭" title="Pas de donnée pour cette dimension" />}
      {rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="th">{DIMS.find(([d]) => d === dim)[1]}</th>
                <th className="th">Cour.</th>
                <th className="th">Victoires</th>
                <th className="th">Places top 3</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.label}>
                  <td className="td text-sm font-semibold">{r.label}</td>
                  <td className="td text-sm">{r.courses}</td>
                  <PctCell n={r.victoires} pct={r.pctV} good={10} />
                  <PctCell n={r.places3} pct={r.pctP} good={30} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  )
}

// Cellule colorée façon tableaux de réussite : rouge 0 %, jaune sous le seuil,
// vert au-dessus.
function PctCell({ n, pct, good }) {
  const cls = pct === 0 ? 'bg-rose-50 text-rose-700' : pct < good ? 'bg-gold-soft text-gold-deep' : 'bg-green-soft text-green'
  return <td className="td"><span className={`chip text-xs ${cls}`}>{n} ({pct}%)</span></td>
}

// --- Dernières participations ----------------------------------------------------

function RecentRides({ rides, personKind }) {
  const [showAll, setShowAll] = useState(false)
  const shown = showAll ? rides : rides.slice(0, 12)
  return (
    <Section
      title={personKind === 'jockey' ? '🏁 Dernières montes' : '🏁 Derniers partants'}
      right={rides.length > 12 && (
        <button className="btn-ghost text-xs" onClick={() => setShowAll(!showAll)}>
          {showAll ? 'Réduire' : `Tout afficher (${rides.length})`}
        </button>
      )}
    >
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr>
              <th className="th">Date</th><th className="th">Hippodrome</th><th className="th">Cheval</th>
              <th className="th hidden sm:table-cell">Dist.</th>
              <th className="th hidden md:table-cell">Terrain</th>
              {personKind === 'jockey' && <th className="th hidden md:table-cell">Poids</th>}
              <th className="th">Rang</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r, i) => (
              <tr key={`${r.date}-${r.cheval}-${i}`} className="hover:bg-green-soft/40">
                <td className="td text-xs text-muted">{dShort(r.date)}</td>
                <td className="td text-sm">{r.hippodrome}{r.quinte ? ' 🟡' : ''}</td>
                <td className="td text-sm font-semibold">{r.cheval}</td>
                <td className="td hidden sm:table-cell text-sm">{r.distance ? `${r.distance} m` : '—'}</td>
                <td className="td hidden md:table-cell text-sm text-muted">{terrainLabel(r.terrain) || '—'}</td>
                {personKind === 'jockey' && (
                  <td className="td hidden md:table-cell text-sm">{r.poids ? `${r.poids} kg` : '—'}</td>
                )}
                <td className="td"><PosBadge pos={r.rang} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  )
}

function NextRides({ partants }) {
  return (
    <Section title="📅 Prochaines montes">
      <ul className="space-y-1">
        {partants.map((p, i) => (
          <li key={i} className="flex items-center gap-2 text-sm rounded px-2 py-1 hover:bg-page">
            <span className="text-xs text-muted w-28">{p.dateParticipation}</span>
            <span className="font-semibold">{p.nomCheval}</span>
            <span className="flex-1 truncate text-muted">{p.nomReunion} · {p.nomCourse}</span>
            <span className="text-xs text-muted hidden sm:inline">{p.nomPersonne}</span>
          </li>
        ))}
      </ul>
    </Section>
  )
}

// --- Chevaux montés & entraîneurs associés (12 mois, flux Geny) -------------------

function AssociatesSection({ listes, openPerson }) {
  const topChevaux = (listes.chevaux || []).slice().sort((a, b) => b.victoires - a.victoires || b.courses - a.courses).slice(0, 10)
  const topEntr = (listes.entraineurs || []).slice().sort((a, b) => b.courses - a.courses).slice(0, 10)
  return (
    <div className="grid lg:grid-cols-2 gap-4 items-start">
      <Section title="🐎 Chevaux les plus performants (12 mois)">
        <AssocTable rows={topChevaux} nameKey="nomCheval" />
      </Section>
      <Section title="🤝 Entraîneurs associés (12 mois)">
        <AssocTable
          rows={topEntr}
          nameKey="entraineur"
          onName={(r) => r.idEntraineur && openPerson('entraineur', r.entraineurURL || r.entraineur, r.idEntraineur)}
        />
      </Section>
    </div>
  )
}

function AssocTable({ rows, nameKey, onName }) {
  if (!rows.length) return <EmptyState icon="📭" title="Aucune donnée sur 12 mois" />
  return (
    <table className="w-full">
      <thead>
        <tr><th className="th">Nom</th><th className="th">Cour.</th><th className="th">Vict.</th><th className="th">Places</th></tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i} className="hover:bg-green-soft/40">
            <td className="td text-sm">
              {onName ? (
                <button className="font-semibold hover:text-green hover:underline text-left" onClick={() => onName(r)}>
                  {r[nameKey]}
                </button>
              ) : (
                <span className="font-semibold">{r[nameKey]}</span>
              )}
            </td>
            <td className="td text-sm">{r.courses}</td>
            <td className="td text-sm">{r.victoires} <span className="text-xs text-muted">({r.reussiteVictoires})</span></td>
            <td className="td text-sm">{r.places} <span className="text-xs text-muted">({r.reussitePlaces})</span></td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
