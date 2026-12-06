#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
echo "🚀 Starting MarketMitra AI locally from $ROOT_DIR"

# 1. Start FastAPI Backend
export PYTHONPATH="$ROOT_DIR/backend"
export DATABASE_URL="${DATABASE_URL:-sqlite:///$ROOT_DIR/marketmitra.db}"

echo "▶ Launching FastAPI Backend on http://localhost:8000 (Swagger: /docs)..."
python3 -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --app-dir "$ROOT_DIR/backend" &
BACKEND_PID=$!

cleanup() {
  echo "🛑 Stopping MarketMitra AI services..."
  kill "$BACKEND_PID" 2>/dev/null || true
}
trap cleanup EXIT

# 2. Start Next.js Frontend if Node.js is available
if command -v npm >/dev/null 2>&1; then
  cd "$ROOT_DIR/frontend"
  if [ ! -d "node_modules" ]; then
    echo "📦 Installing frontend dependencies..."
    npm install
  fi
  echo "▶ Launching Next.js 15 Frontend on http://localhost:3000..."
  npm run dev
else
  echo "ℹ️ Node.js/npm not detected locally. Backend API is running on http://localhost:8000/docs"
  echo "   Use 'docker compose up --build' to run the full containerized stack."
  wait "$BACKEND_PID"
fi
