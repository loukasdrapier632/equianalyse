// Onglet Data : statistiques GLOBALES de l'index PMU (classements de saison, top
// chevaux & tendances, stats par hippodrome) + cordes TurfData. Les analyses « par
// course » (score IA, ELO turf.bzh, prono) vivent désormais dans l'onglet Analyse IA.
// Jamais de données inventées.
import { useEffect, useState } from 'react'
import { pct } from '../utils/format.js'
import { Section, Spinner, EmptyState, Badge } from '../components/ui.jsx'
import { Bars } from '../components/charts.jsx'
import { useApp } from '../components/AppContext.jsx'
import { CordesExplorer } from '../components/CordesPanel.jsx'
import { listHippodromes, hippodromeDeepStats, historyConfigured, indexTrends, seasonStats, jockeyTrainerCombos, sireTerrainStats, sireDistanceStats, damTerrainStats, damDistanceStats } from '../services/history.js'

export default function Data() {
  return (
    <div className="space-y-4">
      <div className="card p-4">
        <h2 className="heading text-lg text-green-deep mb-1">📊 Statistiques</h2>
        <p className="text-xs text-muted">Classements & tendances sur tout l'historique indexé PMU, et stats de piste. 100 % données réelles.</p>
      </div>
      <GlobalStats />
      <JockeyTrainerCombos />
      <SireTerrainStats />
      <SireDistanceStats />
      <DamTerrainStats />
      <DamDistanceStats />
      <HippodromeDeepStats />
      <CordesExplorer />
    </div>
  )
}

// --- Élevage × terrain (index PMU complet) ------------------------------------
// Performance des étalons par famille de terrain (galop) : « les fils de X aiment-ils
// le lourd ? ». Via la RPC sire_terrain_stats. Le terrain n'existe qu'au galop.
const TERRAINS = [['', 'Tous terrains'], ['lourd', 'Lourd / très souple'], ['souple', 'Souple'], ['bon', 'Bon / léger'], ['psf', 'PSF']]
// Discipline (galop uniquement, car le terrain n'existe pas au trot).
const SIRE_DISC = [['', 'Plat + obstacle'], ['plat', 'Plat'], ['obstacle', 'Obstacle']]

function SireTerrainStats() {
  const [data, setData] = useState(null)
  const [fam, setFam] = useState('')
  const [disc, setDisc] = useState('')

  useEffect(() => { setData(null); sireTerrainStats(30, disc || null).then(setData) }, [disc])

  if (!historyConfigured()) return null
  const setupNeeded = data && !data.available && data.needsSetup

  // Lignes : filtrées + triées selon la famille choisie (sur le rendement de podium
  // de cette famille, avec un minimum de sorties), sinon par victoires globales.
  const rows = (() => {
    if (!data?.available) return null
    const all = data.rows || []
    if (!fam) return all.slice(0, 30)
    return all
      .map((r) => ({ ...r, f: r.terrains?.[fam] }))
      .filter((r) => r.f && r.f.runs >= 8)
      .map((r) => ({ ...r, fTaux: r.f.podiums / r.f.runs }))
      .sort((a, b) => b.fTaux - a.fTaux || b.f.runs - a.f.runs)
      .slice(0, 30)
  })()

  const controls = (
    <div className="flex gap-2">
      <select className="input-sm" value={disc} onChange={(e) => setDisc(e.target.value)}>
        {SIRE_DISC.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      {data?.available && (
        <select className="input-sm" value={fam} onChange={(e) => setFam(e.target.value)}>
          {TERRAINS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      )}
    </div>
  )

  return (
    <Section title="🧬 Élevage × terrain — étalons" right={controls}>
      <p className="text-xs text-muted mb-3">
        Rendement des étalons selon l'état du terrain (galop uniquement), sur tout l'index PMU. Choisis un terrain pour
        voir « les fils de quels pères s'y plaisent ». 100 % données réelles.
      </p>
      {setupNeeded ? (
        <EmptyState icon="🛠️" title="Index à préparer" hint="Exécute supabase_sire_stats.sql dans Supabase, puis relance l'indexeur (le terrain et le père doivent être crawlés)." />
      ) : !data ? (
        <Spinner label="Agrégation des étalons…" />
      ) : !rows?.length ? (
        <EmptyState icon="📡" title="Pas de données élevage/terrain" hint="Relance l'indexeur (re-crawl) pour peupler les colonnes père & terrain : node --env-file=.env server/indexer.mjs --days 365." />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="th">Étalon</th>
                <th className="th">Courses</th>
                <th className="th">% victoire</th>
                <th className="th hidden sm:table-cell">Podiums</th>
                {fam && <th className="th">Sur ce terrain</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.pere} className="hover:bg-green-soft/40">
                  <td className="td font-semibold">{r.pere}</td>
                  <td className="td text-sm text-muted">{r.runs}</td>
                  <td className="td text-sm gold-text font-semibold">{pct(r.taux)}</td>
                  <td className="td hidden sm:table-cell text-sm text-muted">{r.podiums}</td>
                  {fam && (
                    <td className="td text-sm">
                      <span className="font-semibold text-green">{pct(r.f.podiums / r.f.runs)} placé</span>
                      <span className="text-muted"> · {r.f.runs} crs ({r.f.wins} V.)</span>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  )
}

// --- Aptitude distance × étalon (index PMU complet) ---------------------------
// « Les fils de quel étalon tiennent-ils la distance / sont-ils des sprinters ? »
// Via la RPC sire_distance_stats. Disponible toutes disciplines (la distance existe
// au plat, à l'obstacle ET au trot) — aucun re-crawl requis.
const DIST_BUCKETS = [
  ['', 'Toutes distances'],
  ['sprint', 'Sprint (< 1600 m)'],
  ['mile', 'Mile (1600-2000 m)'],
  ['inter', 'Intermédiaire (2000-2400 m)'],
  ['long', 'Tenue (2400-3000 m)'],
  ['stayer', 'Stayer (≥ 3000 m)'],
]
const DIST_DISC = [['', 'Toutes disciplines'], ['plat', 'Plat'], ['obstacle', 'Obstacle'], ['trot', 'Trot']]

function SireDistanceStats() {
  const [data, setData] = useState(null)
  const [bucket, setBucket] = useState('')
  const [disc, setDisc] = useState('')

  useEffect(() => { setData(null); sireDistanceStats(30, disc || null).then(setData) }, [disc])

  if (!historyConfigured()) return null
  const setupNeeded = data && !data.available && data.needsSetup

  const rows = (() => {
    if (!data?.available) return null
    const all = data.rows || []
    if (!bucket) return all.slice(0, 30)
    return all
      .map((r) => ({ ...r, b: r.distances?.[bucket] }))
      .filter((r) => r.b && r.b.runs >= 8)
      .map((r) => ({ ...r, bTaux: r.b.podiums / r.b.runs }))
      .sort((a, b) => b.bTaux - a.bTaux || b.b.runs - a.b.runs)
      .slice(0, 30)
  })()

  const controls = (
    <div className="flex gap-2">
      <select className="input-sm" value={disc} onChange={(e) => setDisc(e.target.value)}>
        {DIST_DISC.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      {data?.available && (
        <select className="input-sm" value={bucket} onChange={(e) => setBucket(e.target.value)}>
          {DIST_BUCKETS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      )}
    </div>
  )

  return (
    <Section title="📏 Aptitude distance — étalons" right={controls}>
      <p className="text-xs text-muted mb-3">
        Rendement des étalons selon la distance, sur tout l'index PMU. Choisis une tranche pour voir « les fils de quels
        pères s'y plaisent » (sprinters vs tenants de la distance). 100 % données réelles.
      </p>
      {setupNeeded ? (
        <EmptyState icon="🛠️" title="Index à préparer" hint="Exécute supabase_sire_distance_stats.sql dans Supabase (aucun re-crawl nécessaire : la distance est déjà indexée)." />
      ) : !data ? (
        <Spinner label="Agrégation des étalons…" />
      ) : !rows?.length ? (
        <EmptyState icon="📡" title="Pas de données" hint="L'index PMU doit être alimenté (le père est crawlé) : node --env-file=.env server/indexer.mjs --days 365." />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="th">Étalon</th>
                <th className="th">Courses</th>
                <th className="th">% victoire</th>
                <th className="th hidden sm:table-cell">Podiums</th>
                {bucket && <th className="th">Sur cette distance</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.pere} className="hover:bg-green-soft/40">
                  <td className="td font-semibold">{r.pere}</td>
                  <td className="td text-sm text-muted">{r.runs}</td>
                  <td className="td text-sm gold-text font-semibold">{pct(r.taux)}</td>
                  <td className="td hidden sm:table-cell text-sm text-muted">{r.podiums}</td>
                  {bucket && (
                    <td className="td text-sm">
                      <span className="font-semibold text-green">{pct(r.b.podiums / r.b.runs)} placé</span>
                      <span className="text-muted"> · {r.b.runs} crs ({r.b.wins} V.)</span>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  )
}

// --- Élevage × terrain — poulinières (index PMU complet) ----------------------
// Pendant maternel de SireTerrainStats : « les produits de quelle jument aiment-ils
// le lourd ? ». Via la RPC dam_terrain_stats. Le terrain n'existe qu'au galop.
function DamTerrainStats() {
  const [data, setData] = useState(null)
  const [fam, setFam] = useState('')
  const [disc, setDisc] = useState('')

  useEffect(() => { setData(null); damTerrainStats(30, disc || null).then(setData) }, [disc])

  if (!historyConfigured()) return null
  const setupNeeded = data && !data.available && data.needsSetup

  const rows = (() => {
    if (!data?.available) return null
    const all = data.rows || []
    if (!fam) return all.slice(0, 30)
    return all
      .map((r) => ({ ...r, f: r.terrains?.[fam] }))
      .filter((r) => r.f && r.f.runs >= 8)
      .map((r) => ({ ...r, fTaux: r.f.podiums / r.f.runs }))
      .sort((a, b) => b.fTaux - a.fTaux || b.f.runs - a.f.runs)
      .slice(0, 30)
  })()

  const controls = (
    <div className="flex gap-2">
      <select className="input-sm" value={disc} onChange={(e) => setDisc(e.target.value)}>
        {SIRE_DISC.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      {data?.available && (
        <select className="input-sm" value={fam} onChange={(e) => setFam(e.target.value)}>
          {TERRAINS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      )}
    </div>
  )

  return (
    <Section title="🧬 Élevage × terrain — mères" right={controls}>
      <p className="text-xs text-muted mb-3">
        Rendement des poulinières selon l'état du terrain (galop uniquement), sur tout l'index PMU. Choisis un terrain
        pour voir « les produits de quelles mères s'y plaisent ». 100 % données réelles.
      </p>
      {setupNeeded ? (
        <EmptyState icon="🛠️" title="Index à préparer" hint="Exécute supabase_dam_stats.sql dans Supabase, puis relance l'indexeur (la mère et le terrain doivent être crawlés)." />
      ) : !data ? (
        <Spinner label="Agrégation des mères…" />
      ) : !rows?.length ? (
        <EmptyState icon="📡" title="Pas de données élevage/terrain" hint="Relance l'indexeur (re-crawl) pour peupler les colonnes mère & terrain : node --env-file=.env server/indexer.mjs --days 365." />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="th">Mère</th>
                <th className="th">Courses</th>
                <th className="th">% victoire</th>
                <th className="th hidden sm:table-cell">Podiums</th>
                {fam && <th className="th">Sur ce terrain</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.mere} className="hover:bg-green-soft/40">
                  <td className="td font-semibold">{r.mere}</td>
                  <td className="td text-sm text-muted">{r.runs}</td>
                  <td className="td text-sm gold-text font-semibold">{pct(r.taux)}</td>
                  <td className="td hidden sm:table-cell text-sm text-muted">{r.podiums}</td>
                  {fam && (
                    <td className="td text-sm">
                      <span className="font-semibold text-green">{pct(r.f.podiums / r.f.runs)} placé</span>
                      <span className="text-muted"> · {r.f.runs} crs ({r.f.wins} V.)</span>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  )
}

// --- Aptitude distance — poulinières (index PMU complet) ----------------------
// Pendant maternel de SireDistanceStats : « les produits de quelle jument tiennent-ils
// la distance / sont-ils des sprinters ? ». Via la RPC dam_distance_stats.
function DamDistanceStats() {
  const [data, setData] = useState(null)
  const [bucket, setBucket] = useState('')
  const [disc, setDisc] = useState('')

  useEffect(() => { setData(null); damDistanceStats(30, disc || null).then(setData) }, [disc])

  if (!historyConfigured()) return null
  const setupNeeded = data && !data.available && data.needsSetup

  const rows = (() => {
    if (!data?.available) return null
    const all = data.rows || []
    if (!bucket) return all.slice(0, 30)
    return all
      .map((r) => ({ ...r, b: r.distances?.[bucket] }))
      .filter((r) => r.b && r.b.runs >= 8)
      .map((r) => ({ ...r, bTaux: r.b.podiums / r.b.runs }))
      .sort((a, b) => b.bTaux - a.bTaux || b.b.runs - a.b.runs)
      .slice(0, 30)
  })()

  const controls = (
    <div className="flex gap-2">
      <select className="input-sm" value={disc} onChange={(e) => setDisc(e.target.value)}>
        {DIST_DISC.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      {data?.available && (
        <select className="input-sm" value={bucket} onChange={(e) => setBucket(e.target.value)}>
          {DIST_BUCKETS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      )}
    </div>
  )

  return (
    <Section title="📏 Aptitude distance — mères" right={controls}>
      <p className="text-xs text-muted mb-3">
        Rendement des poulinières selon la distance, sur tout l'index PMU. Choisis une tranche pour voir « les produits de
        quelles mères s'y plaisent » (sprinters vs tenants de la distance). 100 % données réelles.
      </p>
      {setupNeeded ? (
        <EmptyState icon="🛠️" title="Index à préparer" hint="Exécute supabase_dam_distance_stats.sql dans Supabase (un re-crawl peuplant la mère est requis)." />
      ) : !data ? (
        <Spinner label="Agrégation des mères…" />
      ) : !rows?.length ? (
        <EmptyState icon="📡" title="Pas de données" hint="L'index PMU doit être alimenté avec la mère (re-crawl) : node --env-file=.env server/indexer.mjs --days 365." />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="th">Mère</th>
                <th className="th">Courses</th>
                <th className="th">% victoire</th>
                <th className="th hidden sm:table-cell">Podiums</th>
                {bucket && <th className="th">Sur cette distance</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.mere} className="hover:bg-green-soft/40">
                  <td className="td font-semibold">{r.mere}</td>
                  <td className="td text-sm text-muted">{r.runs}</td>
                  <td className="td text-sm gold-text font-semibold">{pct(r.taux)}</td>
                  <td className="td hidden sm:table-cell text-sm text-muted">{r.podiums}</td>
                  {bucket && (
                    <td className="td text-sm">
                      <span className="font-semibold text-green">{pct(r.b.podiums / r.b.runs)} placé</span>
                      <span className="text-muted"> · {r.b.runs} crs ({r.b.wins} V.)</span>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  )
}

// --- Combos Jockey × Entraîneur (index PMU complet) ---------------------------
// Les associations les plus victorieuses : « quand X drive pour Y ». Via la RPC
// jockey_trainer_combos (cf. supabase_global_stats.sql).
function JockeyTrainerCombos() {
  const { openPerson } = useApp()
  const [data, setData] = useState(null)

  useEffect(() => {
    jockeyTrainerCombos(20).then(setData)
  }, [])

  if (!historyConfigured()) return null

  const setupNeeded = data && !data.available && data.needsSetup
  const rows = data?.available ? data.rows : null
  const maxWins = rows?.length ? Math.max(...rows.map((r) => r.wins), 1) : 1

  return (
    <Section title="🤝 Combos Jockey × Entraîneur" right={rows && <Badge className="bg-page text-muted">≥ 20 courses ensemble</Badge>}>
      {setupNeeded ? (
        <EmptyState icon="🛠️" title="Index à préparer" hint="Exécute supabase_global_stats.sql dans Supabase (SQL Editor) pour activer les combos." />
      ) : !data ? (
        <Spinner label="Recherche des associations gagnantes…" />
      ) : !rows?.length ? (
        <EmptyState icon="📡" title="Pas assez de données" hint="L'index doit contenir des paires jockey/entraîneur récurrentes." />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="th">Jockey</th><th className="th">Entraîneur</th>
                <th className="th">V.</th><th className="th hidden sm:table-cell">Crs</th><th className="th">%</th><th className="th hidden sm:table-cell">Pod.</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.jockey}|${r.entraineur}`} className="hover:bg-green-soft/40">
                  <td className="td">
                    <button className="font-semibold text-left hover:text-green hover:underline" onClick={() => openPerson('jockey', r.jockey)}>{r.jockey}</button>
                  </td>
                  <td className="td">
                    <button className="text-left text-muted hover:text-green hover:underline" onClick={() => openPerson('entraineur', r.entraineur)}>{r.entraineur}</button>
                  </td>
                  <td className="td">
                    <div className="flex items-center gap-1.5">
                      <span className="font-bold gold-text w-6">{r.wins}</span>
                      <div className="hidden sm:block w-12 h-1.5 rounded bg-page overflow-hidden">
                        <div className="h-full bg-green-bright" style={{ width: `${(r.wins / maxWins) * 100}%` }} />
                      </div>
                    </div>
                  </td>
                  <td className="td hidden sm:table-cell text-sm text-muted">{r.runs}</td>
                  <td className="td text-sm">{pct(r.runs ? r.wins / r.runs : 0)}</td>
                  <td className="td hidden sm:table-cell text-sm text-muted">{r.podiums}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  )
}

// --- Classements de saison + tendances (index PMU complet) --------------------
// Deux blocs pilotés par un sélecteur de saison partagé : classements jockeys/
// entraîneurs, top chevaux, volume mensuel et répartition par discipline. Agrégés
// via les RPC index_trends / season_stats (cf. supabase_global_stats.sql).
const FAMILIES = [['', 'Toutes disciplines'], ['plat', 'Plat'], ['trot', 'Trot'], ['obstacle', 'Obstacle']]

function GlobalStats() {
  const { openPerson, openHorse } = useApp()
  const [trends, setTrends] = useState(null)
  const [year, setYear] = useState(undefined) // undefined = pas encore initialisé ; null = toutes
  const [fam, setFam] = useState('') // '' = toutes ; 'plat' | 'trot' | 'obstacle'
  const [season, setSeason] = useState(null)
  const [loading, setLoading] = useState(false)
  const [setupNeeded, setSetupNeeded] = useState(false)

  useEffect(() => {
    indexTrends().then((r) => {
      if (!r.available) { if (r.needsSetup) setSetupNeeded(true); setTrends({ years: [], months: [], disciplines: [] }); setYear(null); return }
      setTrends(r.trends)
      setYear((y) => (y === undefined ? (r.trends.years?.[0]?.year ?? null) : y)) // défaut : saison la + récente
    })
  }, [])

  useEffect(() => {
    if (year === undefined) return
    let dead = false
    setLoading(true); setSeason(null)
    seasonStats(year, fam || null).then((r) => {
      if (dead) return
      if (!r.available) { if (r.needsSetup) setSetupNeeded(true) } else setSeason(r.stats)
      setLoading(false)
    })
    return () => { dead = true }
  }, [year, fam])

  if (!historyConfigured()) return null // Supabase non configuré : sections masquées

  if (setupNeeded) {
    return (
      <Section title="🏅 Classements & tendances (index PMU)">
        <EmptyState
          icon="🛠️"
          title="Index à préparer"
          hint="Exécute supabase_global_stats.sql dans Supabase (SQL Editor) pour activer les classements de saison et les tendances."
        />
      </Section>
    )
  }

  const controls = trends && (
    <div className="flex flex-wrap gap-2">
      <select className="input-sm" value={fam} onChange={(e) => setFam(e.target.value)}>
        {FAMILIES.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
      </select>
      <select className="input-sm" value={year ?? ''} onChange={(e) => setYear(e.target.value === '' ? null : Number(e.target.value))}>
        <option value="">Toutes les saisons</option>
        {(trends.years || []).map((y) => (
          <option key={y.year} value={y.year}>{y.year} · {fmtInt(y.courses)} courses</option>
        ))}
      </select>
    </div>
  )

  const s = season
  const famLabel = (FAMILIES.find(([v]) => v === fam) || [])[1]

  return (
    <>
      <Section title={`🏅 Classements de la saison · ${famLabel}`} right={controls}>
        {!trends || loading ? (
          <Spinner label="Agrégation de la saison…" />
        ) : !s ? (
          <EmptyState icon="📡" title="Index PMU vide" hint="Lance le crawl (server/indexer.mjs) pour alimenter l'index." />
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-4 max-w-md">
              <Kpi label="Saison" value={year ?? 'Toutes'} />
              <Kpi label="Courses" value={fmtInt(s.courses)} />
              <Kpi label="Partants" value={fmtInt(s.partants)} />
            </div>
            <div className="grid md:grid-cols-2 gap-4">
              <Leaderboard title="🏇 Meilleurs jockeys" rows={s.topJockeys} onName={(n) => openPerson('jockey', n)} />
              <Leaderboard title="🎓 Meilleurs entraîneurs" rows={s.topEntraineurs} onName={(n) => openPerson('entraineur', n)} />
            </div>
          </>
        )}
      </Section>

      <Section title="🐎 Top chevaux & tendances" right={controls}>
        {!trends || loading ? (
          <Spinner label="Calcul des tendances…" />
        ) : (
          <>
            {s?.topChevaux?.length > 0 && (
              <div className="mb-4">
                <Leaderboard title={`🏆 Chevaux les plus victorieux · ${famLabel} · ${year ?? 'toutes saisons'}`} rows={s.topChevaux} onName={(n) => openHorse(n)} />
              </div>
            )}

            {(trends.months || []).length > 1 && (
              <div className="mb-4">
                <h4 className="text-xs font-semibold text-muted uppercase mb-1">Volume de courses · 24 derniers mois</h4>
                <Bars
                  data={trends.months.map((m) => ({ label: m.month.slice(2), courses: m.courses }))}
                  dataKey="courses" labelKey="label" pct={false} height={180}
                />
              </div>
            )}

            {(trends.disciplines || []).length > 0 && (
              <div>
                <h4 className="text-xs font-semibold text-muted uppercase mb-2">Répartition par discipline (tout l'index)</h4>
                <BarList rows={trends.disciplines.map((d) => ({ label: d.discipline, value: d.courses }))} />
              </div>
            )}
          </>
        )}
      </Section>
    </>
  )
}

// --- Stats globales par hippodrome (index PMU complet) -------------------------
// Volume, taux de victoire du favori, meilleurs jockeys/entraîneurs, distances &
// disciplines types — agrégés sur tout l'historique indexé via la fonction RPC
// hippodrome_stats (cf. supabase_hippodrome_stats.sql).
function HippodromeDeepStats() {
  const { openPerson } = useApp()
  const [list, setList] = useState(null)
  const [hippo, setHippo] = useState('')
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    listHippodromes().then((r) => {
      setList(r)
      if (r.available) setHippo((h) => h || r.rows[0]?.hippodrome || '')
    })
  }, [])

  useEffect(() => {
    if (!hippo) return
    let dead = false
    setLoading(true); setData(null)
    hippodromeDeepStats(hippo).then((r) => { if (!dead) { setData(r); setLoading(false) } })
    return () => { dead = true }
  }, [hippo])

  if (!historyConfigured()) return null // Supabase non configuré : section masquée

  const setupNeeded = (list && !list.available && list.needsSetup) || (data && !data.available && data.needsSetup)
  const s = data?.available ? data.stats : null

  return (
    <Section
      title="🏟️ Stats par hippodrome (index PMU complet)"
      right={s && <Badge className="bg-page text-muted">{fmtInt(s.courses)} courses · {periodLabel(s.from, s.to)}</Badge>}
    >
      {setupNeeded ? (
        <EmptyState
          icon="🛠️"
          title="Index à préparer"
          hint="Exécute supabase_hippodrome_stats.sql dans Supabase (SQL Editor) pour activer les stats globales par hippodrome."
        />
      ) : !list ? (
        <Spinner label="Chargement des hippodromes…" />
      ) : !list.available || !list.rows.length ? (
        <EmptyState icon="📡" title="Index PMU vide" hint="Lance le crawl (server/indexer.mjs) pour alimenter l'index." />
      ) : (
        <>
          <select className="input mb-3" value={hippo} onChange={(e) => setHippo(e.target.value)}>
            {list.rows.map((h) => (
              <option key={h.hippodrome} value={h.hippodrome}>
                {h.hippodrome} · {fmtInt(h.courses)} courses
              </option>
            ))}
          </select>

          {loading && <Spinner label="Agrégation de l'historique…" />}
          {s && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 mb-4">
                <Kpi label="Courses" value={fmtInt(s.courses)} />
                <Kpi label="Partants" value={fmtInt(s.partants)} />
                <Kpi label="Peloton moy." value={s.avgField != null ? `${s.avgField}` : '—'} />
                <Kpi label="Favori gagnant" value={s.favWinRate != null ? pct(s.favWinRate) : '—'} gold />
                <Kpi label="Disciplines" value={(s.disciplines || []).length || '—'} />
              </div>

              {(s.disciplines || []).length > 1 && (
                <div className="flex flex-wrap gap-1.5 mb-4">
                  {s.disciplines.map((d) => (
                    <span key={d.discipline} className="chip bg-green-soft text-green text-xs">
                      {d.discipline} <b className="ml-1">{fmtInt(d.courses)}</b>
                    </span>
                  ))}
                </div>
              )}

              <div className="grid md:grid-cols-2 gap-4">
                <Leaderboard title="🏇 Meilleurs jockeys" rows={s.topJockeys} onName={(n) => openPerson('jockey', n)} />
                <Leaderboard title="🎓 Meilleurs entraîneurs" rows={s.topEntraineurs} onName={(n) => openPerson('entraineur', n)} />
              </div>

              {(s.distances || []).length > 0 && (
                <div className="mt-4">
                  <h4 className="text-xs font-semibold text-muted uppercase mb-2">Distances les plus courues</h4>
                  <BarList rows={s.distances.map((d) => ({ label: `${d.distance} m`, value: d.courses }))} />
                </div>
              )}
            </>
          )}
        </>
      )}
    </Section>
  )
}

// Tableau de tête jockeys/entraîneurs/chevaux : victoires, courses, taux, podiums.
function Leaderboard({ title, rows, onName }) {
  const list = rows || []
  if (!list.length) return (
    <div>
      <h4 className="text-xs font-semibold text-muted uppercase mb-2">{title}</h4>
      <p className="text-sm text-muted">Pas assez de données.</p>
    </div>
  )
  const maxWins = Math.max(...list.map((r) => r.wins), 1)
  return (
    <div>
      <h4 className="text-xs font-semibold text-muted uppercase mb-2">{title}</h4>
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead><tr><th className="th">Nom</th><th className="th">V.</th><th className="th hidden sm:table-cell">Crs</th><th className="th">%</th><th className="th hidden sm:table-cell">Pod.</th></tr></thead>
          <tbody>
            {list.map((r) => {
              const taux = r.runs ? r.wins / r.runs : 0
              return (
                <tr key={r.nom} className="hover:bg-green-soft/40">
                  <td className="td">
                    <button className="font-semibold text-left hover:text-green hover:underline" onClick={() => onName(r.nom)}>{r.nom}</button>
                  </td>
                  <td className="td">
                    <div className="flex items-center gap-1.5">
                      <span className="font-bold gold-text w-6">{r.wins}</span>
                      <div className="hidden sm:block w-12 h-1.5 rounded bg-page overflow-hidden">
                        <div className="h-full bg-green-bright" style={{ width: `${(r.wins / maxWins) * 100}%` }} />
                      </div>
                    </div>
                  </td>
                  <td className="td hidden sm:table-cell text-sm text-muted">{r.runs}</td>
                  <td className="td text-sm">{pct(taux)}</td>
                  <td className="td hidden sm:table-cell text-sm text-muted">{r.podiums}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// Barres horizontales génériques (relatives au max). rows = [{ label, value }].
function BarList({ rows }) {
  const max = Math.max(...rows.map((r) => r.value), 1)
  return (
    <div className="space-y-1.5">
      {rows.map((r) => (
        <div key={r.label} className="flex items-center gap-2">
          <span className="text-sm font-mono w-24 shrink-0 text-right truncate">{r.label}</span>
          <div className="flex-1 h-4 rounded bg-page overflow-hidden">
            <div className="h-full bg-green/70" style={{ width: `${(r.value / max) * 100}%` }} />
          </div>
          <span className="text-xs text-muted w-10 shrink-0">{fmtInt(r.value)}</span>
        </div>
      ))}
    </div>
  )
}

function Kpi({ label, value, gold }) {
  return (
    <div className="rounded bg-page px-2 py-2 text-center">
      <div className={`font-bold text-lg ${gold ? 'gold-text' : 'text-green-deep'}`}>{value}</div>
      <div className="text-[10px] text-muted uppercase">{label}</div>
    </div>
  )
}

const fmtInt = (n) => (n == null ? '—' : Number(n).toLocaleString('fr-FR'))
const periodLabel = (from, to) => {
  const y = (d) => (d ? new Date(d).getFullYear() : null)
  const a = y(from), b = y(to)
  return a && b ? (a === b ? `${a}` : `${a}–${b}`) : '—'
}
