#!/usr/bin/env bash
# Dev: Node API server on 127.0.0.1:3000 + Vite dev server (proxies /api).
set -euo pipefail
GALILEO_HOST=127.0.0.1 node --import ./server/register.mjs server/index.ts &
server_pid=$!
trap 'kill $server_pid 2>/dev/null || true' EXIT INT TERM
npx vite -c web/vite.config.ts
