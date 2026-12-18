# Lumify Backend

Backend for Lumify, a course and corporate-training platform with independent instructor profiles. It supports student authentication and
profiles, course rounds, manual payment review, protected course delivery, recorded sessions, and
cancellation processing.

The implementation is designed for one API instance. In particular, course-community Socket.IO
rooms are local to the process; a shared adapter such as Redis is required before running multiple
instances. The production assets are deployment configuration and a runbook, not evidence of a
live deployment or production traffic.

## Architecture and core workflow

```mermaid
flowchart LR
  Client[Student or admin client] -->|HTTP / Socket.IO| API[Fastify API]
  API --> Auth[Authentication and role checks]
  API --> Domain[Courses, rounds, bookings, sessions and communities]
  Domain --> DB[(PostgreSQL via Prisma)]
  API --> Storage[Private Cloudflare R2]
  API --> Mail[Resend]
  API --> Docs[OpenAPI / Swagger]
```

Bookings preserve the price and payment-method details at the time of submission. An administrator
reviews payment evidence, and confirmation is serialized with a database transaction and row lock
so concurrent approvals cannot exceed a round's capacity. Round enrollment and admin overrides control access to
round materials, join details, recordings, and course-community events.

General corporate applications use private reference files. Payments and refunds are manual. Instructors are display profiles. See [API changes and request examples](docs/api.md#corporate-applications) for the admin directory, round access and corporate workflow.

## Stack

- Node.js 20.18+ (Node.js 22 is used by Docker and CI)
- TypeScript and Fastify
- PostgreSQL and Prisma
- Zod for environment validation
- Cloudflare R2 via its S3-compatible API for private uploaded files
- Swagger UI for generated API documentation
- Docker and Docker Compose

## Current status

The planned backend workflows are implemented:

- OTP registration/reset, JWT access and rotated refresh sessions, profiles, and role authorization
- Payment-method administration and private Cloudflare R2 uploads/downloads
- Course catalogue/administration, rounds, weekly schedules, and protected materials
- Booking, historical pricing, receipt submission, manual review, and transaction-safe capacity
- Protected live/WhatsApp join payloads and recorded-session management with historical access
- Student cancellation requests and admin completion after an external refund
- Course-wide real-time communities for eligible students and admins, with moderated history and private attachments
- Runtime OpenAPI/Swagger, PostgreSQL journey tests, Docker, CI, Nginx templates, and backups

See [docs/plan.md](docs/plan.md) for implementation decisions, [docs/schema.md](docs/schema.md)
for the data model, [docs/refactoring.md](docs/refactoring.md) for the active structural-change
record, and [docs/deployment.md](docs/deployment.md) for the production runbook.

## Prerequisites

- Node.js `>=20.18.0`
- npm
- PostgreSQL 16+, or Docker with Docker Compose

## Local development

Install dependencies and create a local environment file:

```bash
npm ci
cp .env.example .env
```

Update `DATABASE_URL` in `.env` if PostgreSQL is not running locally with the example credentials. Apply migrations, then start the development server:

```bash
npm run prisma:generate
npm run prisma:deploy
npm run dev
```

The API is available at `http://localhost:3000` by default.

## Docker Compose

Create the environment file before starting Compose:

```bash
cp .env.example .env
docker compose up --build
```

This starts the API and a PostgreSQL 16 database. The API waits for the database health check, applies pending Prisma migrations, then starts listening on port `3000`.

Stop the services with:

```bash
docker compose down
```

To also remove the local database volume:

```bash
docker compose down --volumes
```

## Environment variables

| Variable                             | Default                 | Purpose                                                               |
| ------------------------------------ | ----------------------- | --------------------------------------------------------------------- |
| `NODE_ENV`                           | `development`           | Application environment: `development`, `test`, or `production`.      |
| `HOST`                               | `0.0.0.0`               | Interface on which Fastify listens.                                   |
| `PORT`                               | `3000`                  | HTTP port.                                                            |
| `TRUST_PROXY`                        | `false`                 | Trust reverse-proxy headers; enable only behind the production proxy. |
| `DATABASE_URL`                       | —                       | PostgreSQL connection URL. Required outside Docker Compose defaults.  |
| `LOG_LEVEL`                          | `info`                  | Pino log level.                                                       |
| `CORS_ORIGIN`                        | `http://localhost:5173` | Comma-separated allowed browser origins; `*` allows all origins.      |
| `JWT_ACCESS_SECRET`                  | Development-only value  | At least 32 characters; required in production.                       |
| `JWT_REFRESH_SECRET`                 | Development-only value  | At least 32 characters; required in production.                       |
| `ACCESS_TOKEN_TTL`                   | `15m`                   | Access-token lifetime.                                                |
| `REFRESH_TOKEN_TTL_DAYS`             | `30`                    | Rotated refresh-session lifetime.                                     |
| `OTP_TTL_MINUTES`                    | `10`                    | Email-verification/reset OTP lifetime.                                |
| `AUTH_REGISTER_IP_LIMIT`             | `10`                    | Registrations allowed per IP per configured window.                   |
| `AUTH_REGISTER_IP_WINDOW_SECONDS`    | `900`                   | Registration IP limit window in seconds.                              |
| `AUTH_REGISTER_EMAIL_LIMIT`          | `3`                     | Registrations allowed per email per configured window.                |
| `AUTH_REGISTER_EMAIL_WINDOW_SECONDS` | `3600`                  | Registration email limit window in seconds.                           |
| `AUTH_RESEND_IP_LIMIT`               | `10`                    | Verification resends allowed per IP per configured window.            |
| `AUTH_RESEND_IP_WINDOW_SECONDS`      | `900`                   | Resend IP limit window in seconds.                                    |
| `AUTH_RESEND_EMAIL_LIMIT`            | `3`                     | Verification resends allowed per email per configured window.         |
| `AUTH_RESEND_EMAIL_WINDOW_SECONDS`   | `900`                   | Resend email limit window in seconds.                                 |
| `AUTH_VERIFY_IP_LIMIT`               | `20`                    | OTP verification attempts allowed per IP per configured window.       |
| `AUTH_VERIFY_IP_WINDOW_SECONDS`      | `900`                   | Verification IP limit window in seconds.                              |
| `AUTH_VERIFY_EMAIL_LIMIT`            | `5`                     | OTP verification attempts allowed per email per configured window.    |
| `AUTH_VERIFY_EMAIL_WINDOW_SECONDS`   | `600`                   | Verification email limit window in seconds.                           |
| `EXPOSE_OTP_IN_RESPONSE`             | `false`                 | Return OTPs in API responses; use only for non-public staging.        |
| `EMAIL_DELIVERY_ENABLED`             | `true`                  | Send OTPs through Resend; set `false` only for non-public staging.    |
| `RESEND_API_KEY`                     | —                       | Resend credential; required in production.                            |
| `RESEND_FROM_EMAIL`                  | —                       | Verified Resend sender; required in production.                       |
| `R2_ACCOUNT_ID`                      | —                       | Cloudflare account ID; required in production.                        |
| `R2_BUCKET_NAME`                     | —                       | Private Cloudflare R2 bucket name; required in production.            |
| `R2_ACCESS_KEY_ID`                   | —                       | R2 API-token access key; required in production.                      |
| `R2_SECRET_ACCESS_KEY`               | —                       | R2 API-token secret; required in production.                          |
| `R2_PRESIGNED_URL_TTL_SECONDS`       | `900`                   | Upload and download URL lifetime (60–3600 seconds).                   |
| `PUBLIC_BACKEND_URL`                 | `http://localhost:3000` | Public API origin used in file download URLs and certificate links.   |
| `ADMIN_EMAIL`                        | —                       | Optional idempotent bootstrap-admin email.                            |
| `ADMIN_PASSWORD`                     | —                       | Bootstrap-admin password (8+ characters).                             |
| `ADMIN_NAME`                         | `Lumify Admin`          | Bootstrap-admin display name.                                         |
| `DATABASE_URL_DOCKER`                | Compose database URL    | Overrides the API database URL used by Docker Compose.                |
| `POSTGRES_PORT`                      | `5432`                  | Host port exposed for PostgreSQL by Docker Compose.                   |

Never commit `.env`; use `.env.example` as the template.

Configure the private R2 bucket CORS policy for the frontend origins in `CORS_ORIGIN`, allowing `PUT`, `GET`, and `HEAD` with all request headers and exposing `ETag`. Do not enable public bucket access: the API authorizes course-image downloads and redirects to short-lived signed URLs.

## API documentation

| Endpoint           | Description                                                          |
| ------------------ | -------------------------------------------------------------------- |
| `GET /health`      | Returns the service health and timestamp.                            |
| `GET /ready`       | Checks API and PostgreSQL readiness.                                 |
| `/docs/`           | Swagger UI generated from Fastify route schemas.                     |
| `/docs/json`       | OpenAPI JSON document.                                               |
| `/auth/*`          | Registration, OTP verification, login, sessions, and password flows. |
| `/users/me`        | Read and update the authenticated user profile.                      |
| `/payment-methods` | Public listing and admin management.                                 |
| `/files/*`         | Signed image/document uploads and authorized private-file reads.     |
| `/courses`         | Public catalogue plus administrator course management.               |
| `/rounds/*`        | Rounds, schedules, protected materials, join payloads, and sessions. |
| `/bookings`        | Student bookings, payment evidence, state filters, and cancellation. |
| `/admin/*`         | Payment review, cancellation queue/completion, and session listing.  |
| `/communities`     | Eligible course-community list and cursor-paginated message history. |

## Course communities

Socket.IO is served from the API host. The server authenticates the connection once from the JWT
access token in `handshake.auth.token`, then automatically joins the socket to every eligible
course community. It re-checks current course eligibility for every community action and before
each delivery. Students need access to one round of a course. Admins can access all communities. Archived courses remain readable but prohibit both
sending and deleting messages. This deployment runs one API instance; horizontal scaling requires a
Socket.IO Redis adapter (or equivalent shared pub/sub).

## Commands

```bash
npm run dev             # Start the development server with file watching
npm run build           # Compile TypeScript to dist/
npm start               # Run the compiled server
npm test                # Run tests
npm run lint            # Lint TypeScript source
npm run format:check    # Check Prettier formatting
npm run format          # Format files with Prettier
npm run prisma:generate # Generate the Prisma client
npm run prisma:migrate  # Create and apply a development migration
npm run prisma:deploy   # Apply committed migrations
```

## Project layout

```text
src/
├── app/                 # Fastify construction and server startup
├── common/              # Authorization, business rules, errors, security, and validation
├── config/              # Environment validation
├── infrastructure/      # Database and external-service adapters
└── modules/             # Auth, users, files, courses, rounds, bookings, and sessions

prisma/
├── schema.prisma        # Prisma data model
└── migrations/          # Versioned PostgreSQL migrations

test/                    # Automated tests
docs/                    # Requirements, schema, and implementation plan
deploy/                  # Nginx templates and PostgreSQL backup command
```

## Production deployment

Use `docker-compose.production.yml` with a private `.env.production`, host Nginx, HTTPS, and a
scheduled off-host PostgreSQL backup. The complete sequence and verification checklist are in
[docs/deployment.md](docs/deployment.md). Do not expose the production database port publicly.

## CI

GitHub Actions runs dependency installation, Prisma client generation, formatting, linting, TypeScript compilation, and tests on every push and pull request.
