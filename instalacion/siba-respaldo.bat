@echo off
rem Respaldo diario. Uso: siba-respaldo.bat "carpeta de destino" (la tarea la crea instalar.ps1).
cd /d "%~dp0.."
if not exist logs mkdir logs
node --disable-warning=ExperimentalWarning scripts\respaldo.js --destino "%~1" >> logs\respaldo.log 2>&1
