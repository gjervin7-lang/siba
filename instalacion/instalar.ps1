# Instala SIBA como tareas de Windows: el servidor arranca al encender la PC y se respalda cada día.
# Ejecutar en PowerShell como Administrador, desde la carpeta del proyecto:
#   powershell -ExecutionPolicy Bypass -File instalacion\instalar.ps1 -Respaldos "C:\Users\Oficina\Google Drive\SIBA respaldos"
param(
  [Parameter(Mandatory = $true)][string]$Respaldos,
  [string]$HoraRespaldo = "12:30"
)
$ErrorActionPreference = "Stop"
$raiz = Split-Path -Parent $PSScriptRoot

if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw "Falta Node.js 22 LTS: instalelo desde nodejs.org y vuelva a abrir PowerShell." }
$v = (node -v).TrimStart("v").Split(".")
if ([int]$v[0] -lt 22 -or ([int]$v[0] -eq 22 -and [int]$v[1] -lt 13)) { throw "Se necesita Node.js 22.13 o más reciente (tiene $(node -v))." }

New-Item -ItemType Directory -Force -Path $Respaldos | Out-Null

# Servidor: al encender la PC, sin límite de tiempo, aunque nadie haya iniciado sesión
$accion = New-ScheduledTaskAction -Execute "cmd.exe" -Argument "/c `"$PSScriptRoot\siba-servidor.bat`"" -WorkingDirectory $raiz
$ajustes = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
Register-ScheduledTask -TaskName "SIBA servidor" -Action $accion -Trigger (New-ScheduledTaskTrigger -AtStartup) `
  -Settings $ajustes -User "SYSTEM" -RunLevel Highest -Force | Out-Null

# Respaldo: todos los días, con el usuario actual (para poder escribir en su carpeta de Google Drive)
$accionR = New-ScheduledTaskAction -Execute "cmd.exe" -Argument "/c `"`"$PSScriptRoot\siba-respaldo.bat`" `"$Respaldos`"`"" -WorkingDirectory $raiz
$ajustesR = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries
Register-ScheduledTask -TaskName "SIBA respaldo" -Action $accionR -Trigger (New-ScheduledTaskTrigger -Daily -At $HoraRespaldo) `
  -Settings $ajustesR -User "$env:USERDOMAIN\$env:USERNAME" -RunLevel Limited -Force | Out-Null

# Que la PC no se suspenda con el servidor encendido
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0

Start-ScheduledTask -TaskName "SIBA servidor"
Start-Sleep -Seconds 5
try { Invoke-WebRequest -UseBasicParsing http://localhost:3000/login | Out-Null; Write-Host "SIBA funcionando en http://localhost:3000" -ForegroundColor Green }
catch { Write-Host "SIBA no respondió todavía. Revise logs\siba.log" -ForegroundColor Yellow }
Write-Host "Respaldo diario a las $HoraRespaldo en: $Respaldos"
