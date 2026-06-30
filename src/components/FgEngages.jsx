// Composants partagés « engagements France Galop » : tableau des chevaux engagés
// d'une course, navigateur réunion→course (jours à venir) et liste des courses de
// groupe. Réutilisés par l'onglet Engagements ET le repli « jours suivants » du
// programme Plat IA. 100 % données FG réelles (cookie de session côté serveur).
import { useEffect, useState } from 'react'
import { Spinner, EmptyState, Badge, ErrorBanner } from './ui.jsx'
import { useApp } from './AppContext.jsx'
import { fgJour, fgReunion, fgCourse, fgGroupes } from '../services/fgRaces.js'
import { lookupNicks } from '../services/platia.js'

const frDate = (iso) => { if (!iso) return ''; const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}` }

// Clé d'un croisement côté client (alignée sur ce qu'on envoie au serveur).
const nickKeyOf = (pere, pereMere) => `${pere}|${pereMere}`

// Pastille de nicking selon la note du croisement (vert = réputé, rouge = raté).
function NickBadge({ nick }) {
  if (!nick || nick.note == null) return null
  const cls = nick.note >= 4 ? 'bg-emerald-100 text-emerald-800' : nick.note <= 1 ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-800'
  return (
    <span className={`ml-1 rounded px-1 py-0.5 text-[10px] font-bold ${cls}`}
      title={nick.resume ? `${nick.resume} (croisement ${nick.note}/5${nick.distance ? `, ${nick.distance}` : ''})` : `croisement ${nick.note}/5`}>
      🧬 {nick.note}/5
    </span>
  )
}

// Couleur de pastille selon le niveau de groupe (G1 le plus prestigieux).
function catCls(c = '') {
  if (/Groupe\s*1/i.test(c)) return 'bg-gold text-ink'
  if (/Groupe\s*2/i.test(c)) return 'bg-green text-white'
  if (/Groupe\s*3/i.test(c)) return 'bg-green-soft text-green'
  return 'bg-page text-muted'
}

// === Tableau des chevaux engagés ============================================
export function FgEngagesTable({ engages }) {
  const { openHorse } = useApp()
  // « Nicking inversé » : on récupère les notes de croisement DÉJÀ évaluées pour les
  // engagés (lecture cache-only, aucun coût Claude) → repérage en amont des chevaux
  // au croisement favorable, avant même la déclaration des partants.
  const [nicks, setNicks] = useState({})
  useEffect(() => {
    let alive = true
    const pairs = (engages || [])
      .filter((e) => e.pere && e.pereMere)
      .map((e) => ({ sire: e.pere, damsire: e.pereMere }))
    if (!pairs.length) { setNicks({}); return }
    lookupNicks(pairs)
      .then((d) => {
        if (!alive) return
        const m = {}
        for (const r of d.results || []) if (r.nick) m[nickKeyOf(r.sire, r.damsire)] = r.nick
        setNicks(m)
      })
      .catch(() => { /* lookup best-effort : pas de badge si indisponible */ })
    return () => { alive = false }
  }, [engages])

  const nickOf = (e) => (e.pere && e.pereMere ? nicks[nickKeyOf(e.pere, e.pereMere)] : null)
  const favorables = (engages || []).filter((e) => { const n = nickOf(e); return n && n.note >= 4 })

  if (!engages?.length) return <EmptyState icon="🐎" title="Aucun engagé publié" hint="France Galop n'a pas encore d'engagés pour cette course." />
  return (
    <div className="overflow-x-auto">
      {favorables.length > 0 && (
        <div className="mb-2 rounded-xl border border-emerald-300 bg-emerald-50 p-2.5 text-sm text-emerald-900">
          <span className="font-semibold">🧬 Croisement(s) réputé(s) repéré(s) :</span>{' '}
          {favorables.map((e, i) => (
            <span key={e.num ?? e.nom}>
              {i > 0 ? ', ' : ''}<b>{e.nom}</b> ({e.pere} × {e.pereMere}, {nickOf(e).note}/5)
            </span>
          ))}
        </div>
      )}
      <table className="w-full text-sm">
        <thead>
          <tr>
            <th className="th">N°</th>
            <th className="th">Casaque</th>
            <th className="th">Cheval</th>
            <th className="th">Origines</th>
            <th className="th">Jockey</th>
            <th className="th">Entraîneur</th>
            <th className="th text-center">Poids</th>
            <th className="th text-center">Corde</th>
            <th className="th">Perfs</th>
          </tr>
        </thead>
        <tbody>
          {engages.map((e, i) => {
            const nick = nickOf(e)
            return (
            <tr key={e.num ?? i} className={`hover:bg-green-soft/40 ${nick && nick.note >= 4 ? 'bg-emerald-50/60' : ''}`}>
              <td className="td"><span className="num-badge">{e.num ?? '—'}</span></td>
              <td className="td">
                {e.casaque
                  ? <img src={e.casaque} alt="" loading="lazy" className="h-7 w-auto max-w-none" />
                  : <span className="text-muted">—</span>}
              </td>
              <td className="td">
                <button className="font-semibold hover:text-green hover:underline text-left" onClick={() => openHorse(e.nom)}>{e.nom}</button>
                {e.sexeAgeRace && <div className="text-xs text-muted">{e.sexeAgeRace}</div>}
              </td>
              <td className="td text-xs text-muted">
                {e.pere || '?'}<span className="opacity-60"> × </span>{e.mere || '?'}
                {e.pereMere ? <span className="opacity-60"> ({e.pereMere})</span> : null}
                <NickBadge nick={nick} />
              </td>
              <td className="td">{e.jockey || '—'}</td>
              <td className="td">{e.entraineur || '—'}</td>
              <td className="td text-center whitespace-nowrap">{e.poids || '—'}</td>
              <td className="td text-center">{e.corde ?? '—'}</td>
              <td className="td text-xs text-muted">{e.perfs || '—'}</td>
            </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

// Charge à la demande les engagés d'une course (panneau dépliable).
function FgCourseEngages({ path }) {
  const [data, setData] = useState(null)
  const [err, setErr] = useState(null)
  useEffect(() => {
    let alive = true
    setData(null); setErr(null)
    fgCourse(path).then((d) => alive && setData(d)).catch((e) => alive && setErr(e.message))
    return () => { alive = false }
  }, [path])
  if (err) return <ErrorBanner message={err} />
  if (!data) return <Spinner label="Chargement des engagés…" />
  if (data.available === false) return <EmptyState icon="🔒" title="Engagés indisponibles" hint={data.reason} />
  return <FgEngagesTable engages={data.engages} />
}

// Ligne de course dépliable (libellé + nb engagés → tableau).
function CourseRow({ c }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="rounded-xl border border-line bg-surface">
      <button onClick={() => setOpen((v) => !v)} className="flex w-full items-center gap-3 p-3 text-left hover:bg-green-soft/30">
        <span className="font-bold text-green-deep">C{c.num}</span>
        <span className="text-xs text-muted">{c.horaire}</span>
        <span className="flex-1 truncate text-sm font-medium">{c.libelle}</span>
        {c.categorie && c.categorie !== '' && <Badge className={catCls(c.categorie)}>{c.categorie}</Badge>}
        <span className="text-xs text-muted whitespace-nowrap">{c.distance ? `${c.distance} m` : ''}{c.nbEngages != null ? ` · ${c.nbEngages} eng.` : ''}</span>
        <span className="text-muted">{open ? '▾' : '▸'}</span>
      </button>
      {open && <div className="border-t border-line p-3">{<FgCourseEngages path={c.path} />}</div>}
    </div>
  )
}

// Réunion dépliable (titre → courses de plat).
function ReunionRow({ reunion, defaultOpen = false }) {
  const [open, setOpen] = useState(defaultOpen)
  const [data, setData] = useState(null)
  const [err, setErr] = useState(null)
  useEffect(() => {
    if (!open || data) return
    fgReunion(reunion.path).then(setData).catch((e) => setErr(e.message))
  }, [open, data, reunion.path])
  const courses = (data?.courses || []).filter((c) => c.plat)
  return (
    <div className="card overflow-hidden">
      <button onClick={() => setOpen((v) => !v)} className="flex w-full items-center gap-3 p-4 text-left hover:bg-green-soft/30">
        <span className="text-xl">🏇</span>
        <div className="flex-1">
          <div className="font-bold text-green-deep">{reunion.hippodrome}</div>
          <div className="text-xs text-muted">{reunion.coursesPlat} course{reunion.coursesPlat > 1 ? 's' : ''} de plat{reunion.terrain ? ` · terrain ${reunion.terrain}` : ''}</div>
        </div>
        <span className="text-muted">{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <div className="border-t border-line p-3">
          {err && <ErrorBanner message={err} />}
          {!data && !err && <Spinner label="Chargement des courses…" />}
          {data && !courses.length && <EmptyState icon="📭" title="Aucune course de plat" />}
          {courses.length > 0 && <div className="space-y-2">{courses.map((c) => <CourseRow key={c.path} c={c} />)}</div>}
        </div>
      )}
    </div>
  )
}

// === Navigateur « réunions FG d'un jour » (repli jours à venir) =============
// `autoOpenSingle` : déplie d'office l'unique réunion (cas fréquent en province).
export function FgReunionsBrowser({ date, autoOpenSingle = false }) {
  const [data, setData] = useState(null)
  const [err, setErr] = useState(null)
  useEffect(() => {
    let alive = true
    setData(null); setErr(null)
    fgJour(date).then((d) => alive && setData(d)).catch((e) => alive && setErr(e.message))
    return () => { alive = false }
  }, [date])
  if (err) return <ErrorBanner message={err} />
  if (!data) return <Spinner label="Engagements France Galop…" />
  if (data.available === false) return <EmptyState icon="🔒" title="France Galop indisponible" hint={data.reason} />
  if (!data.reunions.length) return <EmptyState icon="📅" title="Aucune réunion de plat (France Galop)" hint={`Rien de publié pour le ${frDate(date)}.`} />
  return (
    <div className="space-y-3">
      {data.reunions.map((r) => (
        <ReunionRow key={r.path} reunion={r} defaultOpen={autoOpenSingle && data.reunions.length === 1} />
      ))}
    </div>
  )
}

// === Liste des courses de groupe (Pattern & Listed) =========================
export function FgGroupRaces() {
  const [data, setData] = useState(null)
  const [err, setErr] = useState(null)
  const [filtre, setFiltre] = useState('groupe') // 'groupe' | 'tout'
  const [sel, setSel] = useState(null)            // course ouverte
  useEffect(() => { fgGroupes().then(setData).catch((e) => setErr(e.message)) }, [])

  if (err) return <ErrorBanner message={err} />
  if (!data) return <Spinner label="Courses de groupe France Galop…" />
  if (data.available === false) return <EmptyState icon="🔒" title="France Galop indisponible" hint={data.reason} />

  const courses = (data.courses || [])
    .filter((c) => (filtre === 'groupe' ? /Groupe/i.test(c.categorie || '') : true))
    .sort((a, b) => (a.date || '').localeCompare(b.date || ''))

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={() => setFiltre('groupe')}
          className={`chip border ${filtre === 'groupe' ? 'bg-green text-white border-green' : 'border-line text-muted hover:border-green'}`}>Courses de groupe</button>
        <button onClick={() => setFiltre('tout')}
          className={`chip border ${filtre === 'tout' ? 'bg-green text-white border-green' : 'border-line text-muted hover:border-green'}`}>Groupe + Listed</button>
        <span className="text-xs text-muted">{courses.length} course{courses.length > 1 ? 's' : ''}</span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr>
              <th className="th">Date</th>
              <th className="th">Niveau</th>
              <th className="th">Course</th>
              <th className="th">Hippodrome</th>
              <th className="th text-center">Dist.</th>
              <th className="th">Conditions</th>
              <th className="th text-right">Allocation</th>
            </tr>
          </thead>
          <tbody>
            {courses.map((c, i) => (
              <FragmentRow key={(c.coursePath || c.prix) + i} c={c} open={sel === i} onToggle={() => setSel(sel === i ? null : i)} />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// Ligne course de groupe + sa ligne dépliée d'engagés (colspan).
function FragmentRow({ c, open, onToggle }) {
  return (
    <>
      <tr onClick={onToggle} className={`cursor-pointer hover:bg-green-soft/40 ${open ? 'bg-green-soft/40' : ''}`}>
        <td className="td whitespace-nowrap">{frDate(c.date)}</td>
        <td className="td"><Badge className={catCls(c.categorie)}>{c.categorie}</Badge></td>
        <td className="td font-semibold">{c.prix}</td>
        <td className="td">{c.hippodrome}</td>
        <td className="td text-center whitespace-nowrap">{c.distance ? `${c.distance} m` : '—'}</td>
        <td className="td text-xs text-muted">{[c.sexe, c.age, c.surface].filter(Boolean).join(' · ')}</td>
        <td className="td text-right whitespace-nowrap">{c.allocation || '—'}</td>
      </tr>
      {open && (
        <tr>
          <td colSpan={7} className="td bg-page">
            {c.coursePath
              ? <FgCourseEngages path={c.coursePath} />
              : <EmptyState icon="🔒" title="Fiche course indisponible" />}
          </td>
        </tr>
      )}
    </>
  )
}
