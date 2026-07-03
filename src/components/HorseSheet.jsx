// Fiche cheval style Equidia : panneau identité vert à gauche, analyses à droite.
// Identité + historique = données RÉELLES PMU (participants + performances-detaillees).
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { getParticipants, getPerformances, extractIdentity, extractHorseHistory, disciplineLabel, getFullPastRace, isGalop } from '../services/pmu.js'
import { deepHistory, historyConfigured } from '../services/history.js'
import { getHorse, upsertHorse, getDescendants } from '../services/horsesDB.js'
import { isFollowed, toggleFollow, onWatchlistChange, getNotes, addNote, editNote, deleteNote } from '../services/watchlist.js'
import { ratingsForHorse, onRatingsChange } from '../services/ratings.js'
import { turfoStats, bzhCourse, trackingData } from '../services/external.js'
import { fgHorseEngagements } from '../services/engagements.js'
import { horseStats, radarProfile, preferredConditions, conditionVerdicts, classMove, reductionKmSeconds, fmtReductionKm, trotSpeedIndex, aggregateStyle } from '../services/stats.js'
import { euros, ordinal } from '../utils/format.js'
import { isoToPmu } from '../utils/dates.js'
import { useApp } from './AppContext.jsx'
import { Section, Spinner, EmptyState, PosBadge, Badge, Casaque, PersonName, HorseName } from './ui.jsx'
import { PositionsLine, Bars, ProfileRadar } from './charts.jsx'
import DeepHistory from './DeepHistory.jsx'
import RaceHistory from './RaceHistory.jsx'

const histKey = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')

// Famille de discipline du cheval (true=galop, false=trot, null=indéterminé),
// d'après son historique PMU authentique (apparié par PMU) + sa race. Sert à
// écarter un homonyme de l'autre famille dans l'index (keyé par nom seul).
function horseFamily(hist, race) {
  const g = (hist || []).filter((h) => isGalop(h.discipline)).length
  const t = (hist || []).filter((h) => h.discipline && !isGalop(h.discipline)).length
  if (g !== t) return g > t
  if (/trott?eur/i.test(race || '')) return false
  if (/sang|arabe|aqps/i.test(race || '')) return true
  return null
}

// Une perf de l'index Supabase -> ligne d'historique (format HistoryTable +
// PastRaceField). Moins de détail que PMU (pas de terrain/allocation/écart) mais
// permet de DÉPASSER le plafond de 10 courses de l'API PMU. 100 % réel.
function indexRowToHist(p, nom) {
  const iso = (p.date || '').slice(0, 10)
  const d = iso ? new Date(iso + 'T12:00:00') : null
  return {
    id: `idx-${histKey(nom)}-${iso}-${histKey(p.hippodrome)}`,
    date: d ? d.toLocaleDateString('fr-FR') : '—',
    iso,
    hippodrome: p.hippodrome || '—',
    discipline: p.discipline || '',
    type: disciplineLabel(p.discipline),
    distance: p.distance || null,
    terrain: '—',
    nbPartants: p.nbPartants || null,
    position: p.rang ?? null,
    corde: null,
    jockey: p.jockey || '—',
    ecart: p.rang === 1 ? 'Vainqueur' : '',
    nomPrix: '',
    allocation: null,
    field: [{ nom, itsHim: true }], // suffit à getFullPastRace pour valider la course
    fromIndex: true,
  }
}

// Contexte (pmuDate/R/C) d'une course DÉJÀ COURUE connue du cheval, reconstruit
// depuis coursesConnues (id "JJMMAAAA-R{n}C{n}"). Garantit des performances réelles,
// contrairement à mem.perfCtx qui peut pointer une course future (sans perfs).
function ctxFromKnownRace(mem) {
  const c = mem?.coursesConnues?.[0]
  const m = c?.id && String(c.id).match(/^(\d{8})-R(\d+)C(\d+)$/)
  return m ? { pmuDate: m[1], R: +m[2], C: +m[3] } : null
}

export default function HorseSheet({ nom, perfCtx }) {
  const { pop, openHorse } = useApp()
  const mem = getHorse(nom)
  // Priorité : contexte explicite (clic depuis une course) > course finie connue
  // (fiable pour l'historique) > dernier perfCtx mémorisé (peut être une course future)
  // > contexte reconstruit depuis l'index PMU (cheval jamais croisé localement).
  const baseCtx = perfCtx || ctxFromKnownRace(mem) || mem?.perfCtx || null
  const [idxCtx, setIdxCtx] = useState(null)
  const ctx = baseCtx || idxCtx

  const [identity, setIdentity] = useState(null)
  const [history, setHistory] = useState(null)
  const [bzh, setBzh] = useState(null)
  const [loading, setLoading] = useState(!!ctx)
  const [probing, setProbing] = useState(!baseCtx && historyConfigured())
  const [, force] = useState(0)
  useEffect(() => onWatchlistChange(() => force((x) => x + 1)), [])

  // Cheval ouvert SANS contexte local (ex. trouvé via la recherche « index PMU
  // complet ») : sa dernière course indexée fournit le pmuDate/R/C manquant →
  // l'identité et l'historique réels PMU se chargent comme pour un cheval connu.
  useEffect(() => {
    setIdxCtx(null)
    if (baseCtx || !historyConfigured()) { setProbing(false); return }
    let dead = false
    setProbing(true)
    deepHistory('cheval', nom).then((res) => {
      if (dead) return
      const p = res.available ? (res.perfs || []).find((x) => x.date && x.r != null && x.c != null) : null
      if (p) setIdxCtx({ pmuDate: isoToPmu(String(p.date).slice(0, 10)), R: p.r, C: p.c })
      setProbing(false)
    }).catch(() => !dead && setProbing(false))
    return () => { dead = true }
  }, [nom]) // eslint-disable-line react-hooks/exhaustive-deps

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
      // PMU plafonne coursesCourues à 10 → on prolonge avec l'index Supabase
      // (courses plus anciennes que les 10 de PMU). S'active dès que l'index est
      // configuré ET alimenté (node server/indexer.mjs) ; sinon ne change rien.
      // L'index est keyé par nom seul → filtre la famille du cheval pour écarter
      // un homonyme (trotteur vs galopeur).
      if (historyConfigured()) {
        deepHistory('cheval', nom, { galop: horseFamily(hist, id?.race) }).then((res) => {
          if (dead || !res.available || !res.perfs?.length) return
          const seen = new Set(hist.map((h) => `${h.iso}|${histKey(h.hippodrome)}`))
          const extra = res.perfs
            .map((p) => indexRowToHist(p, nom))
            .filter((r) => r.iso && !seen.has(`${r.iso}|${histKey(r.hippodrome)}`))
          if (!extra.length) return
          setHistory([...hist, ...extra].sort((a, b) => (b.iso || '').localeCompare(a.iso || '')))
        }).catch(() => {})
      }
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
  const preferred = useMemo(() => preferredConditions(stats), [stats])
  const verdicts = useMemo(() => conditionVerdicts(hist, ctx || {}), [hist, ctx])
  const cls = useMemo(() => classMove(hist, ctx?.allocation), [hist, ctx])
  const horseGalop = useMemo(() => horseFamily(hist, id?.race), [hist, id])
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

      {/* Notification « à suivre » : un tracking McLloyd récent l'a vu finir fort */}
      {horseGalop !== false && <TrackingFollowBanner hist={hist} nom={nom} />}

      <div className="grid lg:grid-cols-[320px_1fr] gap-4 items-start">
        {/* Panneau identité (style Equidia) */}
        <div className="card overflow-hidden">
          <div className="banner-green px-4 py-4">
            <div className="flex items-center gap-3">
              {id?.casaque && (
                <div className="shrink-0 rounded-md bg-white/95 p-1.5 shadow">
                  <Casaque url={id.casaque} alt={`Casaque ${nom}`} size="h-12 w-12" />
                </div>
              )}
              <div className="min-w-0">
                <div className="heading text-2xl font-semibold flex items-center gap-2 truncate">🏆 {nom}</div>
                {id && (
                  <div className="text-white/80 text-sm mt-0.5">
                    {id.age != null ? `${id.age} ans` : ''} {id.sexe ? `/ ${sexeLabel(id.sexe)}` : ''}
                  </div>
                )}
              </div>
            </div>
          </div>
          {loading && <Spinner label="Identité PMU…" />}
          {!loading && !id && probing && <Spinner label="Recherche dans l'index PMU…" />}
          {!loading && !id && !probing && (
            <div className="p-4 text-sm text-muted">
              Identité indisponible : ce cheval n'apparaît ni dans une course chargée, ni dans l'index PMU.
            </div>
          )}
          {id && (
            <dl className="grid grid-cols-2 text-sm">
              <IdCell t="Jockey" v={id.jockey && id.jockey !== '—' ? <PersonName nom={id.jockey} kind="jockey" /> : id.jockey} />
              <IdCell t="Entraîneur" v={id.entraineur && id.entraineur !== '—' ? <PersonName nom={id.entraineur} kind="entraineur" /> : id.entraineur} />
              <IdCell t="Âge / Sexe" v={id.age != null ? `${id.age} / ${sexeLabel(id.sexe)}` : sexeLabel(id.sexe)} />
              <IdCell t="Musique" v={id.musique} mono />
              <IdCell t="Propriétaire" v={id.proprietaire} />
              <IdCell t="Éleveur" v={id.eleveur} />
              <IdCell t="Robe" v={id.robe} />
              <IdCell t="Race" v={id.race} />
              <IdCell t="Père" v={pediLink(id.pere, openHorse)} />
              <IdCell t="Mère" v={pediLink(id.mere, openHorse)} />
              <IdCell t="Père de la mère" v={pediLink(id.pereMere, openHorse)} wide />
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

          {/* Engagements à venir déclarés (France Galop — galop uniquement) */}
          <EngagementsSection nom={nom} id={id} galop={horseGalop} />

          {/* Descendance connue (chevaux dont celui-ci est un parent) */}
          <DescendanceSection nom={nom} openHorse={openHorse} />

          {/* Conditions : prédilection + verdict sur la course du jour */}
          <ConditionsPanel preferred={preferred} verdicts={verdicts} cls={cls} hasHistory={stats.courses >= 4} />

          {/* Style de course (meneur/suiveur/finisseur) déduit des commentaires */}
          <RunningStylePanel hist={hist} nom={nom} />

          {/* Historique réel — cartes façon PMU/Equidia (onglets Courses/Victoires/Places) */}
          <Section title="Dernières performances">
            <RaceHistory hist={hist} nom={nom} loading={loading} tabs />
          </Section>

          {/* Historique profond depuis notre index PMU (Supabase) */}
          <DeepHistory kind="cheval" name={nom} galop={horseGalop} />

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

          {/* Mes notes de course (notations) où ce cheval était engagé */}
          <CourseNotesSection nom={nom} knownCourseIds={(mem?.coursesConnues || []).map((c) => c.id)} />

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

// Valeur de pedigree cliquable : ouvre la fiche du parent si le nom est réel.
function pediLink(nom, openHorse) {
  if (!nom || nom === '—') return '—'
  return <HorseName nom={nom} onClick={() => openHorse(nom)} />
}

// Descendance : chevaux connus de la base dont celui-ci est un parent.
// Les chevaux suivis sont remontés en tête. Masqué si aucune descendance connue.
function DescendanceSection({ nom, openHorse }) {
  const [, force] = useState(0)
  useEffect(() => onWatchlistChange(() => force((x) => x + 1)), [])
  const list = useMemo(
    () => getDescendants(nom).sort((a, b) => (isFollowed(b.nom) ? 1 : 0) - (isFollowed(a.nom) ? 1 : 0)),
    [nom]
  )
  if (!list.length) return null
  const nbSuivis = list.filter((d) => isFollowed(d.nom)).length
  return (
    <Section title="🌱 Descendance" right={
      <Badge className="bg-green-soft text-green">
        {list.length} connu{list.length > 1 ? 's' : ''}{nbSuivis ? ` · ${nbSuivis} suivi${nbSuivis > 1 ? 's' : ''}` : ''}
      </Badge>
    }>
      <div className="flex flex-wrap gap-2">
        {list.map((d) => (
          <div key={d.nom} className="rounded-md border border-line bg-page px-3 py-2 flex items-center gap-2 text-sm">
            <HorseName nom={d.nom} onClick={() => openHorse(d.nom)} />
            <span className="text-muted text-xs">
              {d.relation}{d.dernierePosition ? ` · dern. ${ordinal(d.dernierePosition)}` : ''}
            </span>
          </div>
        ))}
      </div>
    </Section>
  )
}

// --- Engagements à venir (France Galop) ---------------------------------------
// Engagements DÉCLARÉS à l'avance (statut VALABLE/PARTANT/FORFAIT…, clôtures, monte)
// lus sur la fiche cheval France Galop via le serveur. 1 requête légère → on charge
// automatiquement (cache 3 h). Galop uniquement : pour un trotteur (galop === false)
// ou si le cheval est introuvable côté FG, la section est masquée.
const engStatutUI = (s) => {
  const t = (s || '').toUpperCase()
  if (/PARTANT/.test(t)) return { cls: 'bg-green text-white', label: s }
  if (/VALABLE/.test(t) && !/NON/.test(t)) return { cls: 'bg-green-soft text-green', label: s }
  if (/FORFAIT|ANNUL|ELIMIN|RACHAT|NON VALABL|SUPPL/.test(t)) return { cls: 'bg-rose-50 text-rose-700', label: s }
  return { cls: 'bg-page text-muted border border-line', label: s || '—' }
}
// Date FR « JJ/MM/AAAA » -> minuit local (pour comparer/trier), ou NaN.
const engDate = (s) => {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s || '')
  return m ? new Date(+m[3], +m[2] - 1, +m[1]).getTime() : NaN
}

function EngagementsSection({ nom, id, galop }) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const annee = id?.age != null ? new Date().getFullYear() - id.age : undefined
  const sexe = (id?.sexe || '').charAt(0).toUpperCase() || undefined

  useEffect(() => {
    // Trotteur confirmé : France Galop ne le couvre pas, on n'interroge même pas.
    if (galop === false) { setData(null); return }
    let dead = false
    setLoading(true)
    fgHorseEngagements(nom, { annee, sexe })
      .then((d) => { if (!dead) setData(d) })
      .finally(() => { if (!dead) setLoading(false) })
    return () => { dead = true }
  }, [nom, annee, sexe, galop])

  // À venir uniquement (FG renvoie aussi le passé), triés du plus proche au plus loin.
  const today = useMemo(() => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime() }, [])
  const upcoming = useMemo(() => {
    if (!data?.found) return []
    return (data.engagements || [])
      .filter((e) => { const t = engDate(e.date); return Number.isNaN(t) || t >= today })
      .sort((a, b) => (engDate(a.date) || 0) - (engDate(b.date) || 0))
  }, [data, today])

  if (loading && !data) {
    return <Section title="📅 Engagements à venir"><Spinner label="France Galop…" /></Section>
  }
  // Rien d'exploitable (trotteur, cheval introuvable FG, source indispo) → masqué.
  if (!data || !data.available || !data.found) return null

  return (
    <Section
      title="📅 Engagements à venir"
      right={<Badge className="bg-green-soft text-green">✓ France Galop{upcoming.length ? ` · ${upcoming.length}` : ''}</Badge>}
    >
      {!upcoming.length ? (
        <div className="text-sm text-muted">Aucun engagement à venir déclaré sur France Galop.</div>
      ) : (
        <ul className="divide-y divide-line border-t border-line -mb-1">
          {upcoming.map((e, i) => {
            const ui = engStatutUI(e.statut)
            return (
              <li key={`${e.date}-${e.prix}-${i}`} className="py-2.5 flex items-start gap-3">
                <span className="shrink-0 text-center w-12">
                  <span className="block text-sm font-semibold text-green-deep">{(e.date || '').slice(0, 5)}</span>
                  <span className="block text-[10px] text-muted">{(e.date || '').slice(6)}</span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold truncate">{e.hippodrome || '—'}</span>
                  <span className="block text-xs text-muted truncate">
                    {e.prixUrl
                      ? <a href={e.prixUrl} target="_blank" rel="noreferrer" className="hover:text-green hover:underline">{e.prix}</a>
                      : e.prix}
                  </span>
                  {(e.monte || e.dateClot || e.clotSuiv1) && (
                    <span className="block text-[10px] text-muted mt-0.5">
                      {e.monte && <>🏇 {e.monte}</>}
                      {e.monte && (e.dateClot || e.clotSuiv1) && ' · '}
                      {e.dateClot && <>clôture {e.dateClot}</>}
                      {e.clotSuiv1 && <> · {e.clotSuiv1}{e.clotSuiv2 ? ` / ${e.clotSuiv2}` : ''}</>}
                    </span>
                  )}
                </span>
                <span className={`chip text-[10px] shrink-0 ${ui.cls}`}>{ui.label}</span>
              </li>
            )
          })}
        </ul>
      )}
    </Section>
  )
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

// --- Conditions : prédilection + verdict sur la course du jour ----------------
const VERDICT_UI = {
  ideal: { icon: '✅', cls: 'bg-green text-white', word: 'idéale' },
  good: { icon: '👍', cls: 'bg-green-soft text-green', word: 'favorable' },
  neutral: { icon: '➖', cls: 'bg-page text-muted border border-line', word: 'sans préférence' },
  bad: { icon: '⚠️', cls: 'bg-rose-50 text-rose-700', word: 'défavorable' },
  unknown: { icon: '❔', cls: 'bg-page text-muted border border-line', word: 'inédite' },
}
const pct = (x) => Math.round((x || 0) * 100)

function PrefRow({ label, p }) {
  if (!p) return null
  return (
    <div className="flex items-center gap-2 text-sm flex-wrap">
      <span className="text-xs text-muted w-24">{label}</span>
      <span className="font-semibold text-green-deep">{p.label}</span>
      <span className="text-xs text-muted">· {p.podiums}/{p.runs} placé{p.wins ? ` · ${p.wins} V` : ''} ({pct(p.tauxPodium)} %)</span>
    </div>
  )
}

function ConditionsPanel({ preferred, verdicts, cls, hasHistory }) {
  const hasPref = preferred && (preferred.distance || preferred.terrain || preferred.hippodrome)
  const showCls = cls && cls.dir !== 'stable'
  const showToday = !!verdicts || showCls
  if (!hasPref && !showToday) return null
  return (
    <Section title="Conditions">
      {showToday && (
        <div className="space-y-1.5 mb-3">
          <div className="text-xs font-semibold text-muted uppercase">Sur les conditions de la course du jour</div>
          {verdicts?.verdicts.map((v) => {
            const ui = VERDICT_UI[v.status] || VERDICT_UI.neutral
            return (
              <div key={v.dim} className="flex items-center gap-2 text-sm flex-wrap">
                <span className={`chip text-[11px] ${ui.cls}`}>{ui.icon} {v.label} {ui.word}</span>
                <span className="text-muted">{v.value}</span>
                {v.runs > 0
                  ? <span className="text-xs text-muted">· {v.podiums}/{v.runs} placé{v.wins ? ` · ${v.wins} V` : ''} ({pct(v.rate)} %)</span>
                  : <span className="text-xs text-muted">· jamais couru dans ces conditions</span>}
              </div>
            )
          })}
          {showCls && (
            <div className="flex items-center gap-2 text-sm flex-wrap">
              <span className={`chip text-[11px] ${cls.dir === 'up' ? 'bg-rose-50 text-rose-700' : 'bg-green-soft text-green'}`}>
                {cls.dir === 'up' ? '📈 Montée de catégorie' : '📉 Descente de catégorie'}
              </span>
              <span className="text-xs text-muted">allocation {euros(cls.allocation)} vs médiane {euros(cls.reference)} de ses {cls.n} dernières sorties</span>
            </div>
          )}
          {verdicts && (
            <div className="text-[10px] text-muted">Comparé à sa moyenne de {pct(verdicts.baseline)} % de places sur tout son historique réel.</div>
          )}
        </div>
      )}
      {hasPref && (
        <div className="space-y-1">
          <div className="text-xs font-semibold text-muted uppercase">Conditions de prédilection</div>
          <PrefRow label="Distance" p={preferred.distance} />
          <PrefRow label="Terrain" p={preferred.terrain} />
          <PrefRow label="Hippodrome" p={preferred.hippodrome} />
          {!hasHistory && <div className="text-[10px] text-muted">Échantillon limité — à confirmer sur plus de courses.</div>}
        </div>
      )}
    </Section>
  )
}

// --- Style de course (meneur / suiveur / finisseur) ---------------------------
// PMU n'expose aucune position de passage : le style se déduit du commentaire
// d'après-course, qui n'est PAS dans le fetch perfs (1 requête/course passée via
// getFullPastRace). On le calcule donc à la demande, avec barre de progression.
const MAX_STYLE_RACES = 15 // borne le coût (requêtes throttlées 1/s côté PMU)
const STYLE_UI = {
  meneur: { icon: '🚀', label: 'Meneur', cls: 'bg-rose-50 text-rose-700', bar: 'bg-rose-400', desc: 'fait la course en tête / aux avant-postes' },
  suiveur: { icon: '🎯', label: 'Suiveur', cls: 'bg-gold-soft text-gold-deep', bar: 'bg-gold', desc: 'évolue dans le peloton, au contact des leaders' },
  finisseur: { icon: '🏁', label: 'Finisseur', cls: 'bg-green-soft text-green', bar: 'bg-green', desc: 'temporise à l’arrière puis revient fort' },
}

// Notification « à suivre » : croise les courses GALOP récentes du cheval avec les
// sectionnels McLloyd (France Galop). Si l'une d'elles l'a vu finir nettement plus
// fort que son rang (closer / finisseur lancé tard), on l'affiche en haut de fiche.
// Borné aux 3 dernières courses galop pour rester léger (chaque course = 1
// reconstruction PMU + 1 lecture de tracking, le tout en cache). Silencieux sinon.
const TRACK_CHECK_RACES = 3
const nkName = (s) => String(s || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Z0-9]/g, '')

function TrackingFollowBanner({ hist, nom }) {
  const [found, setFound] = useState(null)
  const deadRef = useRef(false)
  const races = useMemo(
    () => (hist || []).filter((h) => h.iso && isGalop(h.discipline)).slice(0, TRACK_CHECK_RACES),
    [hist]
  )

  useEffect(() => {
    deadRef.current = false
    setFound(null)
    if (!races.length) return
    const key = nkName(nom)
    ;(async () => {
      for (const race of races) {
        if (deadRef.current) return
        let ref
        try { ref = (await getFullPastRace(race))?.ref } catch { continue }
        if (!ref?.code || ref.C == null) continue
        let t
        try { t = await trackingData(ref.pmuDate, ref.code, ref.C) } catch { continue }
        if (deadRef.current) return
        if (!t?.available) continue // course non équipée tracking (hors Premium)
        const me = (t.runners || []).find((r) => nkName(r.cheval) === key)
        if (me?.closer) {
          setFound({ runner: me, race, course: t.course })
          return // on s'arrête au plus récent
        }
      }
    })()
    return () => { deadRef.current = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [races, nom])

  if (!found) return null
  const { runner, race, course } = found
  const when = race.iso ? race.iso.split('-').reverse().join('/') : ''
  return (
    <div className="card border-l-4 border-green bg-green-soft/40 px-4 py-3">
      <div className="flex items-start gap-3">
        <span className="text-2xl leading-none">🔎</span>
        <div className="text-sm">
          <div className="font-semibold text-green-deep">À suivre — a fini plus fort que son rang</div>
          <p className="text-green-deep/90 mt-0.5">
            Au tracking de <b>{course?.titre || race.hippodrome}</b>{when ? ` (${when})` : ''}, {nom} a signé la{' '}
            <b>{runner.finishSpeedRank}ᵉ meilleure vitesse de fin</b> (dernier 600m {runner.derniers600m})
            tout en terminant <b>{runner.rang}ᵉ</b> — finisseur lancé trop tard / enfermé, à racheter.
          </p>
          <p className="text-[11px] text-muted mt-1">Sectionnels McLloyd · France Galop · 100 % données réelles.</p>
        </div>
      </div>
    </div>
  )
}

function RunningStylePanel({ hist, nom }) {
  const [state, setState] = useState('idle') // idle | running | done
  const [progress, setProgress] = useState({ done: 0, total: 0 })
  const [result, setResult] = useState(null)
  const deadRef = useRef(false)
  useEffect(() => () => { deadRef.current = true }, [])
  // Réinitialise quand on change de cheval (le composant est réutilisé).
  useEffect(() => { setState('idle'); setResult(null); setProgress({ done: 0, total: 0 }) }, [nom])

  const races = useMemo(() => (hist || []).filter((h) => h.iso).slice(0, MAX_STYLE_RACES), [hist])
  if (!races.length) return null

  const analyze = async () => {
    deadRef.current = false
    setState('running')
    setProgress({ done: 0, total: races.length })
    const comments = []
    for (let i = 0; i < races.length; i++) {
      if (deadRef.current) return
      try {
        const res = await getFullPastRace(races[i])
        const c = res?.field?.find((f) => f.itsHim)?.commentaire
        if (c) comments.push(c)
      } catch { /* course introuvable : on l'ignore */ }
      if (deadRef.current) return
      setProgress({ done: i + 1, total: races.length })
    }
    setResult(aggregateStyle(comments))
    setState('done')
  }

  return (
    <Section
      title="Style de course"
      right={state === 'done' && result?.classified
        ? <span className="text-xs text-muted">{result.classified} commentaire{result.classified > 1 ? 's' : ''} sur {progress.total} course{progress.total > 1 ? 's' : ''}</span>
        : null}
    >
      {state === 'idle' && (
        <div className="flex items-center gap-3 flex-wrap">
          <button className="btn-green text-sm" onClick={analyze}>
            🏇 Analyser le style ({races.length} course{races.length > 1 ? 's' : ''})
          </button>
          <span className="text-xs text-muted">
            Déduit des commentaires d'après-course PMU · ~{races.length} s la 1re fois
          </span>
        </div>
      )}

      {state === 'running' && (
        <div className="space-y-2">
          <div className="text-sm text-muted">Lecture des commentaires… {progress.done}/{progress.total}</div>
          <div className="h-2 rounded-full bg-page overflow-hidden">
            <div className="h-full bg-green transition-all" style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }} />
          </div>
        </div>
      )}

      {state === 'done' && result && (
        result.classified === 0 ? (
          <div className="text-sm text-muted">
            Style indéterminé : les commentaires disponibles ne décrivent pas clairement la position en course.
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center gap-2 flex-wrap">
              {result.mixed ? (
                <span className="chip text-sm bg-page text-green-deep border border-line">🔄 Profil polyvalent</span>
              ) : (
                <span className={`chip text-sm ${STYLE_UI[result.dominant].cls}`}>
                  {STYLE_UI[result.dominant].icon} {STYLE_UI[result.dominant].label}
                </span>
              )}
              <span className="text-xs text-muted">
                {result.mixed
                  ? 'plusieurs styles à égalité'
                  : STYLE_UI[result.dominant].desc}
              </span>
            </div>
            <div className="space-y-1.5">
              {['meneur', 'suiveur', 'finisseur'].map((k) => {
                const n = result.counts[k]
                const w = result.classified ? (n / result.classified) * 100 : 0
                return (
                  <div key={k} className="flex items-center gap-2 text-sm">
                    <span className="w-20 text-xs text-muted">{STYLE_UI[k].icon} {STYLE_UI[k].label}</span>
                    <div className="flex-1 h-2.5 rounded-full bg-page overflow-hidden">
                      <div className={`h-full ${STYLE_UI[k].bar}`} style={{ width: `${w}%` }} />
                    </div>
                    <span className="w-8 text-right text-xs text-muted">{n}</span>
                  </div>
                )
              })}
            </div>
            <div className="text-[10px] text-muted">
              Style établi sur la position de départ décrite dans le commentaire de course (source Geny via PMU).
            </div>
          </div>
        )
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
  // TurfOStats = compte non configuré → quasi toujours indisponible : on masque
  // entièrement (pas de message permanent). Les stats turf.bzh prennent le relais.
  if (!data || !data.available) return null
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

// Notes de course (notations « Ma note de course ») où ce cheval figurait parmi
// les partants. Lecture seule ici : la saisie/édition se fait sur la fiche course.
function CourseNotesSection({ nom, knownCourseIds }) {
  const { openCourse } = useApp()
  const [, force] = useState(0)
  useEffect(() => onRatingsChange(() => force((x) => x + 1)), [])
  const notes = useMemo(
    () => ratingsForHorse(nom, knownCourseIds).sort((a, b) => (b.pmuDate || '').localeCompare(a.pmuDate || '')),
    [nom, knownCourseIds]
  )
  if (!notes.length) return null

  const fmtDate = (d) => (d && d.length === 8 ? `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}` : d || '')
  // Heure dérivée de la date (début de journée) : la note ne concerne que des
  // courses déjà courues, donc ce timestamp passé fait reconnaître la course comme
  // « terminée » par CourseView (qui charge alors l'arrivée).
  const heureFrom = (d) => (d && d.length === 8 ? new Date(+d.slice(4), +d.slice(2, 4) - 1, +d.slice(0, 2), 0, 1).getTime() : undefined)
  return (
    <Section
      title="📝 Mes notes de course"
      right={<Badge className="bg-green-soft text-green">{notes.length}</Badge>}
    >
      <ul className="space-y-2">
        {notes.map((r) => (
          <li key={raceKeyOf(r)} className="rounded-lg bg-page px-3 py-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <button
                className="text-sm font-semibold text-green-deep hover:text-green hover:underline text-left"
                onClick={() => openCourse({ pmuDate: r.pmuDate, R: r.R, C: r.C, hippodrome: r.hippodrome, libelle: r.libelle, heure: heureFrom(r.pmuDate) })}
                title="Ouvrir la course"
              >
                {fmtDate(r.pmuDate)} · R{r.R}C{r.C} · {r.hippodrome || '—'}
              </button>
              <span className="flex items-center gap-2">
                {r.stars ? <span className="text-gold text-sm" title={`${r.stars}/5`}>{'★'.repeat(r.stars)}</span> : null}
                {r.qualite && <span className="chip bg-green-soft text-green text-[11px]">{r.qualite}</span>}
              </span>
            </div>
            {r.libelle && <div className="text-xs text-muted truncate">{r.libelle}</div>}
            {r.comment && r.comment.trim() && <div className="text-sm mt-1 whitespace-pre-wrap">{r.comment}</div>}
          </li>
        ))}
      </ul>
    </Section>
  )
}

const raceKeyOf = (r) => `${r.pmuDate}-R${r.R}C${r.C}`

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
