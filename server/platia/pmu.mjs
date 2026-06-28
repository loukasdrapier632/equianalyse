// Client API PMU Turfinfo (rest/client/61) : programme, participants, perfs.
import { fetchExt } from './fetchext.mjs'

const BASE = 'https://online.turfinfo.api.pmu.fr/rest/client/61'

// dateISO « 2026-06-13 » → format PMU « 13062026 ».
export function pmuDate(dateISO) {
  const [y, m, d] = dateISO.split('-')
  return `${d}${m}${y}`
}

export const getProgramme = (dateISO) =>
  fetchExt(`${BASE}/programme/${pmuDate(dateISO)}`, { ttlMs: 90e3, ns: 'pmu' })

export const getParticipants = (dateISO, R, C) =>
  fetchExt(`${BASE}/programme/${pmuDate(dateISO)}/R${R}/C${C}/participants`, { ttlMs: 300e3, ns: 'pmu' })

// Historique des partants : champ complet des courses passées avec écarts
// (sert au croisement des lignes / confrontations directes).
export const getPerformances = (dateISO, R, C) =>
  fetchExt(`${BASE}/programme/${pmuDate(dateISO)}/R${R}/C${C}/performances-detaillees/pretty`, {
    ttlMs: 12 * 3600e3,
    ns: 'pmu',
  }).catch(() => null)

// Détail d'une course : l'endpoint dédié /ordreArrivee renvoie 400, l'arrivée
// officielle (ordreArrivee + isArriveeDefinitive) est embarquée ici une fois la
// course terminée. PAS de cache : tant que l'arrivée n'est pas définitive on ne
// veut surtout pas figer un résultat provisoire (le règlement, lui, archive le
// définitif dans data/results/).
export const getCourseDetail = (dateISO, R, C) =>
  fetchExt(`${BASE}/programme/${pmuDate(dateISO)}/R${R}/C${C}`, { ns: 'pmu' })

// Rapports définitifs PMU (dividendes pour 1 €). `specialisation=INTERNET` est
// exigé par l'API sous peine de réponse vide.
export const getRapportsDefinitifs = (dateISO, R, C) =>
  fetchExt(`${BASE}/programme/${pmuDate(dateISO)}/R${R}/C${C}/rapports-definitifs?specialisation=INTERNET`, {
    ns: 'pmu',
  }).catch(() => null)
