# Playmaker — System Architecture & Deployment Blueprint

**Status:** Approved  
**Local Runtime:** Docker Compose (`docker compose up --build`)  
**Production Platform:** Google Cloud Platform (Cloud Run, Cloud SQL PostgreSQL 16, Cloud Storage, Artifact Registry, Cloud Build, Cloud Scheduler)

---

## 1. System Topology

Playmaker runs identically in local development (single-command Docker Compose) and production (serverless GCP containers backed by managed Cloud SQL and Cloud Storage).

```mermaid
flowchart LR
    subgraph Local["Local Development (docker compose up --build)"]
        LD["Local CSV Dir (read-only mount /data)"] --> LETL["etl Container (Python 3.12 + uv)"]
        LETL -->|"Atomic Tx + COPY"| LPG[("Postgres 16 Container")]
        LWEB["web Container (Next.js 15 :3000)"] -->|"pg Pool"| LPG
        LUSR["Browser (localhost:3000)"] --> LWEB
    end

    subgraph GCP["Production (Google Cloud Platform)"]
        GH["GitHub main"] --> CB["Cloud Build (cloudbuild.yaml)"]
        CB --> AR["Artifact Registry (playmaker-web, playmaker-etl)"]
        AR --> CRW["Cloud Run Service (playmaker-web)"]
        AR --> CRJ["Cloud Run Job (playmaker-etl)"]

        GCS["Cloud Storage Bucket (gs://playmaker-data/...)"] --> CRJ
        SCH["Cloud Scheduler (Nightly 05:00 ET)"] -->|"Triggers"| CRJ
        CRJ -->|"Unix Socket /cloudsql/..."| CSQL[("Cloud SQL PostgreSQL 16")]
        CRW -->|"Unix Socket /cloudsql/..."| CSQL
        CRJ -.->|"Non-zero exit alert"| MON["Cloud Monitoring Alerts"]
        CRW -.->|"GET /api/health"| MON
        USR["Sales Reps & Leadership"] -->|"HTTPS"| CRW
    end
```

---

## 2. Repository Structure (`playmaker/`)

```text
playmaker/
├── db/
│   └── migrations/
│       └── 001_init.sql             # Schemas (raw, core, mart, app), tables, constraints, indexes
├── pipeline/
│   ├── pyproject.toml               # uv / Python 3.12 dependencies (psycopg[binary], google-cloud-storage, pytest)
│   ├── uv.lock
│   ├── Dockerfile                   # Self-contained ETL image (includes db/migrations/)
│   ├── src/playmaker_etl/
│   │   ├── cli.py                   # Entrypoint: migrate + atomic load + verify
│   │   ├── config.py                # Env vars (DATABASE_URL, DATA_SOURCE, AS_OF_DATE)
│   │   ├── sources.py               # Pluggable SourceReader (LocalDirSource & GcsSource)
│   │   ├── transform.py             # Cleaning, dedup, generalized ET restatement, CRM survivorship, UUIDv5
│   │   ├── loader.py                # Single-transaction COPY + mart SQL rebuild + assertions
│   │   └── sql/
│   │       └── build_marts.sql      # Set-based mart population & integrity assertions
│   └── tests/
│       ├── test_transform.py        # Unit tests (restatement ET bounds, DNC merge, phone/stage cleaning)
│       └── test_pipeline_e2e.py     # Baseline invariants, double-run idempotency, failure rollback
├── web/
│   ├── package.json                 # Next.js 15, React 19, strict TypeScript, Tailwind CSS, pg, vitest
│   ├── next.config.ts               # output: "standalone"
│   ├── Dockerfile                   # Multi-stage Node 22 alpine standalone build
│   └── src/
│       ├── types/api.ts             # Shared API contract types (authoritative for API + UI)
│       ├── lib/
│       │   ├── db.ts                # pg Pool supporting TCP and Cloud SQL Unix sockets
│       │   ├── scoring.ts           # Deterministic 0-100 scoring engine & 1-line reason generator
│       │   └── queries.ts           # Parameterized SQL queries against mart/core
│       ├── app/
│       │   ├── layout.tsx           # Global shell + persistent Freshness Badge header
│       │   ├── page.tsx             # Core: Sales Rep Call List + Fan Detail drawer
│       │   ├── pacing/page.tsx      # Expansion: Manager Game Pacing Dashboard
│       │   ├── insights/page.tsx    # Expansion: Sales Director Monday-Morning View
│       │   └── api/
│       │       ├── health/route.ts
│       │       ├── games/route.ts
│       │       ├── reps/route.ts
│       │       ├── call-list/route.ts
│       │       ├── fans/[fanId]/route.ts
│       │       ├── pacing/route.ts
│       │       └── insights/route.ts
│       └── components/              # Modular UI components (CallList, GamePicker, FanDrawer, etc.)
├── infra/
│   └── gcp-setup.sh                 # Repeatable gcloud bootstrap (APIs, Artifact Registry, GCS, Cloud SQL, Cloud Run, Scheduler)
├── project/                         # Authoritative architecture, data model, ranking, API & parallel specs
├── docker-compose.yml               # One-command local startup (postgres + etl + web)
├── cloudbuild.yaml                  # GCP CI/CD (test -> build -> push -> deploy Service & Job)
├── Makefile                         # Convenience shortcuts (make dev, make etl, make test)
├── .env.example                     # Documented environment template
└── README.md
```

---

## 3. Container & Runtime Strategy

### 3.1 ETL Image (`pipeline/Dockerfile`)
- **Base image:** `python:3.12-slim` with `uv` binary copied from `ghcr.io/astral-sh/uv:latest`.
- **Build context:** Repository root (`playmaker/`) so the image bundles both `pipeline/` and `db/migrations/`.
- **Install:** `uv sync --frozen --no-dev` for fast, deterministic builds.
- **Entrypoint:** `uv run --no-dev python -m playmaker_etl.cli` — applies idempotent SQL migrations, loads and verifies data inside a single atomic transaction, logs summary JSON to stdout, and exits `0` on success or non-zero on failure.

### 3.2 Web Image (`web/Dockerfile`)
- **Multi-stage build (`node:22-alpine`):**
  1. `deps`: Install Node dependencies cleanly (`npm ci`).
  2. `builder`: Run `npm run build` with `next.config.ts` configured as `output: "standalone"`.
  3. `runner`: Copy `.next/standalone`, `.next/static`, and `public/` into a minimal non-root Alpine image.
- **Port contract:** Honors `PORT` env var (defaults to `8080` for Cloud Run; local `docker-compose.yml` maps `3000:8080` so developers visit `http://localhost:3000`).

### 3.3 One-Command Local Startup (`docker-compose.yml`)
Running `docker compose up --build` executes the entire stack with zero host dependencies beyond Docker:
1. **`postgres` (`postgres:16-alpine`):** Starts on port `5432` with `pg_isready` healthcheck and persistent volume `pgdata`.
2. **`etl` (`pipeline/Dockerfile`):** Waits for `postgres` (`condition: service_healthy`), mounts `${LOCAL_DATA_DIR}` read-only at `/data`, runs migrations + idempotent Python ETL (`AS_OF_DATE=2027-01-12`), and exits `0`.
3. **`web` (`web/Dockerfile`):** Waits for `etl` (`condition: service_completed_successfully`), connects to `postgres`, and serves Playmaker at `http://localhost:3000`.

Re-running the nightly loader locally at any time: `docker compose run --rm etl`.

---

## 4. Database Connection Contract (TCP & Cloud SQL Unix Socket)

Both `pipeline/` (`psycopg` v3) and `web/` (`pg` Pool) accept a single `DATABASE_URL` environment variable supporting both environments without code forks:

- **Local Docker / TCP:**
  `postgresql://playmaker:playmaker@postgres:5432/playmaker`
- **GCP Cloud Run + Cloud SQL Auth Proxy (Unix Domain Socket):**
  `postgresql://<USER>:<PASSWORD>@/playmaker?host=/cloudsql/<PROJECT_ID>:<REGION>:<INSTANCE_NAME>`

**Implementation requirements:**
- In `web/src/lib/db.ts`, initialize a singleton `pg.Pool` (max 5 connections per Cloud Run instance to protect Cloud SQL connection limits), and explicitly set `ssl: false` whenever the connection string targets a `/cloudsql/` Unix socket (Cloud SQL Auth Proxy encrypts the tunnel natively).
- In `pipeline/src/playmaker_etl/loader.py`, `psycopg.connect(DATABASE_URL)` handles `/cloudsql/` socket hosts natively.

---

## 5. Pluggable Source Adapter (`DATA_SOURCE`)

The ETL abstracts CSV ingestion behind a minimal `SourceReader` protocol in `pipeline/src/playmaker_etl/sources.py`:

```python
class SourceReader(Protocol):
    def read_bytes(self, relative_path: str) -> bytes: ...
    def list_corrections(self) -> list[str]: ...  # sorted paths matching corrections/ticketing_restatement_YYYY-MM-DD.csv
```

- **Local Filesystem (`DATA_SOURCE=/data` or any non-`gs://` path):**
  - `LocalDirSource` reads required files (`games.csv`, `plan.csv`, `reps.csv`, `ticketing_orders.csv`, `crm_contacts.csv`, `email_events.csv`) directly from disk and globs `corrections/ticketing_restatement_YYYY-MM-DD.csv` sorted chronologically.
- **Google Cloud Storage (`DATA_SOURCE=gs://<bucket>/<optional-prefix>`):**
  - `GcsSource` uses `google-cloud-storage` with Application Default Credentials (Cloud Run Job's attached service account — zero static JSON keys!).
  - Lists blobs under `<prefix>/corrections/` matching `ticketing_restatement_YYYY-MM-DD.csv` in chronological order and downloads bytes in memory (total CSV payload is ~20 MB, taking < 1 second from GCS in the same region).

---

## 6. Environment Variables Reference

| Variable | Used By | Local Default (`.env.example`) | Production (Cloud Run / Secret Manager) |
|---|---|---|---|
| `DATABASE_URL` | `etl`, `web` | `postgresql://playmaker:playmaker@postgres:5432/playmaker` | Secret Manager secret (`?host=/cloudsql/...`) |
| `DATA_SOURCE` | `etl` | `/data` | `gs://<project>-playmaker-data/current` |
| `LOCAL_DATA_DIR` | `docker-compose.yml` | Path to local CSV directory (mounted read-only to `/data`) | *Unused in GCP* |
| `AS_OF_DATE` | `etl` | `2027-01-12` | `2027-01-12` (snapshot) or empty/`auto` for `CURRENT_DATE` in live season |
| `FRESHNESS_SLA_HOURS` | `web` | `0` (disables wall-clock staleness in static local dev) | `26` (24h nightly cadence + 2h grace window) |
| `PORT` | `web` | `8080` (mapped to `3000` on host) | `8080` (injected by Cloud Run) |

---

## 7. CI/CD (`cloudbuild.yaml`) & Nightly Operations

### 7.1 Cloud Build Pipeline (`cloudbuild.yaml`)
Triggered on push to `main` (or manually via `gcloud builds submit`):
1. **Test stage:** Run `pipeline` unit tests (`pytest`) and `web` typecheck + unit tests (`tsc --noEmit && npm test`).
2. **Build & Push images:** Build `playmaker-etl` and `playmaker-web` images tagged with `$SHORT_SHA` and `latest`, pushing both to Artifact Registry (`<REGION>-docker.pkg.dev/<PROJECT_ID>/playmaker/...`).
3. **Deploy Cloud Run Job (`playmaker-etl`):** Update the job image, Cloud SQL attachment, service account, and env/secret bindings.
4. **Deploy Cloud Run Service (`playmaker-web`):** Deploy the new standalone Next.js container with Cloud SQL attachment, `min-instances=0`, `max-instances=4`, and unauthenticated or IAP access per org policy.
5. **Post-deploy smoke check:** Call `GET <service-url>/api/health` to confirm DB connectivity and freshness.

### 7.2 Nightly Refresh & Failure Handling
- **Schedule:** Cloud Scheduler invokes `playmaker-etl` nightly at `05:00 America/New_York` (after overnight vendor exports land in GCS).
- **Manual Ad-Hoc Refresh:** Operators run `gcloud run jobs execute playmaker-etl --region <REGION> --wait` whenever a vendor restatement file is uploaded mid-day.
- **Failure Isolation & Alerting:**
  - Any schema, restatement, or post-load invariant error triggers an automatic PostgreSQL `ROLLBACK` and non-zero container exit.
  - `core.*`, `mart.*`, and `mart.data_freshness` remain cleanly at the last known-good snapshot (zero partial-load risk).
  - Cloud Monitoring alerts fire on Cloud Run Job non-zero execution status and on Uptime Checks observing HTTP `503` from `GET /api/health` (triggered if `last_success_at` exceeds `26h`).
