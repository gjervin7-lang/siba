@echo off
rem Mantiene SIBA encendido: si el programa se detiene, vuelve a arrancar a los 10 segundos.
cd /d "%~dp0.."
if not exist logs mkdir logs
set PORT=3000
:inicio
echo [%date% %time%] Iniciando SIBA >> logs\siba.log
node --disable-warning=ExperimentalWarning src\server.js >> logs\siba.log 2>&1
echo [%date% %time%] SIBA se detuvo, reiniciando en 10 s >> logs\siba.log
timeout /t 10 /nobreak > nul
goto inicio
