// Préchargement des chunks lazy. Sur iPhone/PWA, le 1er clic sur un onglet attendait
// un aller-retour réseau (téléchargement + parse du chunk) → latence + flash du
// spinner Suspense. On déclenche les import() en arrière-plan pendant les temps morts
// (requestIdleCallback), et à l'appui du doigt (pointerdown) avant que le clic ne se
// déclenche. import() dédoublonne : rappeler un loader déjà résolu est gratuit, donc
// le clic réutilise le chunk déjà en cache navigateur — navigation instantanée.

// Source unique des loaders : réutilisée par App.jsx (lazy) ET le préchargement, pour
// garantir que l'on précharge EXACTEMENT le chunk que lazy() demandera.
export const load = {
  // Onglets (petits) d'abord.
  recherche: () => import('../tabs/Search.jsx'),
  hommeschevaux: () => import('../tabs/HommeChevaux.jsx'),
  baisses: () => import('../tabs/BaisseCote.jsx'),
  racheter: () => import('../tabs/Racheter.jsx'),
  malchance: () => import('../tabs/Malchance.jsx'),
  majournee: () => import('../tabs/MaJournee.jsx'),
  platia: () => import('../tabs/PlatIA.jsx'),
  debuts: () => import('../tabs/Debuts.jsx'),
  engagements: () => import('../tabs/Engagements.jsx'),
  media: () => import('../tabs/Media.jsx'),
  papier: () => import('../tabs/Papier.jsx'),
  journal: () => import('../tabs/Journal.jsx'),
  data: () => import('../tabs/Data.jsx'),
  // Vues empilées (certaines tirent recharts, ~113 kB gzip) en dernier.
  CourseView: () => import('../components/CourseView.jsx'),
  RaceCard: () => import('../components/RaceCard.jsx'),
  HorseSheet: () => import('../components/HorseSheet.jsx'),
  PersonSheet: () => import('../components/PersonSheet.jsx'),
  ArchivedRace: () => import('../components/ArchivedRace.jsx'),
  ReunionRecap: () => import('../components/ReunionRecap.jsx'),
}

const idle = (fn) =>
  typeof requestIdleCallback === 'function' ? requestIdleCallback(fn, { timeout: 2000 }) : setTimeout(fn, 200)

let started = false
// Précharge tous les chunks, un par un pendant les temps morts (sans bloquer le thread
// ni saturer le réseau d'un coup). Idempotent.
export function prefetchAll() {
  if (started) return
  started = true
  const thunks = Object.values(load)
  const next = (i) => {
    if (i >= thunks.length) return
    thunks[i]().catch(() => {}).finally(() => idle(() => next(i + 1)))
  }
  idle(() => next(0))
}

// Précharge un onglet précis immédiatement (au survol/à l'appui, avant le clic).
export function prefetchTab(id) {
  try { load[id]?.() } catch { /* best-effort */ }
}
