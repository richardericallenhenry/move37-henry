#!/usr/bin/env bash
set -euo pipefail

# ============================================================================
# move37-app start script
# Usage:  ./start.sh           (production)
#         ./start.sh dev       (development)
# ============================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

# Load .env if present
if [ -f .env ]; then
  echo "[start.sh] loading .env"
  set -a
  # shellcheck disable=SC1091
  source .env
  set +a
fi

MODE="${1:-production}"

export NODE_ENV="${NODE_ENV:-$MODE}"
export FRONTEND_PORT="${FRONTEND_PORT:-9101}"
export API_PORT="${API_PORT:-9102}"

echo "============================================"
echo "  move37-app"
echo "  mode:     $NODE_ENV"
echo "  frontend: http://localhost:$FRONTEND_PORT/h/"
echo "  api:      http://localhost:$API_PORT/status"
echo "============================================"

# Install dependencies if node_modules missing
if [ ! -d node_modules ]; then
  echo "[start.sh] installing dependencies..."
  npm ci --production 2>/dev/null || npm install --production
fi

# Start both servers
exec node scripts/start-all.js
