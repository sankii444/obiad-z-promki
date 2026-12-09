# Rejestruje w Harmonogramie zadań Windows zadanie "Obiad z Promki - oferty":
# codziennie o 9:30 uruchamia tools\daily_update.py przez pythonw.exe (bez okna): odczyt nowych gazetek
# przez lokalny OmniRoute, a gdy oferty się zmienią - commit app/data/offers.json i git push (GitHub Pages).
# 9:30, bo darmowe dzienne limity Gemini odnawiają się o północy czasu pacyficznego (9:00 w Polsce).
# StartWhenAvailable: jeśli komputer był wyłączony o tej godzinie, zadanie ruszy zaraz po włączeniu.
# Zadanie nie budzi uśpionego komputera.
# Inna godzina:  .\tools\install_daily_task.ps1 -At '07:00'
# Usunięcie:     Unregister-ScheduledTask -TaskName 'Obiad z Promki - oferty' -Confirm:$false
param([string]$At = '09:30')
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$pythonw = Join-Path $root '.venv\Scripts\pythonw.exe'
$script = Join-Path $root 'tools\daily_update.py'
if (-not (Test-Path $pythonw)) { throw "Brak $pythonw - najpierw utwórz środowisko .venv (README)" }
$action = New-ScheduledTaskAction -Execute $pythonw -Argument "`"$script`"" -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -Daily -At $At
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit (New-TimeSpan -Hours 5) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName 'Obiad z Promki - oferty' -Action $action -Trigger $trigger -Settings $settings `
    -Description 'Obiad z Promki: codzienny odczyt gazetek i publikacja ofert na GitHub Pages (tools\daily_update.py, log w logs\)' -Force |
    Select-Object TaskName, State
