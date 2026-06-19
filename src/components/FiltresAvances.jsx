// Panneau « Filtres avancés » de l'onglet Analyse IA. Filtre les partants de la
// course sélectionnée à partir des SEULES données réelles disponibles (PMU :
// identité, équipement, participants, poids/valeur/corde + historique réel pour les
// stats 12 mois / hippodrome). Les critères dont la donnée n'existe pas encore
// (mère/père, supplémenté, avis entraîneur, deltas « ce qui a changé », stats 12 mois
// jockey/entraîneur/propriétaire) sont affichés VERROUILLÉS 🔒 — zéro mock, fidèle à
// l'original. Ils s'activeront quand les sources seront branchées.
import { useEffect, useMemo, useState } from 'react'

const STORE_KEY = 'ea.analyseia.filtres'

// --- Normalisations / helpers -----------------------------------------------------
const nn = (s) =>
  String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '')

function sexeCode(s) {
  const c = String(s || '').trim().charAt(0).toUpperCase()
  return c === 'H' || c === 'F' || c === 'M' ? c : null
}

function isoDaysAgo(n) {
  const d = new Date(Date.now() - n * 86400000)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// Décompose une musique (« 1p 2p (23) 0a Da ») en positions, plus récente en tête.
// 0 (non placé) → 99 ; lettres seules (Da, Ta…) → null (non couru/incident).
function musiqueToks(m) {
  return String(m || '').replace(/\([^)]*\)/g, ' ').trim().split(/\s+/).filter(Boolean)
    .map((t) => {
      const n = parseInt(t, 10)
      return Number.isNaN(n) ? null : n === 0 ? 99 : n
    })
}

// Métriques dérivées 100 % réelles d'un partant (historique PMU + musique).
function rowMetrics(row, course) {
  const hist = row.history || []
  const cutoff = isoDaysAgo(365)
  const played12 = hist.filter((h) => h.iso && h.iso >= cutoff && h.position != null)
  const courses = played12.length
  const vict = played12.filter((h) => h.position === 1).length
  const places = played12.filter((h) => h.position <= 3).length

  const th = nn(course?.hippodrome)
  const playedH = hist.filter((h) => h.position != null && nn(h.hippodrome) === th)
  const hCourses = playedH.length
  const hVict = playedH.filter((h) => h.position === 1).length
  const hPlaces = playedH.filter((h) => h.position <= 3).length

  const isos = hist.map((h) => h.iso).filter(Boolean).sort()
  const lastIso = isos[isos.length - 1] || null
  const layoffDays = lastIso ? Math.floor((Date.now() - Date.parse(lastIso)) / 86400000) : null

  const toks = musiqueToks(row.musique)
  return {
    courses, vict, places,
    txVict: courses ? Math.round((100 * vict) / courses) : 0,
    txPlace: courses ? Math.round((100 * places) / courses) : 0,
    hCourses, hVict, hPlaces,
    hTxVict: hCourses ? Math.round((100 * hVict) / hCourses) : 0,
    hTxPlace: hCourses ? Math.round((100 * hPlaces) / hCourses) : 0,
    layoffDays,
    lastPos: toks.length ? toks[0] : null,
    top3in5: toks.slice(0, 5).some((p) => p != null && p >= 1 && p <= 3),
  }
}

// Borne [lo, hi] d'une plage : hi = max observé (arrondi sup.), jamais < floorHi.
function bound(vals, lo, floorHi) {
  const nums = vals.filter((v) => v != null && !Number.isNaN(v))
  const hi = nums.length ? Math.max(floorHi, Math.ceil(Math.max(...nums))) : floorHi
  return [lo, hi]
}

const rangeActive = (v, b) => v[0] > b[0] || v[1] < b[1]
const inRange = (x, v) => x != null && x >= v[0] && x <= v[1]

// --- Codes PMU des équipements (cf. services/pmu.js) ------------------------------
const DEFERRE_OPTS = [
  ['DEFERRE_ANTERIEURS_POSTERIEURS', 'Déferré des quatre'],
  ['DEFERRE_ANTERIEURS', 'Déferré des antérieurs'],
  ['DEFERRE_POSTERIEURS', 'Déferré des postérieurs'],
  ['REFERRE_ANTERIEURS_POSTERIEURS', 'Ferré des quatre'],
  ['REFERRE_ANTERIEURS', 'Ferré des antérieurs'],
  ['REFERRE_POSTERIEURS', 'Ferré des postérieurs'],
  ['PROTEGE_ANTERIEURS_POSTERIEURS', 'Plaqué des quatre'],
  ['PROTEGE_ANTERIEURS', 'Plaqué des antérieurs'],
  ['PROTEGE_POSTERIEURS', 'Plaqué des postérieurs'],
]
const OEILLERES_OPTS = [
  ['OEILLERES_CLASSIQUES', 'Classiques'],
  ['OEILLERES_AUSTRALIENNES', 'Australiennes'],
]

// --- État initial -----------------------------------------------------------------
function makeState(bounds) {
  return {
    age: [...bounds.age], sexe: [], gris: false,
    deferre: [], oeilleres: [],
    nomCheval: '', nomJockey: '', nomEntraineur: '', nomProprietaire: '',
    config: [],
    perf: [], derniere: [],
    poids: [...bounds.poids], valeur: [...bounds.valeur], corde: [...bounds.corde],
    courses: [...bounds.courses], vict: [...bounds.vict], places: [...bounds.places],
    txVict: [0, 100], txPlace: [0, 100],
    hCourses: [...bounds.hCourses], hVict: [...bounds.hVict], hPlaces: [...bounds.hPlaces],
    hTxVict: [0, 100], hTxPlace: [0, 100],
  }
}

const has = (arr, v) => arr.includes(v)

// Le partant passe-t-il tous les filtres actifs ? (predicate pur)
function passes(row, m, st, bounds) {
  // IDENTITÉ
  if (rangeActive(st.age, bounds.age) && !inRange(row.age, st.age)) return false
  if (st.sexe.length && !st.sexe.includes(sexeCode(row.sexe))) return false
  if (st.gris && !nn(row.robe).includes('gris')) return false
  // ÉQUIPEMENTS (OR à l'intérieur de chaque groupe)
  if (st.deferre.length && !st.deferre.includes(row.deferre)) return false
  if (st.oeilleres.length && !st.oeilleres.includes(row.oeilleres)) return false
  // LES PARTICIPANTS
  if (st.nomCheval && !nn(row.nom).includes(nn(st.nomCheval))) return false
  if (st.nomJockey && !nn(row.jockey).includes(nn(st.nomJockey))) return false
  if (st.nomEntraineur && !nn(row.entraineur).includes(nn(st.nomEntraineur))) return false
  if (st.nomProprietaire && !nn(row.proprietaire).includes(nn(st.nomProprietaire))) return false
  if (has(st.config, 'JE') && !(nn(row.jockey) && nn(row.jockey) === nn(row.entraineur))) return false
  if (has(st.config, 'JEP') && !(nn(row.jockey) && nn(row.jockey) === nn(row.entraineur) && nn(row.entraineur) === nn(row.proprietaire))) return false
  // PARTICIPATION — performances
  if (has(st.perf, 'PREMIER') && m.lastPos !== 1) return false
  if (has(st.perf, 'TOP3_5') && !m.top3in5) return false
  if (has(st.derniere, 'ACTIF') && !(m.layoffDays != null && m.layoffDays < 30)) return false
  if (has(st.derniere, 'RENTREE') && !(m.layoffDays != null && m.layoffDays >= 90)) return false
  // PARTICIPATION — plages
  if (rangeActive(st.poids, bounds.poids) && !inRange(row.poids, st.poids)) return false
  if (rangeActive(st.valeur, bounds.valeur) && !inRange(row.valeur, st.valeur)) return false
  if (rangeActive(st.corde, bounds.corde) && !inRange(row.corde, st.corde)) return false
  // CHEVAL — 12 mois glissants
  if (rangeActive(st.courses, bounds.courses) && !inRange(m.courses, st.courses)) return false
  if (rangeActive(st.vict, bounds.vict) && !inRange(m.vict, st.vict)) return false
  if (rangeActive(st.places, bounds.places) && !inRange(m.places, st.places)) return false
  if (rangeActive(st.txVict, [0, 100]) && !inRange(m.txVict, st.txVict)) return false
  if (rangeActive(st.txPlace, [0, 100]) && !inRange(m.txPlace, st.txPlace)) return false
  // CHEVAL — sur cet hippodrome
  if (rangeActive(st.hCourses, bounds.hCourses) && !inRange(m.hCourses, st.hCourses)) return false
  if (rangeActive(st.hVict, bounds.hVict) && !inRange(m.hVict, st.hVict)) return false
  if (rangeActive(st.hPlaces, bounds.hPlaces) && !inRange(m.hPlaces, st.hPlaces)) return false
  if (rangeActive(st.hTxVict, [0, 100]) && !inRange(m.hTxVict, st.hTxVict)) return false
  if (rangeActive(st.hTxPlace, [0, 100]) && !inRange(m.hTxPlace, st.hTxPlace)) return false
  return true
}

function isAnyActive(st, bounds) {
  return (
    rangeActive(st.age, bounds.age) || st.sexe.length || st.gris ||
    st.deferre.length || st.oeilleres.length ||
    st.nomCheval || st.nomJockey || st.nomEntraineur || st.nomProprietaire ||
    st.config.length || st.perf.length || st.derniere.length ||
    rangeActive(st.poids, bounds.poids) || rangeActive(st.valeur, bounds.valeur) || rangeActive(st.corde, bounds.corde) ||
    rangeActive(st.courses, bounds.courses) || rangeActive(st.vict, bounds.vict) || rangeActive(st.places, bounds.places) ||
    rangeActive(st.txVict, [0, 100]) || rangeActive(st.txPlace, [0, 100]) ||
    rangeActive(st.hCourses, bounds.hCourses) || rangeActive(st.hVict, bounds.hVict) || rangeActive(st.hPlaces, bounds.hPlaces) ||
    rangeActive(st.hTxVict, [0, 100]) || rangeActive(st.hTxPlace, [0, 100])
  )
}

// =================================================================================
// Composants UI primitifs
// =================================================================================
function Collapsible({ title, children, defaultOpen = false, locked = false }) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div className="border-t border-line first:border-t-0">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center justify-between py-2.5 text-left"
      >
        <span className={`heading text-[11px] tracking-wide ${locked ? 'text-muted' : 'text-green-deep'}`}>
          {locked && <span className="mr-1">🔒</span>}{title}
        </span>
        <span className={`text-muted transition-transform ${open ? 'rotate-180' : ''}`}>⌄</span>
      </button>
      {open && <div className="pb-3 space-y-3">{children}</div>}
    </div>
  )
}

function FieldLabel({ children }) {
  return <div className="text-xs font-semibold text-muted mb-1.5">{children}</div>
}

function Lock() {
  return <span className="text-rose-400" title="Donnée non disponible pour l'instant">🔒</span>
}

// Chip cliquable (cases à cocher multi-sélection / radios multi).
function Chip({ active, onClick, children, locked }) {
  if (locked) {
    return (
      <span className="chip bg-page text-muted/60 border border-line cursor-not-allowed select-none">
        {children} <Lock />
      </span>
    )
  }
  return (
    <button
      type="button"
      onClick={onClick}
      className={`chip border transition ${active ? 'bg-green text-white border-green' : 'bg-surface text-ink border-line hover:border-green'}`}
    >
      {children}
    </button>
  )
}

function ChipGroup({ label, options, value, onToggle, locked }) {
  return (
    <div>
      {label && <FieldLabel>{label}</FieldLabel>}
      <div className="flex flex-wrap gap-1.5">
        {options.map(([code, lbl]) => (
          <Chip key={code} locked={locked} active={value.includes(code)} onClick={() => onToggle(code)}>
            {lbl}
          </Chip>
        ))}
      </div>
    </div>
  )
}

function TextFilter({ label, value, onChange, locked, placeholder }) {
  return (
    <div>
      <FieldLabel>{label} {locked && <Lock />}</FieldLabel>
      <input
        className="input-sm w-full disabled:opacity-50 disabled:cursor-not-allowed"
        disabled={locked}
        placeholder={locked ? 'Donnée non disponible' : placeholder || 'Filtrer…'}
        value={locked ? '' : value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  )
}

// Curseur double min/max sur piste verte.
function RangeFilter({ label, bound: b, value, onChange, locked, suffix = '', step = 1 }) {
  const [lo, hi] = b
  const span = Math.max(1, hi - lo)
  const v = locked ? b : value
  const set = (i, raw) => {
    const nv = [...value]
    nv[i] = Number(raw)
    if (nv[0] > nv[1]) nv[i === 0 ? 1 : 0] = nv[i]
    onChange(nv)
  }
  const pctLo = ((v[0] - lo) / span) * 100
  const pctHi = ((v[1] - lo) / span) * 100
  return (
    <div className={locked ? 'opacity-50' : ''}>
      <FieldLabel>{label} {locked && <Lock />}</FieldLabel>
      <div className="dual-range">
        <div className="dr-track"><div className="dr-fill" style={{ left: `${pctLo}%`, width: `${pctHi - pctLo}%` }} /></div>
        <input type="range" min={lo} max={hi} step={step} value={v[0]} disabled={locked} onChange={(e) => set(0, e.target.value)} />
        <input type="range" min={lo} max={hi} step={step} value={v[1]} disabled={locked} onChange={(e) => set(1, e.target.value)} />
      </div>
      <div className="flex items-center justify-between gap-2 mt-1">
        <input
          type="number" min={lo} max={hi} value={v[0]} disabled={locked}
          onChange={(e) => set(0, e.target.value)}
          className="input-sm w-20 text-center disabled:opacity-60"
        />
        <span className="text-[11px] text-muted">{suffix}</span>
        <input
          type="number" min={lo} max={hi} value={v[1]} disabled={locked}
          onChange={(e) => set(1, e.target.value)}
          className="input-sm w-20 text-center disabled:opacity-60"
        />
      </div>
    </div>
  )
}

function LockedRow({ children }) {
  return (
    <label className="flex items-center gap-2 text-sm text-muted/70 cursor-not-allowed select-none">
      <span className="inline-block h-4 w-4 rounded-full border border-line bg-page" />
      {children} <Lock />
    </label>
  )
}

// Bloc de stats VERROUILLÉ réutilisé pour Jockey / Entraîneur / Propriétaire / combos
// (« mêmes filtres que Cheval », activables quand les stats Geny par personne seront
// branchées). Reproduit la structure sans permettre l'interaction.
function LockedStatBlock() {
  const fakeBound = [0, 100]
  return (
    <div className="space-y-3">
      <div className="text-[11px] text-muted italic">
        Stats par personne (Geny) non branchées — bientôt disponibles.
      </div>
      <div className="text-[11px] font-semibold text-muted uppercase">Sur les 12 derniers mois glissants</div>
      {['Nombre de courses', 'Nombre de victoires', 'Nombre de places', 'Taux victoire', 'Taux placé', 'Gains'].map((l) => (
        <RangeFilter key={l} label={l} bound={fakeBound} value={fakeBound} onChange={() => {}} locked suffix="" />
      ))}
    </div>
  )
}

// =================================================================================
// Panneau principal
// =================================================================================
export default function FiltresAvances({ rows, course, onChange }) {
  const [open, setOpen] = useState(false)

  const metrics = useMemo(() => {
    const map = {}
    for (const r of rows) map[r.num] = rowMetrics(r, course)
    return map
  }, [rows, course])

  const bounds = useMemo(() => ({
    age: bound(rows.map((r) => r.age), 2, 12),
    poids: bound(rows.map((r) => r.poids), 0, 70),
    valeur: bound(rows.map((r) => r.valeur), 0, 40),
    corde: bound(rows.map((r) => r.corde), 0, Math.max(12, rows.length)),
    courses: bound(rows.map((r) => metrics[r.num]?.courses), 0, 5),
    vict: bound(rows.map((r) => metrics[r.num]?.vict), 0, 3),
    places: bound(rows.map((r) => metrics[r.num]?.places), 0, 3),
    hCourses: bound(rows.map((r) => metrics[r.num]?.hCourses), 0, 3),
    hVict: bound(rows.map((r) => metrics[r.num]?.hVict), 0, 2),
    hPlaces: bound(rows.map((r) => metrics[r.num]?.hPlaces), 0, 2),
  }), [rows, metrics])

  const [st, setSt] = useState(() => makeState(bounds))
  const [saved, setSaved] = useState(() => {
    try { return JSON.parse(localStorage.getItem(STORE_KEY) || '[]') } catch { return [] }
  })

  // Recalcule l'ensemble autorisé et le remonte au parent.
  const result = useMemo(() => {
    if (!isAnyActive(st, bounds)) return { nums: null, count: rows.length }
    const nums = new Set(rows.filter((r) => passes(r, metrics[r.num], st, bounds)).map((r) => r.num))
    return { nums, count: nums.size }
  }, [st, bounds, rows, metrics])

  useEffect(() => { onChange(result.nums) }, [result, onChange])

  // Mutateurs
  const setRange = (key) => (val) => setSt((s) => ({ ...s, [key]: val }))
  const toggle = (key) => (code) =>
    setSt((s) => ({ ...s, [key]: s[key].includes(code) ? s[key].filter((x) => x !== code) : [...s[key], code] }))
  const setText = (key) => (val) => setSt((s) => ({ ...s, [key]: val }))
  const reset = () => setSt(makeState(bounds))

  const save = () => {
    const name = window.prompt('Nom du filtre enregistré :')
    if (!name) return
    const next = [...saved.filter((f) => f.name !== name), { name, st }]
    setSaved(next)
    try { localStorage.setItem(STORE_KEY, JSON.stringify(next)) } catch { /* quota */ }
  }
  const load = (f) => setSt({ ...makeState(bounds), ...f.st })
  const remove = (name) => {
    const next = saved.filter((f) => f.name !== name)
    setSaved(next)
    try { localStorage.setItem(STORE_KEY, JSON.stringify(next)) } catch { /* quota */ }
  }

  const active = isAnyActive(st, bounds)

  return (
    <section className="card no-print">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center justify-between p-4"
      >
        <span className="heading text-sm text-green-deep">
          🎛️ Filtres avancés{' '}
          {active && <span className="chip bg-green-soft text-green ml-2">{result.count}/{rows.length} chevaux</span>}
        </span>
        <span className={`text-muted transition-transform ${open ? 'rotate-180' : ''}`}>⌄</span>
      </button>

      {open && (
        <div className="px-4 pb-4">
          <div className="flex gap-2 mb-2">
            <button type="button" onClick={save} className="btn-green text-sm flex-1">Enregistrer</button>
            <button type="button" onClick={reset} className="btn-ghost text-sm flex-1">Réinitialiser</button>
          </div>

          <Collapsible title="MES FILTRES ENREGISTRÉS" defaultOpen={saved.length > 0}>
            {!saved.length && <div className="text-xs text-muted">Aucun filtre enregistré. Réglez vos critères puis « Enregistrer ».</div>}
            <div className="flex flex-wrap gap-1.5">
              {saved.map((f) => (
                <span key={f.name} className="chip bg-page border border-line">
                  <button type="button" onClick={() => load(f)} className="hover:text-green">{f.name}</button>
                  <button type="button" onClick={() => remove(f.name)} className="text-rose-400 hover:text-rose-600 ml-1">×</button>
                </span>
              ))}
            </div>
          </Collapsible>

          <Collapsible title="IDENTITÉ" defaultOpen>
            <RangeFilter label="Âge" bound={bounds.age} value={st.age} onChange={setRange('age')} suffix="ans" />
            <ChipGroup label="Sexe" options={[['H', 'Hongre'], ['F', 'Femelle'], ['M', 'Mâle']]} value={st.sexe} onToggle={toggle('sexe')} />
            <div>
              <FieldLabel>Particularité</FieldLabel>
              <Chip active={st.gris} onClick={() => setSt((s) => ({ ...s, gris: !s.gris }))}>Gris</Chip>
            </div>
          </Collapsible>

          <Collapsible title="ÉQUIPEMENTS">
            <ChipGroup label="Déferrage" options={DEFERRE_OPTS} value={st.deferre} onToggle={toggle('deferre')} />
            <ChipGroup label="" options={[['_dpf', 'Déferré des 4 pour la première fois']]} value={[]} onToggle={() => {}} locked />
            <ChipGroup label="Œillères" options={OEILLERES_OPTS} value={st.oeilleres} onToggle={toggle('oeilleres')} />
            <ChipGroup label="" options={[['_opf', 'Porte pour la première fois des œillères']]} value={[]} onToggle={() => {}} locked />
            <ChipGroup label="Accessoires" options={[['_lang', 'Attache langue'], ['_bonnet', 'Bonnet']]} value={[]} onToggle={() => {}} locked />
          </Collapsible>

          <Collapsible title="LES PARTICIPANTS">
            <TextFilter label="Nom du cheval" value={st.nomCheval} onChange={setText('nomCheval')} />
            <TextFilter label="Nom du jockey" value={st.nomJockey} onChange={setText('nomJockey')} />
            <TextFilter label="Nom de l'entraîneur" value={st.nomEntraineur} onChange={setText('nomEntraineur')} />
            <TextFilter label="Nom du propriétaire" value={st.nomProprietaire} onChange={setText('nomProprietaire')} />
            <TextFilter label="Nom de la mère" value="" onChange={() => {}} locked />
            <TextFilter label="Nom du père" value="" onChange={() => {}} locked />
            <div>
              <FieldLabel>Configuration de l'équipe</FieldLabel>
              <div className="flex flex-col gap-1.5">
                <Chip active={has(st.config, 'JE')} onClick={() => toggle('config')('JE')}>Le jockey est aussi l'entraîneur</Chip>
                <Chip active={has(st.config, 'JEP')} onClick={() => toggle('config')('JEP')}>Le jockey est à la fois l'entraîneur et le propriétaire</Chip>
                <LockedRow>Monté par le même jockey</LockedRow>
                <LockedRow>A changé d'entraîneur</LockedRow>
                <LockedRow>A changé de propriétaire</LockedRow>
              </div>
            </div>
          </Collapsible>

          <Collapsible title="PARTICIPATION">
            <div>
              <FieldLabel>Avis de l'entraîneur</FieldLabel>
              <div className="flex flex-wrap gap-1.5">
                {['Positif', 'Neutre', 'Négatif'].map((l) => <Chip key={l} locked>{l}</Chip>)}
              </div>
            </div>
            <div>
              <FieldLabel>Performances</FieldLabel>
              <div className="flex flex-col gap-1.5">
                <Chip active={has(st.perf, 'PREMIER')} onClick={() => toggle('perf')('PREMIER')}>1er à sa dernière course</Chip>
                <Chip active={has(st.perf, 'TOP3_5')} onClick={() => toggle('perf')('TOP3_5')}>Top 3 lors de ses 5 dernières courses</Chip>
                <LockedRow>Tenant du titre de l'édition précédente</LockedRow>
                <LockedRow>Supplémenté</LockedRow>
              </div>
            </div>
            <div>
              <FieldLabel>Dernière course du cheval</FieldLabel>
              <div className="flex flex-wrap gap-1.5">
                <Chip active={has(st.derniere, 'ACTIF')} onClick={() => toggle('derniere')('ACTIF')}>Actif (&lt;30j)</Chip>
                <Chip active={has(st.derniere, 'RENTREE')} onClick={() => toggle('derniere')('RENTREE')}>Rentrée (≥90j)</Chip>
              </div>
            </div>
            <RangeFilter label="Poids du cheval" bound={bounds.poids} value={st.poids} onChange={setRange('poids')} suffix="kg" step={0.5} />
            <RangeFilter label="Valeur Handicap" bound={bounds.valeur} value={st.valeur} onChange={setRange('valeur')} />
            <RangeFilter label="Corde" bound={bounds.corde} value={st.corde} onChange={setRange('corde')} />
          </Collapsible>

          <Collapsible title="CE QUI A CHANGÉ PAR RAPPORT À SA DERNIÈRE COURSE" locked>
            <FieldLabel>Handicap de poids</FieldLabel>
            <div className="flex flex-wrap gap-1.5">
              {['A pris entre 0,5 et 2,5 kg', 'A pris au moins 3 kg', 'A perdu entre 0,5 et 2,5 kg', 'A perdu au moins 3 kg'].map((l) => <Chip key={l} locked>{l}</Chip>)}
            </div>
            <FieldLabel>Valeur Handicap</FieldLabel>
            <div className="flex flex-wrap gap-1.5">
              {['A pris entre 0,5 et 2,5', 'A pris au moins 3', 'A perdu entre 0,5 et 2,5', 'A perdu au moins 3'].map((l) => <Chip key={l} locked>{l}</Chip>)}
            </div>
            <FieldLabel>Catégorie de la course</FieldLabel>
            <div className="flex flex-wrap gap-1.5"><Chip locked>Descend de catégorie</Chip></div>
            <FieldLabel>Équipements</FieldLabel>
            <div className="flex flex-col gap-1.5">
              <LockedRow>Était ferré des quatre, mais ne l'est plus</LockedRow>
              <LockedRow>Ne portait pas d'œillères, mais en porte aujourd'hui</LockedRow>
            </div>
          </Collapsible>

          <Collapsible title="CHEVAL" defaultOpen>
            <div>
              <FieldLabel>Records</FieldLabel>
              <div className="flex flex-col gap-1.5">
                <LockedRow>Les 3 chevaux ayant le meilleur record sur la distance de sa course du jour</LockedRow>
                <LockedRow>Les 3 chevaux ayant le meilleur record au regard de chaque course</LockedRow>
              </div>
            </div>
            <div>
              <FieldLabel>Retard de gains</FieldLabel>
              <LockedRow>Chevaux ayant un retard de gains sur les 12 derniers mois glissants</LockedRow>
            </div>
            <div className="text-[11px] font-semibold text-muted uppercase pt-1">Sur les 12 derniers mois glissants</div>
            <RangeFilter label="Nombre de courses" bound={bounds.courses} value={st.courses} onChange={setRange('courses')} />
            <RangeFilter label="Nombre de victoires" bound={bounds.vict} value={st.vict} onChange={setRange('vict')} />
            <RangeFilter label="Nombre de places" bound={bounds.places} value={st.places} onChange={setRange('places')} />
            <RangeFilter label="Taux victoire" bound={[0, 100]} value={st.txVict} onChange={setRange('txVict')} suffix="%" />
            <RangeFilter label="Taux placé" bound={[0, 100]} value={st.txPlace} onChange={setRange('txPlace')} suffix="%" />
            <RangeFilter label="Taux disqualification" bound={[0, 100]} value={[0, 100]} onChange={() => {}} locked suffix="%" />
            <RangeFilter label="Gains" bound={[0, 100]} value={[0, 100]} onChange={() => {}} locked />
            <div className="text-[11px] font-semibold text-muted uppercase pt-1">Sur cet hippodrome</div>
            <RangeFilter label="Nombre de courses – Hippodrome" bound={bounds.hCourses} value={st.hCourses} onChange={setRange('hCourses')} />
            <RangeFilter label="Nombre de victoires – Hippodrome" bound={bounds.hVict} value={st.hVict} onChange={setRange('hVict')} />
            <RangeFilter label="Nombre de places – Hippodrome" bound={bounds.hPlaces} value={st.hPlaces} onChange={setRange('hPlaces')} />
            <RangeFilter label="Taux victoire – Hippodrome" bound={[0, 100]} value={st.hTxVict} onChange={setRange('hTxVict')} suffix="%" />
            <RangeFilter label="Taux placé – Hippodrome" bound={[0, 100]} value={st.hTxPlace} onChange={setRange('hTxPlace')} suffix="%" />
            <div className="text-[11px] font-semibold text-muted uppercase pt-1">Sur les conditions du jour</div>
            {['Taux victoire dans la spécialité', 'Taux placé dans la spécialité', 'Taux victoire sur le type de piste', 'Taux placé sur le type de piste', 'Taux victoire sur le type de terrain', 'Taux placé sur le type de terrain'].map((l) => (
              <RangeFilter key={l} label={l} bound={[0, 100]} value={[0, 100]} onChange={() => {}} locked suffix="%" />
            ))}
          </Collapsible>

          <Collapsible title="JOCKEY" locked><LockedStatBlock /></Collapsible>
          <Collapsible title="ENTRAÎNEUR" locked><LockedStatBlock /></Collapsible>
          <Collapsible title="PROPRIÉTAIRE" locked><LockedStatBlock /></Collapsible>
          <Collapsible title="CE CHEVAL AVEC CE JOCKEY" locked><LockedStatBlock /></Collapsible>
          <Collapsible title="CE JOCKEY AVEC CET ENTRAÎNEUR" locked><LockedStatBlock /></Collapsible>
        </div>
      )}
    </section>
  )
}
