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
