#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

if [ ! -x ".venv/bin/python" ]; then
  echo "[TRAFFIQ AI CV] Virtual environment not found in cv_service/.venv"
  echo "Run:"
  echo "  python3 -m venv .venv"
  echo "  source .venv/bin/activate"
  echo "  pip install -r requirements.txt"
  exit 1
fi

echo "[TRAFFIQ AI CV] Checking OpenCV, Ultralytics YOLO, GPU, and weights..."
.venv/bin/python test_cli.py --check || true
echo ""
echo "[TRAFFIQ AI CV] Starting local CV API on http://127.0.0.1:8001 ..."
exec .venv/bin/python server.py
