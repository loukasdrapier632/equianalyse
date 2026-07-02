# EquiAnalyse v2 — Passation (état au 12/06/2026, soir)

> **MAJ 03/07/2026** : l'app a beaucoup grandi depuis (13 onglets : Ma journée,
> Homme/Chevaux, Baisses, À racheter, Malchance, Analyse IA/Plat IA, Engagements,
> Média, Papier…, indexeur PMU → Supabase `pmu_perf`, push, PWA). Session du 03/07 :
> client Supabase unifié (`src/services/supabase.js`), fix date locale (`localISO`,
> fini le bug UTC après minuit), entités HTML FG décodées (`&euro;`), nouveau panneau
> **⚔️ Confrontations directes** dans CourseView (index PMU, `buildConfrontations`
> testé), **palette Ctrl+K** (chevaux + onglets), étoile Suivre dans Malchance.
> Le §5 ci-dessous est en partie obsolète (Supabase branché, head-to-head fait).

## 0. Contexte machine (IMPORTANT)
- **Le code vit dans `C:\Users\louka\EquiAnalyse-v2`** (PAS `D:\EquiAnalyse`, en lecture seule — toute commande doit faire `Set-Location C:\Users\louka\EquiAnalyse-v2` d'abord).
- L'ancienne v1 (`C:\Users\louka\EquiAnalyse`) est conservée comme référence mais **ne plus y toucher**.
- Stack : Vite + React 18 + Tailwind v3 + Recharts + Express. Node 24, npm 11, Windows 11.
- Commandes : `npm run dev` (serveur :8787 + front :5173), `npm test` (12 tests, tous verts), `npm run build`, `npm start` (prod locale).

## 1. Décisions validées (grill-me, ne pas re-discuter)
1. Rebuild from scratch car v1 : design pas fidèle + trop de données simulées.
2. **Thème clair Equidia** : bandeaux vert foncé (#0c3a2c→#0f5132), cartes blanches, or #f4c430, titres Oswald. Fait.
3. **Zéro donnée inventée** : pas de mockData ; si une source externe échoue → section masquée avec message clair.
4. **France Galop : abandonné définitivement** (pedigree/gains viennent de PMU `participants`). Ne pas le proposer.
5. Hébergement : **DÉPLOYÉ le 12/06/2026** sur Render.com gratuit. Dépôt : github.com/loukasdrapier632/equianalyse (privé ; attention, l'utilisateur a plusieurs comptes GitHub — c'est **loukasdrapier632**, pas loukasdrapier2-dev). URL : https://equianalyse.onrender.com — accès par lien secret `?token=…` (valeur dans `.env.token-secret`, hors git, et dans le dashboard Render env ACCESS_TOKEN). Vérifié : 403 sans token, app+PMU+Geny+TurfData OK depuis Render. Plan gratuit = endormissement après 15 min (réveil ~30-60 s).
6. Données perso (suivis/notes/journal/notations) : localStorage derrière un adapter (`src/services/storage.js`) → **Supabase à brancher au déploiement** pour le multi-appareils.
7. Priorité n°1 de l'utilisateur : onglet Aujourd'hui.

## 2. État : APP COMPLÈTE ET VÉRIFIÉE en navigateur
Tout fonctionne avec données réelles (testé le 12/06) :
- **Aujourd'hui** : programme PMU réel, statuts dynamiques, badge note de course.
- **CourseView** : partants réels (cotes, poids ÷10, corde, musique), badges ELO turf.bzh colorés, mouvement de cotes (odds.js, polling 2 min), arrivée officielle (vainqueur surligné), colonne Score EquiAnalyse togglable, 5 dernières courses dépliables par partant, notation étoiles+indicateurs+commentaire, lien Equidia.
- **HorseSheet** : panneau identité vert style Equidia (pedigree réel), 10 dernières courses cliquables (nav clavier), courbes positions + ELO réel, barres hippodrome/distance/terrain, radar, stats jockey/entraîneur réelles turf.bzh, notes personnelles CRUD, bouton Suivre.
- **Recherche** : autocomplétion sur horsesDB locale (alimentée auto).
- **Journal** : paris fictifs réglés automatiquement sur **rapports définitifs PMU réels** (testé : Gagnant 2€ → +13€ réels), KPIs, export CSV des notations.
- **Archives** : programme/résultats réels par date.
- **Data** : vue croisée (score = cote 35% + ELO 30% + musique 20% + historique 15%, **poids renormalisés sur composantes présentes**), table ELO+IA turf.bzh complète, classement ELO du jour (agrégé du cache), scatter Forme×ELO, **explorateur Meilleures cordes TurfData (les 115 hippodromes, global + catégories S/M/I/T/L)**.
- **Fiches jockey & entraîneur (PersonSheet)** : clic sur un nom dans CourseView ou recherche dans l'onglet Recherche → stats Geny 12 mois (toutes courses + Quinté/top5 : réussite, écarts, rapports moyens, musique), ventilation des ~100 dernières participations par hippodrome/distance/terrain/poids (cellules colorées style Turfomania), dernières montes, prochaines montes, chevaux + entraîneurs associés (12 mois, cross-navigation entraîneur→fiche).
- **CourseView** : panneau « Meilleures cordes à X » (TurfData), catégorie présélectionnée selon la distance de la course ; masqué si l'hippodrome n'a pas de stats.
- Suivi (étoiles or partout), WatchlistPanel (tri nom/ajout/prochaine course).
- 29 tests verts (pmu, persons/parsers Geny, smoke rendu PersonSheet+Cordes).

## 3. Savoir durement acquis — API & scraping (NE PAS REDÉCOUVRIR)
### PMU Turfinfo (via proxy serveur `/api/pmu/offline|online/...`)
- `hippodrome`/`robe`/`pays` parfois **objets** → `lbl()` dans `pmu.js`.
- Gains en **centimes** (÷100), poids en **hectogrammes** (÷10).
- **`/ordreArrivee` renvoie 400** → lire `ordreArrivee` dans le **détail de course** `programme/{date}/R{r}/C{c}` (+ `isArriveeDefinitive`). Ne JAMAIS cacher une arrivée vide (on throw pour empêcher le cache).
- `rapports-definitifs` exige **`?specialisation=INTERNET`** (le serveur forwarde ce param).
- Musique : `0` = non placé (10e+), pas une victoire ; D/T/A/R = incident (stats.js).
- Throttle 1 req/s par hôte côté serveur ; cache mémoire serveur (programme 90s, immuable 12h).

### turf.bzh (LA source ELO/IA — fonctionne !)
- Pages `https://www.turf.bzh/pronostics-pmu-{JJMMAAAA}-R{r}C{c}.html` contiennent `window.pageData.tableData` = JSON par cheval : `pointsCheval/Jockey/Trainer/Owner/Breeder` (ELO), `rating` (Note IA avec emoji), `Top1IA/Top2IA/Esp_Victoire/top4IA/top5IA` (probas, souvent null hors quinté), `tauxVictoire/tauxPlace`, `elo_one..elo_ten` (historique ELO, **0 = pas de score, filtré**), `jockeyStats`/`trainerStats` (objets : `races_count, win_rate, place_rate` en **fractions 0..1**), `summary`, `cote_bzh`.
- Extraction serveur : `extractTableData()` (appariement de crochets), entités HTML décodées par `deent()`. Endpoint : `/api/bzh/course/:date/:rc`. Cache client clé `bzh1:` TTL 6h.
- TurfOStats : gaté derrière connexion → best-effort, presque toujours `available:false`, section masquée, c'est VOULU.

### TurfData (cordes — FONCTIONNE, contrairement à ce qu'on croyait)
- La SPA Angular s'appuie sur une **API JSON publique** : `https://api.turfdata.fr/hippodromes` (libelle, path, date_maj_cordes — null = pas de stats) et `https://api.turfdata.fr/cordes?path={path}` → `{cordes:[{corde,nbvictoires,gains}], cordespardistance:{S,M,I,T,L}}` (Sprints/Mile/Intermédiaires/Tenue/Longue distance).
- Proxys serveur : `/api/turfdata/hippodromes`, `/api/turfdata/cordes/:path` (cache 12h). Front : `CordesPanel.jsx` (normHippo/findHippoPath pour mapper les noms PMU → path).

### Geny.com (fiches jockey/entraîneur — sans compte)
- **Recherche** : `geny.com/recherche?q=nom` (HTML) → liens `popUp('fr/jockey/ID')` + `<strong>Jockey - Nom</strong>`. Parsé par `parseGenySearch` (server/parsers.mjs).
- **Fiches nouvelles (Next.js)** : `geny.com/fr/jockey/:id` et `/fr/entraineur/:id`. Les données sont dans le payload flight `self.__next_f.push([1,"…"])` → réassembler les chunks (`nextFlightText`) puis découper `"statistiques":{all,top5}` et `"performances":[…]` (~**100 dernières participations** avec hippodrome, distance, typeEtatTerrain, pénétromètre, corde, poids, rang exact même >9e). Identité : `jsonLd` (jockeys) ou `<title>Profil X - Métier…</title>` (entraîneurs, pas de jsonLd).
- **Flux JSON ancien (jockeys uniquement)** : `geny.com/flux-donnees-fiche-jockey?id_jockey=ID&type=json&type_onglet=chevaux|entraineurs|partants` → chevaux montés (12 mois), entraîneurs associés (avec idEntraineur), prochaines montes. Le flux `fiche-entraineur` équivalent renvoie vide.
- Limites : sans compte, l'ancienne fiche n'affiche que 5 perfs ; la profondeur max accessible = les ~100 perfs du payload Next.js (≈ 7 semaines pour un jockey actif). L'UI l'affiche honnêtement (« N dernières courses · du… au… »).
- **Turfomania : INACCESSIBLE serveur** (Cloudflare managed challenge). Ne pas réessayer — c'était la source des tableaux multi-années 2024/2025/2026 voulus par l'utilisateur ; impossible sans navigateur. Canalturf accessible mais fiches pauvres ; iturf = quintés seulement.

## 4. Architecture (fichiers clés)
- `server/index.mjs` : token secret (env ACCESS_TOKEN, cookie), proxy PMU, scraper bzh/turfostats, API TurfData (cordes), Geny (search/fiche/listes), statique `dist/` si NODE_ENV=production.
- `server/parsers.mjs` : parseurs purs testables (`balancedJson`, `nextFlightText`, `parseGenySearch`, `parseGenyFiche`).
- `src/services/` : pmu.js (extracteurs `extractIdentity`, `extractHorseHistory`, `parseArrivee`, `parseEcart`, `normParticipant`), external.js (+ turfdata*, geny*), persons.js (`resolvePerson`, `perfBreakdown`, `pastRides`, `perfWindow`), stats.js (`horseStats`, `musiqueScore`, `formScore`), score.js (`confidenceScore`, `eloRank`), horsesDB.js, watchlist.js, journal.js, ratings.js, odds.js, storage.js, cache.js (préfixe `ea2:`), equidia.js.
- `src/components/` : AppContext (pile de vues : course/horse/person/archivedRace), CourseView, HorseSheet, PersonSheet, CordesPanel (CordesExplorer + CourseCordes), ArchivedRace, WatchlistPanel, RaceRating, Nav, ui.jsx, charts.jsx.
- `src/tabs/` : Today, Search (chevaux + annuaire Geny), Journal, Archives, Data.
- `tests/` : pmu.test.js, persons.test.js, ui-smoke.test.jsx — 29 tests verts.

## 5. RESTE À FAIRE (prochaine session)
1. **Supabase** (sync multi-appareils) : créer le projet Supabase (compte utilisateur requis), puis brancher dans `storage.js` (les 4 stores passent tous par `loadUser`/`saveUser`). Le déploiement Render lui-même est FAIT (cf. §1.5) ; chaque `git push origin main` redéploie automatiquement.
2. **Question ouverte (posée à l'utilisateur)** : profondeur des stats jockey/entraîneur. Sans compte, Geny plafonne à ~100 perfs. Options si l'utilisateur veut du multi-années façon Turfomania : (a) indexeur PMU incrémental côté serveur (lourd : ~70 req/jour d'historique, à throttler sur des semaines), (b) compte Geny gratuit créé par l'utilisateur + login serveur (fragile, à n'envisager que s'il le demande).
3. Idées non bloquantes : head-to-head entre partants (calculable depuis les `field` des historiques PMU), classements ELO jockeys/entraîneurs dans Data, code-splitting (bundle 660 kB), PWA mobile.
3. Pièges environnement : les tâches background PowerShell meurent avec la session → lancer le dev serveur via `Start-Process` détaché ou laisser l'utilisateur le faire. Le panneau Claude Preview ne marche pas (launch.json impossible sur D:\ en lecture seule) → vérifier via Chrome MCP sur http://localhost:5173.
