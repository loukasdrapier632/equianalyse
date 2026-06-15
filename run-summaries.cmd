@echo off
REM Genere les resumes IA d'AVANT-COURSE (courses pas encore courues) du jour et
REM les pousse dans Supabase. Lance chaque matin par le Planificateur de taches.
REM Le script summarize.mjs detecte tout seul claude.exe (~/.local/bin).
cd /d "C:\Users\louka\EquiAnalyse-v2"
echo ==== %DATE% %TIME% : generation resumes IA (--upcoming) ==== >> "%USERPROFILE%\equianalyse-summaries.log"
"D:\node.exe" --env-file=.env server\summarize.mjs --upcoming >> "%USERPROFILE%\equianalyse-summaries.log" 2>&1
echo ==== fin (code %ERRORLEVEL%) ==== >> "%USERPROFILE%\equianalyse-summaries.log"
