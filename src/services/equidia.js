// Liens Equidia (replays). On ne peut pas deviner l'URL exacte d'une vidéo :
// on pointe vers la recherche/le direct Equidia — lien réel, pas d'iframe morte.
import { pmuToIso } from '../utils/dates.js'

export function equidiaCourseUrl(pmuDate, R, C) {
  // Deep-link RÉEL vers la course (la page du jour seule renvoie 404 ; /R/C = 200).
  return `https://www.equidia.fr/courses/${pmuToIso(pmuDate)}/R${R}/C${C}`
}

// Page replay PMU de la course (JJMMAAAA). Pas d'X-Frame-Options → embarquable en
// iframe ; la SPA y charge le lecteur replay (connexion PMU requise pour la vidéo).
export function pmuReplayUrl(pmuDate, R, C) {
  return `https://www.pmu.fr/turf/${pmuDate}/R${R}/C${C}`
}

export function equidiaSearchUrl(query) {
  return `https://www.equidia.fr/recherche?q=${encodeURIComponent(query)}`
}

// « Le Grand Direct » Equidia : direct multiplex des courses du jour.
export const EQUIDIA_GRAND_DIRECT = 'https://www.equidia.fr/direct'
