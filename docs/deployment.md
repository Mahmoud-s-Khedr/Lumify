# Lumify production deployment

Run one API container on 127.0.0.1:3001 behind host Nginx. The host runs PostgreSQL 16.
Both api.lumifyacademy.com and lmy-api.mydevtest.website proxy directly to that container.
Keep port 3000 free for InDeal. Run all commands from the Lumify repository as the deployment user.

## Prepare the host

Install Docker Compose v2 with support for --wait, PostgreSQL client tools matching the server,
Nginx, Certbot and gettext-base. The scripts need noninteractive sudo for the specified postgres
commands. Restrict PostgreSQL to trusted clients at the network and pg_hba.conf layers. Allow
the Lumify Docker subnet to reach the host gateway on TCP 5432 for the Lumify roles and
database only. Check rule ordering against any broad existing Docker rules. Preserve the InDeal
connections. Check provider firewall rules before exposing any services.

The production bridge is an external network named lumify-prod_default. Keep the existing
network when updating. For a fresh host, verify the subnet is free and create it once.

```bash
docker network create --subnet 172.20.0.0/16 lumify-prod_default
```

On the current VPS, PostgreSQL accepts lumify_app and lumify_migrator TCP connections only to
lumify_prod from 172.20.0.0/16. A database restore drill runs locally through the postgres socket.
To start an isolated API against lumify_rehearsal, temporarily authorize only those roles and the
same bridge for that database, reload PostgreSQL and remove the temporary access after testing.
Install the en_US.utf8 locale before restoring the current archive.

Create two login roles using a PostgreSQL administrator. Set distinct random passwords with
psql's interactive password prompt. Keep the same JWT keys and R2 credentials when migrating.

```sql
CREATE ROLE lumify_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
CREATE ROLE lumify_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
\password lumify_migrator
\password lumify_app
```

Create .env.production from .env.production.example and .env.migrate containing only DATABASE_URL
for lumify_migrator. Use host.docker.internal, database lumify_prod and URL-encoded passwords in both.
Set file permissions to 600. The migrator owns the schema. The running API receives only the app role.
For a new empty installation create lumify_prod with owner lumify_migrator. For a transfer use the
restore procedure below on an absent target. Check the exact allowed frontend origins in CORS_ORIGIN
and the private R2 bucket's separate CORS policy. Use a same-origin local development proxy for refresh
cookie tests from localhost. SameSite=Lax cookies are scoped to each API hostname and cross-site
requests from localhost may omit them. Keep existing clients on their original API hostname.

## Move the existing database

Rehearse with a fresh archive and an unused lumify_rehearsal database first. The restore command
creates a database and refuses to overwrite one. Check counts, sequences, migration history and
readiness with temporary credentials pointing to the rehearsal target. Disable outgoing mail,
admin bootstrap and scheduled jobs during rehearsal. Never run the automated test suite on live data.

Build the API before the maintenance window. Stop all old Lumify writers before the final dump.
Keep the old database and volume intact.

```bash
set -euo pipefail
umask 077
mkdir -p "$HOME/lumify-backups"
archive="$HOME/lumify-backups/cutover-$(date -u +%Y%m%dT%H%M%SZ).dump"
docker exec lumify-db-1 sh -c 'pg_dump -Fc -U "$POSTGRES_USER" -d "$POSTGRES_DB"' > "$archive"
./deploy/restore-postgres.sh "$archive" lumify_prod
```

Compare the source and target again. Keep writes paused until the new instance passes local
checks. Before accepting new writes, a failed migration can be rolled back by stopping the new
API and restarting the original API against its untouched database. After accepting writes,
reconcile new data before switching databases. Never start both stacks on the same host port.

## TLS and routing

For a new primary domain, enable deploy/nginx/lumify.bootstrap.conf alongside the existing
legacy site. Create /var/www/lumify-acme, test Nginx and reload. Obtain the primary certificate
with Certbot. Preserve the existing legacy certificate and renewal configuration.

```bash
sudo certbot certonly --webroot -w /var/www/lumify-acme -d api.lumifyacademy.com
```

Back up the original site outside sites-enabled. Replace its configuration with the combined
site and disable the temporary bootstrap site. Keep only one active definition of each hostname.

```bash
set -eo pipefail
./deploy/render-nginx-config.sh .env.production lumify-proxy | sudo tee /etc/nginx/snippets/lumify-proxy.conf >/dev/null
./deploy/render-nginx-config.sh .env.production | sudo tee /etc/nginx/sites-available/lmy-api >/dev/null
sudo nginx -t && sudo systemctl reload nginx
```

Ensure Nginx reloads after successful certificate renewal. Both names must pass TLS validation.
The named upstream runs one instance. Before adding replicas implement shared Socket.IO event
delivery and sticky routing for HTTP polling.

## Deploy and verify

```bash
git pull --ff-only
./scripts/deploy-production.sh
```

The script builds the image, backs up lumify_prod, applies migrations once, grants runtime
permissions, starts the API and checks both HTTPS endpoints. For initial provisioning complete
the TLS and database steps first. The dedicated Compose project is lumify-prod.
Inspect failures with docker compose -f docker-compose.production.yml logs --tail 100 api.
To retest without deploying run ./scripts/smoke-production.sh. Check login, file uploads,
private downloads, booking access and real-time messaging with designated test accounts.

For a compatible application rollback after a redeploy, use the saved previous image.

```bash
LUMIFY_TAG=previous docker compose --env-file /dev/null -f docker-compose.production.yml up -d --no-build --wait api
./scripts/smoke-production.sh
```

This preserves the migrated schema. For incompatible migrations plan a forward repair or a
verified restore with write reconciliation before deploying.

## Backups and scheduled jobs

Run ./deploy/backup-postgres.sh daily as the deployment user. It reads back the custom-format
archive and retains local scheduled backups for 14 days. Copy encrypted backups off the server
to an approved destination and rehearse restores periodically. The database archive contains R2
references only. Protect the objects separately.

After confirming the active PDF template and production recipients, schedule the issuance script
once per day. It can generate certificates and send email. Example crontab for a UTC host:

```cron
15 2 * * * cd "$HOME/Lumify" && ./deploy/backup-postgres.sh
5 0 * * * cd "$HOME/Lumify" && ./scripts/issue-certificates.sh
```
