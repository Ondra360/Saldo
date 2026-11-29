@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>nul
if errorlevel 1 (
  echo Pro spusteni Salda nainstalujte Node.js 24 z https://nodejs.org/
  pause
  exit /b 1
)
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)"
if errorlevel 1 (
  echo Aktualizujte Node.js na verzi 24 nebo novejsi.
  pause
  exit /b 1
)
if exist ".env" (
  node --env-file=.env scripts/local.mjs --open
) else (
  node scripts/local.mjs --open
)
if errorlevel 1 pause

