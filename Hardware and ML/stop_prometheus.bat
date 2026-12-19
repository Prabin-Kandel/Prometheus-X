@echo off
rem Double-click this file to stop Prometheus (app.py and the LoRa bridge).
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'app\.py|serial_bridge_lora\.py' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
echo Prometheus stopped. You can close the leftover windows.
timeout /t 3 >nul
