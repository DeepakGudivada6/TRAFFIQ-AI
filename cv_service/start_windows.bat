@echo off
REM TRAFFIQ AI - Local Computer Vision Service Launcher (Windows / NVIDIA GPU or CPU)
cd /d "%~dp0"

if not exist ".venv\Scripts\python.exe" (
  echo [TRAFFIQ AI CV] Virtual environment not found in cv_service\.venv
  echo Run:
  echo   py -3.11 -m venv .venv
  echo   .venv\Scripts\Activate.ps1
  echo   pip install torch torchvision --index-url https://download.pytorch.org/whl/cu124
  echo   pip install -r requirements.txt
  pause
  exit /b 1
)

echo [TRAFFIQ AI CV] Checking OpenCV, Ultralytics YOLO, GPU, and weights...
".venv\Scripts\python.exe" test_cli.py --check
echo.
echo [TRAFFIQ AI CV] Starting local CV API on http://127.0.0.1:8001 ...
".venv\Scripts\python.exe" server.py
pause
