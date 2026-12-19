#!/usr/bin/env bash
set -euo pipefail
if (( $# == 0 )); then
  set -- https://api.lumifyacademy.com https://lmy-api.mydevtest.website
fi
for base in "$@"; do
  for route in health ready; do
    curl -fsS --max-time 10 "$base/$route" | grep -q '"status":"ok"'
  done
  for origin in https://lumifyacademy.com http://localhost:5173 https://unauthorized.invalid; do
    headers=$(curl -fsS --max-time 10 -D - -o /dev/null -X OPTIONS -H "Origin: $origin" \
      -H 'Access-Control-Request-Method: POST' "$base/auth/login" | tr -d '\r')
    if [[ $origin == https://unauthorized.invalid ]]; then
      if grep -qi '^access-control-allow-origin:' <<<"$headers"; then exit 1; fi
    else
      grep -Fxiq "access-control-allow-origin: $origin" <<<"$headers"
      grep -Fxiq 'access-control-allow-credentials: true' <<<"$headers"
    fi
  done
  curl -fsS --max-time 10 "$base/socket.io/?EIO=4&transport=polling" | grep -q '^0{"sid"'
  echo "$base passed readiness, health, CORS and Socket.IO checks"
done
