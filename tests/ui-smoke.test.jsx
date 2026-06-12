// Tests de rendu (smoke) : les nouvelles vues affichent bien des données
// réelles simulées au niveau du fetch — aucune navigation navigateur requise.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { AppProvider } from '../src/components/AppContext.jsx'
import { CordesExplorer } from '../src/components/CordesPanel.jsx'
import PersonSheet from '../src/components/PersonSheet.jsx'

const API = {
  '/api/turfdata/hippodromes': {
    available: true,
    hippodromes: [
      { libelle: 'Deauville', path: 'deauville', date_maj_cordes: '2026-06-01T00:00:00Z' },
      { libelle: 'Ajaccio', path: 'ajaccio', date_maj_cordes: null },
    ],
  },
  '/api/turfdata/cordes/deauville': {
    available: true,
    cordes: [
      { corde: 4, nbvictoires: 95, gains: 4119386 },
      { corde: 7, nbvictoires: 92, gains: 3048845 },
    ],
    parDistance: { I: [{ corde: 7, nbvictoires: 42, gains: 1052039 }] },
  },
  '/api/geny/search?q=LECOEUVRE': {
    available: true,
    results: [{ kind: 'jockey', id: 1098538, nom: 'Clément Lecoeuvre' }],
  },
  '/api/geny/fiche/jockey/1098538': {
    available: true,
    identity: { nom: 'Clément Lecoeuvre', metier: 'Jockey' },
    statistiques: {
      all: { courses: 907, victoires: 95, places3: 274, reussiteGagne: 10, reussitePlace3: 30, ecartGagnant: 0, rapportMoyenGagnant: 8.36, rapportMoyenPlace: 2.91, musique: '0p1p' },
      top5: null,
    },
    performances: [
      { date: '2026-06-12', hippodrome: 'Saint-Cloud', cheval: 'Flying Spur', rang: 1, etat: 'PARTANT', distance: 1400, terrain: 'BON', poids: 56.5, quinte: false },
      { date: '2026-06-10', hippodrome: 'Saint-Cloud', cheval: 'Autre', rang: 5, etat: 'PARTANT', distance: 1400, terrain: 'BON', poids: 57, quinte: false },
    ],
  },
  '/api/geny/jockey/1098538/listes': {
    available: true,
    chevaux: [{ nomCheval: 'Flying Spur', courses: 3, victoires: 2, places: 1, reussiteVictoires: '67%', reussitePlaces: '33%' }],
    entraineurs: [{ entraineur: 'F.-H. Graffard', idEntraineur: 1069014, courses: 98, victoires: 23, places: 30, reussiteVictoires: '23%', reussitePlaces: '30%' }],
    partants: [{ nomCheval: 'Watch The King', nomReunion: 'Compiègne', nomCourse: 'Prix des Hamadryades', dateParticipation: '06/13/2026 11:30', nomPersonne: 'F. Chappet' }],
  },
}

beforeEach(() => {
  localStorage.clear()
  global.fetch = vi.fn(async (url) => {
    const hit = API[String(url)]
    if (!hit) return { ok: false, status: 404, json: async () => ({}) }
    return { ok: true, status: 200, json: async () => hit }
  })
})

describe('CordesExplorer', () => {
  it('affiche le classement des cordes du premier hippodrome disponible', async () => {
    render(<AppProvider><CordesExplorer /></AppProvider>)
    expect(await screen.findByText('Corde 4')).toBeTruthy()
    expect(screen.getByText('Corde 7')).toBeTruthy()
    // Le filtre par catégorie I est proposé puisque présent dans la réponse.
    expect(screen.getByText('Intermédiaires')).toBeTruthy()
  })
})

describe('PersonSheet', () => {
  it('résout un nom PMU et affiche stats + ventilation + montes', async () => {
    render(<AppProvider><PersonSheet personKind="jockey" nom="C. LECOEUVRE" /></AppProvider>)
    expect(await screen.findByText('🏇 Clément Lecoeuvre')).toBeTruthy()
    // Stats 12 mois.
    expect(await screen.findByText('95 (10%)')).toBeTruthy()
    // Saint-Cloud apparaît dans la ventilation ET les dernières montes.
    expect((await screen.findAllByText('Saint-Cloud')).length).toBeGreaterThanOrEqual(2)
    // Listes associées.
    expect(await screen.findByText('F.-H. Graffard')).toBeTruthy()
    expect(await screen.findByText('Watch The King')).toBeTruthy()
  })
})
