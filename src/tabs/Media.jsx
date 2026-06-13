// Onglet Média : actualités & pronostics de la presse spécialisée, scrapés en
// réel depuis plusieurs sources (Equidia, Paris-Turf, At The Races) + liens
// directs. Règle « zéro donnée inventée » : une source en échec est simplement
// absente de la liste (jamais de contenu fabriqué).
import { useEffect, useMemo, useState } from 'react'
import { mediaEquidia, mediaParisTurf, mediaAttheraces } from '../services/external.js'
import { EQUIDIA_GRAND_DIRECT } from '../services/equidia.js'
import { Section, Spinner, EmptyState } from '../components/ui.jsx'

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

  const articles = useMemo(() => {
    const all = sources.flatMap((s) => s.articles)
    return filter === 'Tous' ? all : all.filter((a) => (a.source || '') === filter)
  }, [sources, filter])

  const available = sources.length > 0
  const names = sources.map((s) => s.name)

  return (
    <div className="space-y-4">
      <h2 className="heading text-lg text-green-deep">Média — actu & pronostics presse</h2>

      <Section title="Actualités & pronostics de la presse">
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
