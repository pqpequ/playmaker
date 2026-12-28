# Playmaker

**Playmaker** is a ticket-sales intelligence and outreach application for the **Bayport Breakers** sales organization. It unifies nightly exports from ticketing, CRM, and email engagement into a clean PostgreSQL relational model and gives every sales rep a ranked, zero-training call list for each upcoming home game.

---

## Live Deployment

| Resource | URL |
|---|---|
| **Web Application** | `https://<playmaker-web-url>` *(updated upon GCP deploy)* |
| **Health & Freshness Check** | `https://<playmaker-web-url>/api/health` |

---

## Quick Start (One-Command Local Run)

### Prerequisites
- Docker & Docker Compose v2
- Local directory containing the nightly CSV drops (`games.csv`, `plan.csv`, `reps.csv`, `ticketing_orders.csv`, `crm_contacts.csv`, `email_events.csv`, and `corrections/`)

### Start the Full Stack
```bash
LOCAL_DATA_DIR=/path/to/csv-exports docker compose up --build
```

Or configure `.env` once and run via `make`:
```bash
cp .env.example .env
# Edit LOCAL_DATA_DIR in .env to point to your CSV export directory
make up
```

`docker compose up --build` starts three services in order:
1. **`postgres`** (`postgres:16-alpine`) — persistent PostgreSQL 16 database on port `5432`.
2. **`etl`** (`pipeline/Dockerfile`) — applies SQL migrations, runs the idempotent Python/`uv` load against `/data` (read-only), rebuilds serving marts, verifies post-load invariants, and exits `0`.
3. **`web`** (`web/Dockerfile`) — starts the standalone Next.js 15 app once `etl` succeeds, serving Playmaker at **[http://localhost:3000](http://localhost:3000)**.

### Useful Commands
| Command | Description |
|---|---|
| `make up` | Build and start Postgres, run ETL, and launch the web app (`http://localhost:3000`) |
| `make etl` | Re-run the idempotent ETL loader (`docker compose run --rm etl`) |
| `make logs` | Follow logs across all containers |
| `make test-etl` | Run ETL unit tests (`cd pipeline && uv run pytest`) |
| `make test-web` | Run strict TypeScript check and web business-logic unit tests (`cd web && npm run typecheck && npm test`) |
| `make down` | Stop and remove containers (preserving the `pgdata` volume) |

---

## Data Model & Pipeline Summary

Playmaker uses a three-layer PostgreSQL 16 schema architecture (`raw`, `core`, `mart`) plus an isolated `app` schema reserved for future rep workflow state:

- **`raw`** — Staging tables and operational audit logs (`raw.etl_runs`, `raw.applied_corrections`).
- **`core`** — Canonical dimensions (`dim_rep`, `dim_game`, `dim_fan`, `dim_campaign`), lossless cross-system identity bridge (`bridge_fan_identity`), and signed facts (`fact_order_line`, `fact_email_event`).
- **`mart`** — Precomputed serving tables (`fan_360`, `fan_game_holdings`, `game_pacing`, `game_section_pacing`, `data_freshness`) supporting sub-20ms interactive queries.
- **`app`** — Isolated from ETL truncates; joins to `core.dim_fan` via deterministic `UUIDv5` `fan_id`.

Key data integrity guarantees:
- **Cross-system identity resolution:** Normalized email (`trim(lower(email))`, preserving Gmail dots) generates a deterministic `UUIDv5` `fan_id` with full source-ID lineage in `core.bridge_fan_identity`.
- **Generalized Eastern business-day restatements:** Scans `corrections/ticketing_restatement_YYYY-MM-DD.csv` in chronological order, replaces order lines across the exact `America/New_York` business day (DST-aware), and logs row/revenue deltas.
- **Conservative CRM compliance merge:** Duplicate CRM records merge `do_not_call` with `BOOL_OR` (`TRUE` always wins) and pick the freshest non-null attributes (`assigned_rep_id`, `phone`, `company`, `crm_stage`) ordered by `last_activity_at DESC NULLS LAST`.
- **Paid vs. comp separation:** `paid_seats_sold` tracks revenue-bearing attainment against plan while `comp_seats_issued` is surfaced separately and included in arena capacity utilization.
- **Idempotency & atomicity:** Running the loader twice produces identical row counts, revenue totals, and `fan_id`s inside a single atomic PostgreSQL transaction.

### Authoritative Technical Specifications
- [System Architecture & Deployment Blueprint](project/architecture.md)
- [Data Model & Pipeline Specification](project/data-model.md)
- [Fan Prioritization Engine & User Workflows](project/ranking-and-workflows.md)
- [HTTP API Contract](project/api-contract.md)
- [Architecture Decision Records (ADRs)](project/decisions.md)

---

## Call-List Ranking Overview

For any upcoming home game, reps select their name (or managers select **All Reps / Team View**) and immediately receive a ranked dial sheet with zero manual configuration:

- **Hard Eligibility Rules:**
  - `do_not_call = FALSE` (strictly enforced, never overridden).
  - Valid phone number (`phone_e164 IS NOT NULL`). Email unsubscribes/bounces remain callable with a clear channel badge.
  - Strict rep territory isolation (`My Book` only; unassigned CRM contacts and non-CRM buyers are reserved for leadership views to prevent double-dialing).
  - Excludes fans who already hold active seats for the target game — except for **Season & Premium** reps, whose book automatically runs in **STH Add-On / Upgrade Mode** (badged `"Already holds seats — Guest Add-On / Upgrade"`).
- **Transparent 0–100 Deterministic Score (5 Components):**
  1. **Recent Email Intent (`0–30 pts`):** Recent campaign clicks (`<=3d`, `4–14d`, `15–30d`) and opens.
  2. **Buyer Value & Commitment (`0–25 pts`):** Group buyers, Partial Plan gaps, STH Club upgrade headroom, repeat single-game buyers, lapsed win-backs, prospects/leads.
  3. **Game Fit / Account Scale (`0–20 pts`):** Prior opponent affinity + weekend/weeknight preference (or account spend & Club headroom in STH Add-On Mode).
  4. **Purchase Momentum & Refund Recovery (`0–15 pts`):** Target-game refund/exchange recovery priority or recent purchase momentum.
  5. **Touch Cadence & Soft Cooldown (`-5 to +10 pts`):** Rewards overdue CRM touches (`60d+` / never touched) and applies a soft `-5 pt` cooldown badge for touches within `3d` without hiding hot inbound clickers.
- **Actionable UI:** Every row displays a crisp **1-line call reason** built from the top 2 scoring drivers, an expandable 5-bar score breakdown, one-click filter chips (`Hot Email Clickers`, `Partial Plan Gaps`, `Group Accounts`, `Refund Recovery`, `Overdue Touch 60d+`), and a slide-over Fan Detail drawer.

---

## GCP Production Deployment & Operations

### Platform Topology
Playmaker runs the exact same Docker images on **Google Cloud Platform**:
- **Cloud Run Service (`playmaker-web`)** — Serves the standalone Next.js 15 app over HTTPS (`min-instances=0`, `max-instances=4`, connected to Cloud SQL via `/cloudsql/` Unix socket).
- **Cloud Run Job (`playmaker-etl`)** — Reads CSV drops from Cloud Storage (`gs://<project>-playmaker-data/current`) using Workload Identity (zero static JSON keys) and loads Cloud SQL atomically.
- **Cloud Scheduler (`playmaker-etl-nightly`)** — Triggers `playmaker-etl` nightly at **`05:00 America/New_York`**.
- **Cloud SQL (PostgreSQL 16)** + **Secret Manager** (`playmaker-database-url`) + **Artifact Registry** + **Cloud Build** (`cloudbuild.yaml`).

### 1. Bootstrap GCP Infrastructure (Idempotent)
```bash
PROJECT_ID=<your-gcp-project> ./infra/gcp-setup.sh
```

### 2. Upload CSV Drops to Cloud Storage
```bash
gcloud storage rsync --recursive /path/to/csv-exports gs://<your-gcp-project>-playmaker-data/current/
```

### 3. Build, Test, and Deploy via Cloud Build
Push to `main` (with a Cloud Build trigger) or submit manually:
```bash
gcloud builds submit \
  --project=<your-gcp-project> \
  --config=cloudbuild.yaml \
  --substitutions=_REGION=us-east1,_AR_REPO=playmaker,_CLOUDSQL_INSTANCE=playmaker-pg,_DATA_BUCKET=<your-gcp-project>-playmaker-data
```

Or run upload + build + initial ETL + health verification in one step:
```bash
PROJECT_ID=<your-gcp-project> LOCAL_DATA_DIR=/path/to/csv-exports ./infra/deploy-manual.sh
```

### 4. Ad-Hoc Mid-Day Restatement Refresh
Whenever a vendor restatement CSV lands in `gs://<bucket>/current/corrections/`, trigger the idempotent ETL job immediately:
```bash
gcloud run jobs execute playmaker-etl --project=<your-gcp-project> --region=us-east1 --wait
```

### Failure Behavior & Monitoring
- **Atomic Rollback (Zero Partial Loads):** If any CSV schema check, Eastern-day restatement validation, or post-load SQL assertion fails, PostgreSQL rolls back the entire transaction and the job exits non-zero. `core.*`, `mart.*`, and `mart.data_freshness` remain intact at the last known-good snapshot.
- **Health Endpoint (`GET /api/health`):** Queries `mart.data_freshness` and returns HTTP `200` when healthy or HTTP `503` if the database is unreachable or data age exceeds `FRESHNESS_SLA_HOURS` (`26` hours in production: 24h cadence + 2h grace window).
- **In-App Freshness Badge:** The persistent header badge displays `Data through <date> · Updated <time>`, automatically shifting to an amber warning state if a nightly refresh misses SLA.
- **Alerting:** Cloud Monitoring alerts fire on `playmaker-etl` non-zero Cloud Run Job executions and on Uptime Checks receiving `503` from `/api/health`.

---

## Roadmap

- **Milestone 1 (`first-useful` — Current):**
  - Unified PostgreSQL data model (`raw`/`core`/`mart`/`app`) and idempotent Python ETL with local & GCS source readers.
  - Ranked Sales Rep Call List with STH Add-On Mode, transparent 5-signal score breakdown, filter chips, and Fan Detail drawer.
  - One-command local Docker Compose stack, GCP Cloud Build CI/CD, and production Cloud Run deployment.
- **Milestone 2 (Post-Core Expansion):**
  - **Manager Game Pacing Dashboard (`/pacing`):** All 21 remaining home games tracked against paid ticket and revenue targets, section-level inventory gaps, and `G15` rescheduled game tracking.
  - **Sales Director Monday-Morning Insights (`/insights`):** Executive coverage views for the unassigned CRM pool and non-CRM ticket buyer whitespace, plus team workload & recovery alerts.
  - **Rep Call Disposition Logging (`app.call_outcomes`):** Persist call outcomes, notes, and snoozes without impacting nightly ETL reloads.
