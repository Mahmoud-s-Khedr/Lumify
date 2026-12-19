#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
docker compose --env-file /dev/null -f docker-compose.production.yml exec -T api node -e '
fetch("http://127.0.0.1:3000/internal/jobs/certificates/issue", {
  method: "POST",
  headers: { "x-certificate-job-secret": process.env.CERTIFICATE_JOB_SECRET }
}).then(r => { console.log(new Date().toISOString(), r.status); if (!r.ok) process.exitCode = 1; })
'
