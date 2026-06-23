@echo off
REM Analyse EN LOT les courses (plat + trot + obstacle : scores + synthese IA
REM Claude locale), genere le digest « Ma Journee », puis pousse les JSON sur
REM GitHub -> Render redeploie et sert l'IA. A lancer EN LOCAL (le CLI claude
REM n'existe que sur ta machine, jamais sur Render).
REM
REM Usage :
REM   run-platia.cmd                       analyse aujourd'hui, toutes disciplines
REM   run-platia.cmd --discipline plat     restreint a plat (ou trot / obstacle)
REM   run-platia.cmd --date 2026-06-21     un jour precis
REM   run-platia.cmd --reunion 2           une seule reunion
REM   run-platia.cmd --force               re-analyse meme si deja en cache
REM Tous les arguments sont transmis tels quels a cron.mjs.
cd /d "C:\Users\louka\EquiAnalyse-v2"

echo ==================================================================
echo  %DATE% %TIME% : run-platia %*
echo ==================================================================
echo === Analyse Plat IA (peut prendre plusieurs minutes par course) ===
"D:\node.exe" server\platia\cron.mjs %*
if errorlevel 1 (
  echo.
  echo X L'analyse a echoue ^(code %ERRORLEVEL%^) : rien n'est pousse.
  exit /b %ERRORLEVEL%
)

echo.
echo === Envoi des analyses vers GitHub ^(Render^) ===
git add server/platia/data/analyses/*.json server/platia/data/digest/*.json server/platia/data/push-subs.json
git diff --cached --quiet
if errorlevel 1 (
  git commit -m "Analyses Plat IA du %DATE%"
  git push
  echo.
  echo OK : pousse. Render redeploie dans ~2-3 min, l'IA sera visible ensuite.
) else (
  echo Rien de nouveau a pousser ^(analyses deja a jour^).
)
