// Onglet Média : actualités & pronostics de la presse spécialisée, scrapés en
// réel depuis plusieurs sources (Equidia, Paris-Turf, At The Races) + liens
// directs. Deux niveaux de lecture :
//   1. « Partants du jour dans la presse » — on croise les titres d'articles avec
//      les chevaux et jockeys RÉELLEMENT engagés aujourd'hui (programme PMU), pour
//      remonter directement ce qui concerne les courses du jour. Cliquable vers la
//      fiche cheval / la fiche personne.
//   2. Le flux complet de la presse (toutes sources), filtrable.
// Règle « zéro donnée inventée » : une source en échec est simplement absente
// (jamais de contenu fabriqué) ; un article ne « concerne un partant » que si son
// titre cite vraiment ce nom.
import { useEffect, useMemo, useRef, useState } from 'react'
import { mediaEquidia, mediaParisTurf, mediaAttheraces } from '../services/external.js'
import { EQUIDIA_GRAND_DIRECT } from '../services/equidia.js'
import { getProgramme, flattenProgramme, getParticipants, normParticipant } from '../services/pmu.js'
import { emptyRoster, addParticipants, matchArticles } from '../services/pressMatch.js'
import { toPmuDate, hhmm } from '../utils/dates.js'
import { useApp } from '../components/AppContext.jsx'
import { Section, Spinner, EmptyState, HorseName } from '../components/ui.jsx'

const LIENS = [
  { label: '📺 Le Grand Direct', url: EQUIDIA_GRAND_DIRECT, hint: 'Multiplex des courses du jour' },
  { label: '📰 Paris-Turf', url: 'https://www.paris-turf.com/', hint: 'Pronostics & actualités presse' },
  { label: '🏇 Equidia Actualités', url: 'https://www.equidia.fr/actualites', hint: 'Reportages & analyses' },
  { label: '📊 Geny', url: 'https://www.geny.com/', hint: 'Partants, stats & actu' },
  { label: '🇬🇧 At The Races', url: 'https://www.attheraces.com/news', hint: 'Actu écurie (UK, anglais)' },
]

// Couleur de pastille par source.
const SOURCE_STYLE = {
  Equidia: 'bg-green-soft text-green',
  'Paris-Turf': 'bg-gold-soft text-gold-deep',
  'At The Races': 'bg-blue-50 text-blue-700',
}

export default function Media() {
  const [sources, setSources] = useState([]) // [{name, articles}]
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState('Tous')

  useEffect(() => {
    let dead = false
    Promise.allSettled([mediaEquidia(), mediaParisTurf(), mediaAttheraces()])
      .then((results) => {
        if (dead) return
        const ok = results
          .map((r) => (r.status === 'fulfilled' ? r.value : null))
          .filter((d) => d?.available && d.articles?.length)
          .map((d) => ({ name: d.articles[0]?.source || d.source, articles: d.articles }))
        setSources(ok)
      })
      .finally(() => !dead && setLoading(false))
    return () => { dead = true }
  }, [])

  const allArticles = useMemo(() => sources.flatMap((s) => s.articles), [sources])

  const articles = useMemo(() => {
    return filter === 'Tous' ? allArticles : allArticles.filter((a) => (a.source || '') === filter)
  }, [allArticles, filter])

  const available = sources.length > 0
  const names = sources.map((s) => s.name)

  return (
    <div className="space-y-4">
      <h2 className="heading text-lg text-green-deep">Média — actu & pronostics presse</h2>

      <PartantsPresse allArticles={allArticles} articlesLoading={loading} />

      <Section title="Toute l'actu & les pronostics de la presse">
        {loading && <Spinner label="Chargement des articles…" />}

        {!loading && !available && (
          <EmptyState
            icon="📰"
            title="Actualités indisponibles pour le moment"
            hint="Les sources presse sont injoignables ou ont changé de structure. Réessaie plus tard ou utilise les liens directs ci-dessous."
          />
        )}

        {!loading && available && (
          <>
            <div className="flex flex-wrap gap-2 mb-3">
              {['Tous', ...names].map((name) => (
                <button
                  key={name}
                  onClick={() => setFilter(name)}
                  className={`chip text-xs transition ${filter === name ? 'bg-green text-white' : 'bg-page text-muted border border-line hover:bg-green-soft'}`}
                >
                  {name}
                  {name !== 'Tous' && (
                    <span className="ml-1 opacity-70">{sources.find((s) => s.name === name)?.articles.length}</span>
                  )}
                </button>
              ))}
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {articles.map((a) => (
                <a
                  key={a.lien}
                  href={a.lien}
                  target="_blank"
                  rel="noreferrer"
                  className="group card overflow-hidden hover:shadow-lg transition flex flex-col"
                >
                  {a.image && (
                    <div className="aspect-video overflow-hidden bg-page">
                      <img
                        src={a.image}
                        alt=""
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        onError={(e) => { const w = e.currentTarget.parentElement; if (w) w.style.display = 'none' }}
                        className="w-full h-full object-cover group-hover:scale-105 transition"
                      />
                    </div>
                  )}
                  <div className="p-3 flex-1 flex flex-col gap-1.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className={`chip text-[10px] ${SOURCE_STYLE[a.source] || 'bg-page text-muted border border-line'}`}>{a.source}</span>
                      {a.categorie && <span className="chip bg-page text-muted border border-line text-[10px]">{a.categorie}</span>}
                      {a.translated && (
                        <span className="chip bg-blue-50 text-blue-700 text-[10px]" title={a.titreOrig ? `Original : ${a.titreOrig}` : 'Traduit automatiquement'}>
                          🌐 traduit
                        </span>
                      )}
                    </div>
                    <span className="font-semibold text-sm leading-snug group-hover:text-green" title={a.titreOrig || undefined}>{a.titre}</span>
                  </div>
                </a>
              ))}
            </div>

            <div className="mt-3 text-xs text-muted">
              {articles.length} article{articles.length > 1 ? 's' : ''} · sources : {names.join(', ')} · scraping réel, pas de contenu inventé.
            </div>
          </>
        )}
      </Section>

      <Section title="Liens directs">
        <div className="flex flex-wrap gap-2">
          {LIENS.map((l) => (
            <a key={l.url} href={l.url} target="_blank" rel="noreferrer" className="btn-ghost text-sm" title={l.hint}>
              {l.label}
            </a>
          ))}
        </div>
        <p className="mt-3 text-xs text-muted">
          💡 Les déclarations de dernière minute (forfaits, changements de jockey, état du terrain, météo) sont affichées
          directement sur chaque fiche course.
        </p>
      </Section>
    </div>
  )
}

// Section « ce que dit la presse sur les partants du jour ». Construit le roster
// des engagés du jour (programme PMU → participants de chaque course, en
// concurrence limitée) puis remonte les articles dont le titre cite un de ces noms.
function PartantsPresse({ allArticles, articlesLoading }) {
  const { openHorse, openPerson } = useApp()
  const pmuDate = useMemo(() => toPmuDate(), [])
  const rosterRef = useRef(emptyRoster())
  const [tick, setTick] = useState(0) // bump à chaque course recensée → recalcule les correspondances
  const [scan, setScan] = useState({ done: 0, total: 0, running: true })

  useEffect(() => {
    let dead = false
    const cancel = { v: false }
    rosterRef.current = emptyRoster()
    setTick(0)
    setScan({ done: 0, total: 0, running: true })

    ;(async () => {
      let courses = []
      try {
        const prog = await getProgramme(pmuDate)
        courses = flattenProgramme(prog).courses
      } catch {
        if (!dead) setScan({ done: 0, total: 0, running: false })
        return
      }
      if (dead) return
      setScan({ done: 0, total: courses.length, running: courses.length > 0 })
      if (!courses.length) return

      const queue = [...courses]
      let done = 0
      // Pool de workers (concurrence limitée) : chaque participants est mis en
      // cache (client + serveur), donc les visites suivantes sont quasi gratuites.
      const worker = async () => {
        while (queue.length && !cancel.v) {
          const c = queue.shift()
          try {
            const data = await getParticipants(pmuDate, c.R, c.C)
            const parts = (data?.participants || []).map(normParticipant)
            addParticipants(rosterRef.current, parts, {
              R: c.R, C: c.C, hippodrome: c.hippodrome, heure: c.heureDepart, discipline: c.discipline,
            })
          } catch { /* course sans partants publiés : ignorée */ }
          if (cancel.v || dead) return
          done++
          setScan({ done, total: courses.length, running: done < courses.length })
          setTick((t) => t + 1)
        }
      }
      await Promise.all(Array.from({ length: 6 }, worker))
      if (!dead) setScan((s) => ({ ...s, running: false }))
    })()

    return () => { dead = true; cancel.v = true }
  }, [pmuDate])

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const matched = useMemo(() => matchArticles(allArticles, rosterRef.current), [allArticles, tick])

  const busy = articlesLoading || (scan.running && matched.length === 0)
  const pct = scan.total ? Math.round((scan.done / scan.total) * 100) : 0

  return (
    <Section
      title="📰 Partants du jour dans la presse"
      right={
        scan.total > 0 && scan.running ? (
          <span className="text-[11px] text-muted">recensement {scan.done}/{scan.total} ({pct}%)</span>
        ) : matched.length > 0 ? (
          <span className="text-[11px] text-muted">{matched.length} article{matched.length > 1 ? 's' : ''}</span>
        ) : null
      }
    >
      {busy && <Spinner label="Croisement presse × partants du jour…" />}

      {!busy && matched.length === 0 && (
        <EmptyState
          icon="🔍"
          title="Aucun partant du jour cité dans les titres de presse"
          hint="Les titres d'articles ne mentionnent pour l'instant aucun cheval ni jockey engagé aujourd'hui. Le flux complet de la presse reste disponible ci-dessous."
        />
      )}

      {matched.length > 0 && (
        <>
          <div className="space-y-2.5">
            {matched.map((a) => (
              <div key={a.lien} className="rounded-xl border border-line p-3 hover:shadow-sm transition">
                <div className="flex items-center gap-1.5 flex-wrap mb-1">
                  <span className={`chip text-[10px] ${SOURCE_STYLE[a.source] || 'bg-page text-muted border border-line'}`}>{a.source}</span>
                  {a.categorie && <span className="chip bg-page text-muted border border-line text-[10px]">{a.categorie}</span>}
                  {a.translated && <span className="chip bg-blue-50 text-blue-700 text-[10px]">🌐 traduit</span>}
                </div>
                <a href={a.lien} target="_blank" rel="noreferrer" className="font-semibold text-sm leading-snug hover:text-green hover:underline" title={a.titreOrig || undefined}>
                  {a.titre}
                </a>
                <div className="flex flex-wrap items-center gap-1.5 mt-2">
                  {a.matchedHorses.map((h) => (
                    <span key={`h-${h.nom}`} className="chip bg-green-soft text-green text-[11px]" title={courseHint(h.courses)}>
                      🐎 <HorseName nom={h.nom} onClick={() => openHorse(h.nom, { perfCtx: ctxOf(pmuDate, h.courses) })} />
                    </span>
                  ))}
                  {a.matchedJockeys.map((j) => (
                    <button
                      key={`j-${j.nom}`}
                      onClick={() => openPerson('jockey', j.nom)}
                      className="chip bg-gold-soft text-gold-deep text-[11px] hover:bg-gold/30 transition"
                      title={courseHint(j.courses)}
                    >
                      🧢 {j.nom}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs text-muted">
            Titres de presse citant un cheval ou un jockey engagé aujourd'hui. Clique un nom pour ouvrir sa fiche.
            {scan.running && ' Recensement des partants en cours…'}
          </p>
        </>
      )}
    </Section>
  )
}

// Contexte de perf (1re course référencée) pour ouvrir la fiche cheval « en situation ».
const ctxOf = (pmuDate, courses) => {
  const c = courses?.[0]
  return c ? { pmuDate, R: c.R, C: c.C } : undefined
}

// Info-bulle listant les courses où le nom est engagé aujourd'hui.
const courseHint = (courses) =>
  (courses || [])
    .map((c) => `R${c.R}C${c.C} ${c.hippodrome}${c.heure ? ` · ${hhmm(c.heure)}` : ''}`)
    .join('\n')
