#!/usr/bin/env bash
# Creates a brand-new public HTTPS shareable link every time it is run.
# Usage: ./share-link.sh [--provider auto|pinggy|localhostrun] [--background]

set -euo pipefail

PORT="${PORT:-3000}"
BACKEND_PORT="${BACKEND_PORT:-8000}"
PROVIDER="auto"
BACKGROUND=0
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PID_FILE="${ROOT_DIR}/.share-tunnel.pid"
LOG_FILE="${ROOT_DIR}/.share-tunnel.log"
TUNNEL_PID=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --provider)
      PROVIDER="${2:-auto}"
      shift 2
      ;;
    --background|-b)
      BACKGROUND=1
      shift
      ;;
    -h|--help)
      echo "Usage: $0 [--provider auto|pinggy|localhostrun] [--background]"
      echo "Env vars: PORT (default 3000), BACKEND_PORT (default 8000)"
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
  esac
done

cleanup() {
  if [[ "${BACKGROUND}" -eq 0 && -n "${TUNNEL_PID}" ]] && kill -0 "${TUNNEL_PID}" 2>/dev/null; then
    kill "${TUNNEL_PID}" 2>/dev/null || true
    wait "${TUNNEL_PID}" 2>/dev/null || true
    rm -f "${PID_FILE}"
  fi
}
trap cleanup EXIT INT TERM

if ! command -v ssh >/dev/null 2>&1; then
  echo "Error: OpenSSH client ('ssh') is required." >&2
  exit 1
fi

# Stop any prior MarketMitra share tunnel forwarding PORT so each run creates a fresh link
if [[ -f "${PID_FILE}" ]]; then
  OLD_PID="$(cat "${PID_FILE}" 2>/dev/null || true)"
  if [[ -n "${OLD_PID}" ]] && kill -0 "${OLD_PID}" 2>/dev/null; then
    echo "Closing previous share tunnel (PID ${OLD_PID})..."
    kill "${OLD_PID}" 2>/dev/null || true
    sleep 1
  fi
  rm -f "${PID_FILE}"
fi
pkill -f "127\.0\.0\.1:${PORT}.*(a\.pinggy\.io|nokey@localhost\.run)" 2>/dev/null || true

# Warn if local frontend or backend isn't listening yet
if ! python3 -c "import socket; s=socket.socket(); s.settimeout(1); s.connect(('127.0.0.1', ${PORT})); s.close()" 2>/dev/null; then
  echo "Warning: Frontend is not listening on 127.0.0.1:${PORT}." >&2
  echo "Start frontend first: npm --prefix \"${ROOT_DIR}/frontend\" run dev" >&2
fi
if ! python3 -c "import socket; s=socket.socket(); s.settimeout(1); s.connect(('127.0.0.1', ${BACKEND_PORT})); s.close()" 2>/dev/null; then
  echo "Warning: Backend is not listening on 127.0.0.1:${BACKEND_PORT}." >&2
  echo "Start backend first: \"${ROOT_DIR}/backend/.venv/bin/uvicorn\" app.main:app --host 0.0.0.0 --port ${BACKEND_PORT} --app-dir \"${ROOT_DIR}/backend\"" >&2
fi

try_tunnel() {
  local mode="$1"
  local url_regex='https://[a-zA-Z0-9.-]+\.(run\.pinggy-free\.link|free\.pinggy\.net|app\.lhr\.life|lhr\.life)'
  : > "${LOG_FILE}"

  if [[ "${mode}" == "pinggy" ]]; then
    echo "Starting Pinggy tunnel to 127.0.0.1:${PORT}..."
    if [[ "${BACKGROUND}" -eq 1 ]] && command -v setsid >/dev/null 2>&1; then
      setsid -f ssh -o StrictHostKeyChecking=no -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 \
        -p 443 -R0:127.0.0.1:"${PORT}" a.pinggy.io >"${LOG_FILE}" 2>&1 </dev/null
      TUNNEL_PID="$(pgrep -n -f "127\.0\.0\.1:${PORT}.*a\.pinggy\.io" || true)"
    else
      ssh -o StrictHostKeyChecking=no -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 \
        -p 443 -R0:127.0.0.1:"${PORT}" a.pinggy.io >"${LOG_FILE}" 2>&1 </dev/null &
      TUNNEL_PID=$!
    fi
  else
    echo "Starting localhost.run tunnel to 127.0.0.1:${PORT}..."
    if [[ "${BACKGROUND}" -eq 1 ]] && command -v setsid >/dev/null 2>&1; then
      setsid -f ssh -o StrictHostKeyChecking=no -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 \
        -R 80:127.0.0.1:"${PORT}" nokey@localhost.run >"${LOG_FILE}" 2>&1 </dev/null
      TUNNEL_PID="$(pgrep -n -f "127\.0\.0\.1:${PORT}.*nokey@localhost\.run" || true)"
    else
      ssh -o StrictHostKeyChecking=no -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 \
        -R 80:127.0.0.1:"${PORT}" nokey@localhost.run >"${LOG_FILE}" 2>&1 </dev/null &
      TUNNEL_PID=$!
    fi
  fi
  if [[ -n "${TUNNEL_PID}" ]]; then
    echo "${TUNNEL_PID}" >"${PID_FILE}"
  fi

  local found_url=""
  for _ in $(seq 1 20); do
    if ! kill -0 "${TUNNEL_PID}" 2>/dev/null; then
      break
    fi
    found_url="$(grep -oE "${url_regex}" "${LOG_FILE}" 2>/dev/null | head -n 1 || true)"
    if [[ -n "${found_url}" ]]; then
      local lan_ip
      lan_ip="$(hostname -I 2>/dev/null | awk '{print $1}' || echo '127.0.0.1')"
      echo ""
      echo "=========================================================="
      echo " MarketMitra AI — New Public Shareable Link"
      echo "=========================================================="
      echo " Public URL:    ${found_url}"
      echo " Register Page: ${found_url}/register"
      echo " Same Wi-Fi:    http://${lan_ip}:${PORT}"
      echo "=========================================================="
      if [[ "${BACKGROUND}" -eq 1 ]]; then
        echo "Running in background (PID ${TUNNEL_PID}). Re-run $0 anytime for a new link."
      else
        echo "Press Ctrl+C to stop sharing."
      fi
      return 0
    fi
    sleep 1
  done

  echo "Could not obtain link from ${mode}." >&2
  tail -n 6 "${LOG_FILE}" >&2 2>/dev/null || true
  if kill -0 "${TUNNEL_PID}" 2>/dev/null; then
    kill "${TUNNEL_PID}" 2>/dev/null || true
    wait "${TUNNEL_PID}" 2>/dev/null || true
  fi
  TUNNEL_PID=""
  rm -f "${PID_FILE}"
  return 1
}

STARTED=0
case "${PROVIDER}" in
  pinggy)
    if try_tunnel pinggy; then STARTED=1; fi
    ;;
  localhostrun)
    if try_tunnel localhostrun; then STARTED=1; fi
    ;;
  auto)
    if try_tunnel pinggy; then
      STARTED=1
    else
      echo "Falling back to localhost.run..."
      if try_tunnel localhostrun; then STARTED=1; fi
    fi
    ;;
  *)
    echo "Invalid --provider '${PROVIDER}'. Use auto, pinggy, or localhostrun." >&2
    exit 1
    ;;
esac

if [[ "${STARTED}" -ne 1 ]]; then
  echo "Failed to establish a public shareable link." >&2
  exit 1
fi

if [[ "${BACKGROUND}" -eq 0 ]]; then
  wait "${TUNNEL_PID}"
fi
