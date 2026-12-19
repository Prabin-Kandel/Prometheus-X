@echo off
rem Double-click this file to start Prometheus: app.py first, then the LoRa bridge on COM13.
rem Close the Arduino Serial Monitor first. To stop, close the two windows that open.
cd /d "%~dp0"
start "Prometheus app.py" cmd /k py app.py
timeout /t 5 /nobreak >nul
start "Prometheus LoRa bridge" cmd /k py serial_bridge_lora.py COM13
timeout /t 3 /nobreak >nul
start "" http://127.0.0.1:5000
