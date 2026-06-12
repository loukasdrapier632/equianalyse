// Liens Equidia (replays). On ne peut pas deviner l'URL exacte d'une vidéo :
// on pointe vers la recherche/le direct Equidia — lien réel, pas d'iframe morte.
import { pmuToIso } from '../utils/dates.js'

export function equidiaCourseUrl(pmuDate, R, C) {
  // Page courses du jour J sur Equidia (l'utilisateur y retrouve R/C).
  return `https://www.equidia.fr/courses/${pmuToIso(pmuDate)}`
}

export function equidiaSearchUrl(query) {
  return `https://www.equidia.fr/recherche?q=${encodeURIComponent(query)}`
}
