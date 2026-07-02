# EquiAnalyse v2 🏇

Application web de suivi et d'analyse des courses hippiques, thème Equidia
(bandeaux vert foncé, cartes blanches, accents or). **100 % données réelles** :
aucune donnée simulée, jamais.

## Lancer

```bash
npm install
npm run dev        # serveur API (:8787) + interface (:5173)
```

Ouvrir http://localhost:5173.

Production locale : `npm run build` puis `npm start` (sert l'app sur :8787).

## Sources de données

| Source | Usage | Si indisponible |
|---|---|---|
| **PMU Turfinfo** (API officielle) | Programme, partants, cotes, arrivées, rapports, pedigree, historique réel | Message d'erreur + dernières données en cache |
| **turf.bzh** (scraping serveur) | ELO cheval/jockey/entraîneur, prédictions IA, stats jockey/entraîneur, évolution ELO | Section masquée avec message |
| **turfostats.com** (best-effort) | Stats entraîneur/jockey | Section masquée (site gaté derrière connexion) |
| **turfdata.fr** (best-effort) | Stats de corde | Section masquée (SPA sans API publique) |
| France Galop | **Abandonné** — le pedigree et les gains viennent de PMU | — |

Pièges PMU connus (gérés dans `src/services/pmu.js`) :
- `hippodrome`, `robe`, `pays` sont parfois des **objets** → toujours passer par `lbl()`
- les gains sont en **centimes** → ÷100
- les poids sont en **hectogrammes** → ÷10
- l'endpoint `/ordreArrivee` renvoie 400 → l'arrivée est lue dans le **détail de course**
- `rapports-definitifs` exige `?specialisation=INTERNET`
- dans une musique, `0` = non placé (10e+), pas une victoire

## Architecture

- `server/index.mjs` — Express : proxy PMU (1 req/s, cache mémoire), scrapers
  turf.bzh / turfostats / turfdata, jeton secret (`ACCESS_TOKEN`), front statique en prod
- `src/services/` — `pmu.js` (extraction), `external.js` (sources scrapées),
  `stats.js` (stats calculées sur l'historique réel), `score.js` (score de confiance,
  poids renormalisés sur les composantes disponibles), `horsesDB.js` (mémoire chevaux),
  `watchlist.js`, `journal.js` (paris fictifs réglés sur rapports réels), `ratings.js`,
  `odds.js` (mouvements de cotes), `storage.js` (adapter localStorage → Supabase plus tard)
- `src/tabs/` — Aujourd'hui, Ma journée, Recherche, Homme/Chevaux, Baisses,
  À racheter, Malchance, Analyse IA (Plat IA), Engagements, Média, Papier,
  Journal, Data
- `src/components/` — CourseView (+ Confrontations directes via l'index PMU),
  HorseSheet (fiche style Equidia), PersonSheet, ArchivedRace, WatchlistPanel,
  CommandPalette (Ctrl+K), RaceRating, charts Recharts

## Déploiement (FAIT — Render.com)

Déployé sur **https://equianalyse.onrender.com** (plan gratuit, réveil ~30-60 s).
- Accès par lien secret `?token=…` (env `ACCESS_TOKEN`, valeur hors git).
- Chaque `git push origin main` (dépôt github.com/loukasdrapier632/equianalyse) redéploie.
- Données perso multi-appareils : Supabase branché dans `src/services/storage.js`
  (client unique partagé : `src/services/supabase.js`).

## Tests

```bash
npm test   # vitest — extracteurs PMU, musique, score de confiance
```
