// Onglet Média : actualités & pronostics de la presse spécialisée (Equidia,
// scraping réel) + liens directs. Conforme à la règle « zéro donnée inventée » :
// si la source échoue, la section est masquée avec un message clair.
import { useEffect, useState } from 'react'
import { mediaEquidia } from '../services/external.js'
import { EQUIDIA_GRAND_DIRECT } from '../services/equidia.js'
import { Section, Spinner, EmptyState } from '../components/ui.jsx'

const LIENS = [
  { label: '📺 Le Grand Direct', url: EQUIDIA_GRAND_DIRECT, hint: 'Multiplex des courses du jour' },
  { label: '📰 Paris-Turf', url: 'https://www.paris-turf.com/', hint: 'Pronostics & actualités presse' },
  { label: '🏇 Equidia Actualités', url: 'https://www.equidia.fr/actualites', hint: 'Reportages & analyses' },
  { label: '📊 Geny', url: 'https://www.geny.com/', hint: 'Partants, stats & actu' },
  { label: '🇬🇧 At The Races', url: 'https://www.attheraces.com/', hint: 'Actu écurie (UK, anglais)' },
]

export default function Media() {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let dead = false
    mediaEquidia()
      .then((d) => !dead && setData(d))
      .finally(() => !dead && setLoading(false))
    return () => { dead = true }
  }, [])

  return (
    <div className="space-y-4">
      <h2 className="heading text-lg text-green-deep">Média — actu & pronostics presse</h2>

      <Section title="Actualités & pronostics de la presse (Equidia)">
        {loading && <Spinner label="Chargement des articles…" />}
        {!loading && !data?.available && (
          <EmptyState
            icon="📰"
            title="Actualités indisponibles pour le moment"
            hint="La source presse (Equidia) est injoignable ou a changé de structure. Réessaie plus tard ou utilise les liens directs ci-dessous."
          />
        )}
        {!loading && data?.available && (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {data.articles.map((a) => (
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
                <div className="p-3 flex-1 flex flex-col gap-1">
                  {a.categorie && <span className="chip bg-green-soft text-green text-[10px] self-start">{a.categorie}</span>}
                  <span className="font-semibold text-sm leading-snug group-hover:text-green">{a.titre}</span>
                </div>
              </a>
            ))}
          </div>
        )}
        {data?.available && (
          <div className="mt-3 text-xs text-muted">Source : {data.source} · {data.articles.length} articles · scraping réel, pas de contenu inventé.</div>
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
