@echo off
REM Rafraichit l'index PMU (table pmu_perf dans Supabase) sur les 3 derniers jours :
REM aujourd'hui + hier + avant-hier, pour rattraper les arrivees reglees tardivement.
REM L'upsert (onConflict date,r,c,num) rend la reexecution idempotente.
REM A lancer chaque soir via le Planificateur de taches (apres les courses).
REM Necessite SUPABASE_URL + SUPABASE_SERVICE_KEY dans .env.
cd /d "C:\Users\louka\EquiAnalyse-v2"
echo ==== %DATE% %TIME% : rafraichissement index PMU (--days 3) ==== >> "%USERPROFILE%\equianalyse-index.log"
"D:\node.exe" --env-file=.env server\indexer.mjs --days 3 >> "%USERPROFILE%\equianalyse-index.log" 2>&1
echo ==== fin (code %ERRORLEVEL%) ==== >> "%USERPROFILE%\equianalyse-index.log"
