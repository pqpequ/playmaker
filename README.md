# Playmaker

**Playmaker** is a ticket-sales intelligence and outreach application for the **Bayport Breakers** sales organization. It joins nightly exports from three disconnected systems — ticketing, CRM, and email engagement — into a clean PostgreSQL 16 relational model, giving sales reps a ranked, zero-training call list for every upcoming home game and giving managers and directors real-time pacing and coverage visibility.

---

## Live Deployment

| Resource | URL |
|---|---|
| **Web Application** | `https://<playmaker-web-url>` *(replace with deployed Cloud Run URL)* |
| **Health & Freshness Check** | `https://<playmaker-web-url>/api/health` |

---

## Quick Start (One-Command Local Run)

### Prerequisites
- Docker & Docker Compose v2
- A local folder containing the vendor CSV exports with the following layout:
  ```text
  <your-data-dir>/
  ├── games.csv
  ├── plan.csv
  ├── reps.csv
  ├── ticketing_orders.csv
  ├── crm_contacts.csv
  ├── email_events.csv
  └── corrections/
      └── ticketing_restatement_2027-01-05.csv
  ```

### Passing the Data Folder & Starting Locally

Playmaker never modifies your source CSV directory — `docker-compose.yml` mounts `LOCAL_DATA_DIR` **read-only (`:ro`)** at `/data` inside the `etl` container. Choose whichever option fits your workflow:

**Option 1 — Single command with inline path (fastest):**
```bash
LOCAL_DATA_DIR=/absolute/or/relative/path/to/data docker compose up --build
```

**Option 2 — Persist the path in `.env` once, then use `docker compose` or `make`:**
```bash
cp .env.example .env
# Edit .env and set LOCAL_DATA_DIR=/path/to/data
docker compose up --build
# or: make up
```

**Option 3 — Place the CSV files directly inside `./data`:**
If you copy the CSV files (and `corrections/`) into `playmaker/data/`, the default `LOCAL_DATA_DIR=./data` works with zero environment variables:
```bash
docker compose up --build
```
*(Note: for Docker bind mounts, copy real files into `./data` rather than symlinking outside the mount path.)*

### What `docker compose up --build` Does
1. **`postgres`** (`postgres:16-alpine`) — starts PostgreSQL 16 on port `5432` with healthcheck and persistent `pgdata` volume.
2. **`etl`** (`pipeline/Dockerfile`) — applies SQL migrations (`001_init.sql`, `002_app_call_outcomes.sql`), runs the idempotent Python (`uv`) load from `/data` (read-only), applies vendor restatements, rebuilds serving marts, verifies post-load assertions, and exits `0`.
3. **`web`** (`web/Dockerfile`) — starts the standalone Next.js 15 app once `etl` completes successfully, serving Playmaker at **[http://localhost:3000](http://localhost:3000)**.

### Passing `DATA_DIR` to Other Commands

| Task | Command |
|---|---|
| **Re-run idempotent nightly ETL** | `LOCAL_DATA_DIR=/path/to/data docker compose run --rm etl` *(or `LOCAL_DATA_DIR=/path/to/data make etl`)* |
| **Run ETL without corrections** *(sanity check)* | Point `LOCAL_DATA_DIR` to a folder containing only the 6 base CSVs |
| **Run ETL unit tests (no data dir required)** | `make test-etl` *(runs `cd pipeline && uv run pytest`)* |
| **Run ETL tests including full snapshot invariants** | `PLAYMAKER_TEST_DATA_DIR=/path/to/data make test-etl` |
| **Run web strict typecheck & business-logic tests** | `make test-web` *(runs `tsc --noEmit` and `vitest run`)* |
| **Upload data to Cloud Storage (GCP)** | `gcloud storage rsync --recursive /path/to/data gs://<PROJECT_ID>-playmaker-data/current/` |
| **One-shot GCP sync + build + ETL + health check** | `PROJECT_ID=<PROJECT_ID> LOCAL_DATA_DIR=/path/to/data ./infra/deploy-manual.sh` |
| **Stop local containers** | `make down` |

---

## Data Model & Pipeline Decisions

Playmaker uses a three-layer PostgreSQL 16 schema architecture (`raw` → `core` → `mart`) plus an isolated `app` schema for rep call-outcome state that is never truncated by nightly loads.

```mermaid
flowchart LR
    CSV["Source CSVs + corrections/<br/>(Local /data or GCS gs://...)"] --> RAW["raw schema<br/>*_src staging, etl_runs,<br/>applied_corrections"]
    RAW -->|"Clean, dedup, Eastern restate,<br/>UUIDv5 identity, CRM DNC merge"| CORE["core schema<br/>dim_fan, dim_game, dim_rep,<br/>dim_campaign, bridge_fan_identity,<br/>fact_order_line, fact_email_event"]
    CORE -->|"Set-based SQL rebuild<br/>(same atomic tx)"| MART["mart schema<br/>fan_360, fan_game_holdings,<br/>game_pacing, game_section_pacing,<br/>data_freshness"]
    MART --> WEB["Next.js Web App<br/>Call List · Pacing · Insights"]
    APP["app schema<br/>call_outcomes<br/>(never truncated by ETL)"] <--> WEB
```

### Core & Serving Tables (What One Row Means)

| Table | Row Grain (1 row =) | Baseline Rows | Purpose |
|---|---|---:|---|
| `core.dim_rep` | 1 sales rep (`rep_id`) | `20` | Team membership (`Season & Premium`, `Group Sales`, `Inside Sales`). |
| `core.dim_game` | 1 logical home game (`G01`–`G41`) | `41` | Active schedule joined 1:1 with `plan.csv` + reschedule metadata (`G15`). |
| `core.dim_fan` | 1 canonical fan (`fan_id` = UUIDv5 of `email_norm`) | `20,347` | Unified golden record across CRM, Ticketing, and Email. |
| `core.bridge_fan_identity` | 1 `(source_system, source_id)` mapping | `21,434` | Lossless lineage for all `9,355` CRM `contact_id`s and `12,079` `ticketing_account_id`s. |
| `core.dim_campaign` | 1 email campaign (`campaign_id`) | `11` | Campaign names and active date bounds. |
| `core.fact_order_line` | 1 deduped, post-restatement order line | `67,497` | Auditable ticketing ledger (signed `refund`/`exchange_out`, `is_comp` flag, UTC + ET business date). |
| `core.fact_email_event` | 1 email event (`sent`/`open`/`click`/`bounce`/`unsubscribe`) | `91,069` | Normalized UTC engagement timeline. |
| `mart.fan_game_holdings` | 1 `(fan_id, game_id)` pair with order history | `65,418` | Instant seat-holding eligibility, paid vs. comp seats, and refund/exchange recovery flags (`0` negative). |
| `mart.fan_360` | 1 canonical fan pre-aggregated across all 3 systems | `20,347` | Sub-20ms serving table powering call-list scoring, filter chips, and leadership insights. |
| `mart.game_pacing` | 1 home game vs. plan | `41` | Paid seats, comp seats, revenue gap, attainment %, capacity %, and 7d velocity. |
| `mart.game_section_pacing` | 1 `(game_id, section)` pair | `123` | `Club`, `Lower Bowl`, and `Upper Bowl` volume, revenue, and avg paid price. |
| `mart.data_freshness` | 1 singleton row (`id = 1`) | `1` | Last successful load timestamp, `data_through_date`, `as_of_date`, and restatement summary. |
| `app.call_outcomes` | 1 rep call disposition log | *grows with use* | Persists rep call outcomes, notes, and snoozes across nightly ETL reloads. |

### Key Modeling Decisions
1. **Cross-System Identity Matching (`ADR-002`):** Matched strictly on `email_norm = trim(lower(email))` (preserving Gmail dots to avoid synthetic collisions). Generates a deterministic `UUIDv5(PLAYMAKER_FAN_NS, email_norm)` so `fan_id` never drifts across reloads and `app.call_outcomes` stays permanently linked. All `257` multi-account buyers and `266` duplicate CRM records are preserved in `core.bridge_fan_identity`.
2. **Generalized US Eastern Restatement Handling (`ADR-003`):** The ticketing vendor's Jan 5 restatement covers the **US Eastern (`America/New_York`) business day** (`2027-01-05T05:00:00Z` to `2027-01-06T04:59:59Z`) — *not* UTC midnight-to-midnight. The loader scans `corrections/ticketing_restatement_YYYY-MM-DD.csv` chronologically, validates every row's Eastern business date via `ZoneInfo("America/New_York")` (DST-safe), replaces that date's working lines (`955` rows / `\$138,727.05` → `860` rows / `\$169,725.69`, net **`+\$30,998.64`**), and logs the delta in `raw.applied_corrections`.
3. **CRM Survivorship & Conservative DNC Merge (`ADR-004`):** Strips dirty sentinels (`""`, `null`, `NULL`, `N/A`, `-`), normalizes mixed-case `stage` and 4 phone formats into E.164, merges `do_not_call` with **`BOOL_OR`** (protecting all 7 duplicate-email DNC conflicts), and takes the **first non-null value per column** ordered by `last_activity_at DESC, contact_id ASC` — preventing 36 rep assignments from being wiped out where the newer duplicate row had `assigned_rep_id = NULL`.
4. **Rescheduled Game `G15` & Paid vs. Comp Separation (`ADR-005`, `ADR-006`):** `G15` (Lakeshore Lynx) was postponed from `2026-12-03` to `2027-02-18`; `core.dim_game` keeps the active scheduled row with `was_rescheduled = TRUE` and `original_game_date = 2026-12-03` while carrying all existing ticket orders forward intact. `comp` tickets (`\$0`) are tracked separately so `tickets_attainment_pct` reflects paid sales against plan. Relative windows anchor to configurable `AS_OF_DATE` (`2027-01-12` for the snapshot; `CURRENT_DATE` in live operation).
5. **Single-Transaction Idempotency (`ADR-001`, `ADR-008`):** Every run executes `TRUNCATE` (staging/core/mart only, never `app.*`) → PostgreSQL `COPY` → mart SQL rebuild → `mart.data_freshness` upsert → SQL integrity assertions inside one atomic transaction. Running the loader twice produces byte-for-byte identical totals (`67,497` lines, `\$16,881,831.42` net revenue); any mid-load failure rolls back cleanly to the last known-good snapshot.

Full specs and ADRs live in [project/data-model.md](project/data-model.md), [project/decisions.md](project/decisions.md), [project/architecture.md](project/architecture.md), and [project/api-contract.md](project/api-contract.md).

---

## Call-List Ranking & Rep Workflow

### Eligibility & Territory Rules
- **Compliance first:** Hard-excludes all `454` `do_not_call` fans. Default call sheet requires `phone_e164 IS NOT NULL` (`7,332` callable fans). Email unsubscribes/bounces remain callable with an explicit warning badge.
- **Strict territory isolation (`ADR-011`):** Each rep sees **My Book** only. Unassigned CRM contacts (`2,836` callable) and non-CRM buyers (`5,267`) are surfaced exclusively in Manager/Director views to prevent double-dialing and territory collisions.
- **Season & Premium Add-On Mode (`ADR-009`):** All `700` Season Ticket Holders already hold seats for all 21 remaining games. Rather than showing an empty call list for all 6 Season & Premium reps, selecting one automatically switches to **STH Add-On / Upgrade Mode** (badged `Add-On`), ranking STHs by Club upgrade headroom, season spend scale, and fresh email intent.

### Transparent 0–100 Scoring Model (5 Orthogonal Signals)

| Component | Weight | Why & How It Scores |
|---|---:|---|
| **1. Recent Email Intent** | **0–30** | Steep marketing decay: unconverted clicks `<=3d` (**+30**), `4–7d` (**+16**), `8–14d` (**+6**, supporting), `15–30d` (**+2**, background); opens `7d` (**+8**), `30d` (**+3**). **Converted-click suppression:** if a fan purchased *after* their last email click (`last_purchase_at > last_email_click_at`), click intent drops to `0` so purchase momentum leads instead of a stale pre-purchase click. |
| **2. Buyer Value & Commitment** | **0–25** | Active Group buyers (**+25**), unbooked Corporate prospects (**+20**), Partial Plan holders missing this game (**+22**), repeat/high-spend à-la-carte Single Game Buyers (**+20** / **+15** / **+10** — badged `Repeat Single-Game` in UI when 2+ games), Lapsed (**+12** / **+8**), Prospect (**+7**), Lead (**+5**). *(STH Mode: +22 Bowl upgrade targets, +18 Club.)* |
| **3. Game Fit / STH Scale** | **0–20** | Makes the list genuinely change per game: bought same opponent before (**+12**) + weekend/weeknight habit match (**+8** strong / **+4** moderate). *(STH Mode: season spend scale + Club upgrade headroom.)* |
| **4. Momentum & Recovery** | **0–15** | Refunded or exchanged out of *this* game with `net_seats = 0` (**+15** recovery call); else recent purchase `<=14d` (**+12**), `15–45d` (**+8**), `46–90d` (**+4**). |
| **5. Touch Cadence & Cooldown** | **-5 to +10** | Untouched `>60d`/never (**+10**), `15–60d` (**+7**), `4–14d` (**+3**). Touched `<=3d` gets a **soft `-5 pt` penalty + amber `Touched Xd ago` badge** rather than hard-hiding a hot inbound clicker. |

Every row displays a **1-line call reason** built from the top 2 scoring clauses, an expandable **5-bar Score Breakdown popover**, zero-training **Filter Chips** (`Hot Email Clickers` tightened to unconverted ≤7d clicks, `Partial Plan Gaps`, `Group Accounts`, `Refund Recovery`, `Overdue Touch`), a **Fan Detail slide-over drawer**, persistent **Call-Outcome Logging** (`app.call_outcomes`), and a lightweight **`sessionStorage` Call Checklist** stamped with `dataThroughDate + lastSuccessAt` that resets automatically on every nightly refresh.

---

## Manager & Sales Director Views (And Why We Picked Them)

1. **Manager Game Pacing Dashboard (`/pacing`):** All 21 remaining home games (total gap **\$6.08M**, **51.8%** attainment, `16` games under 55%), sortable by date, revenue gap, or attainment %, with expandable **`Club` / `Lower Bowl` / `Upper Bowl`** section breakdowns, `G15` rescheduled callout, 7-day sales velocity, and 1-click **`Open Call List →`** jump links.
2. **Sales Director Monday-Morning Insights (`/insights` + inline Manager Fan Base Overview on `/`):** Profiling the joined dataset exposed three immediate revenue leaks a sales director cannot see in siloed tools:
   - **5,267 Whitespace Buyers (\$3.39M spend, `2,876` repeat buyers):** Active paying fans who bought tickets directly and have *never* been entered into the CRM (zero phone numbers). Surfaced with **1-click CSV export** for CRM import/enrichment.
   - **2,836 Callable Unassigned CRM Contacts (\$1.29M spend, `752` ≥\$500, `103` hot unconverted 7d clickers):** High-value leads sitting unowned — kept off individual rep sheets to avoid collisions and surfaced to leadership for clean assignment.
   - **20-Rep Workload Balance & Recovery Queues:** Per-rep callable book size vs. overdue `>60d` touches vs. hot 7d clickers, plus `657` lapsed callable buyers, `203` upcoming refund-recovery fans, and recent email campaign click performance.

---

## Stack, GCP Production Deployment & Operations

- **Stack:** Python 3.12 (`uv` + `psycopg[binary]` + `google-cloud-storage` + `pytest`) for the ETL, Next.js 15 (App Router, strict TypeScript, Tailwind CSS, direct parameterized `pg`) for the web app, and PostgreSQL 16 — matching the team's reference stack while keeping abstractions flat and queries under 20ms.
- **GCP Hosting & Cost:** Deployed on **Cloud Run Service** (`playmaker-web`, `min-instances=0`), **Cloud Run Job** (`playmaker-etl`) + **Cloud Scheduler** (`0 5 * * *` `America/New_York`), **Cloud SQL PostgreSQL 16** (`db-f1-micro`, `--edition=ENTERPRISE`, 10 GB SSD — ~\$10–\$12/mo, well under \$30), **Cloud Storage** (CSV drops + `corrections/`), **Artifact Registry**, and **Cloud Build** (`cloudbuild.yaml`).
- **Nightly Load & Failure Behavior:**
  - Cloud Scheduler invokes `playmaker-etl` nightly at 5:00 AM ET; operators can also run ad-hoc restatement loads anytime via `gcloud run jobs execute playmaker-etl --region us-east1 --wait`.
  - Any schema, restatement, or assertion error rolls back the single database transaction and exits non-zero (firing Cloud Monitoring Job failure alerts) while leaving `core`, `mart`, and `mart.data_freshness` intact at the last known-good snapshot.
  - `GET /api/health` returns HTTP `200` when fresh and HTTP `503` if the DB is unreachable or `last_success_at` exceeds `FRESHNESS_SLA_HOURS` (`26h` in prod), paired with the persistent header **Freshness Badge** in the UI.

Full GCP bootstrap and deploy commands: [infra/gcp-setup.sh](infra/gcp-setup.sh), [infra/deploy-manual.sh](infra/deploy-manual.sh), and [project/architecture.md](project/architecture.md).

---

## What We Left Out on Purpose & What We'd Do Next With Another Week

### Intentionally Left Out (To Ship `first-useful` Fast and Stay Lean)
- **Authentication / RBAC:** Used a lightweight Rep Selector + Manager View switcher instead of wiring full OIDC/Entra ID/IAP login so any rep or manager can inspect every role immediately.
- **UI Component / E2E Tests:** Focused automated testing strictly on pure business logic (`pytest` for ETL transforms/restatements/DNC survivorship; `vitest` for scoring/ranking/validation) with minimal mocking.
- **Separate Audit DB Connection for In-App Failure Banners (`ADR-008`):** Kept the ETL to a single atomic transaction + 1-row `mart.data_freshness` badge + Cloud Run Job alerting rather than dual-connection audit plumbing.
- **Terraform & Direct CRM Write-Back:** Used a clean, idempotent `gcloud` setup script and local `app.call_outcomes` storage rather than multi-environment Terraform modules or live CRM API mutations.

### Next With Another Week (See [project/next-steps.md](project/next-steps.md))
- **Move / Align with Azure:** Port hosting to Azure Container Apps, Azure Database for PostgreSQL Flexible Server, Azure Blob Storage, and Microsoft Entra ID auth.
- **Terraform IaC:** Replace imperative shell provisioning with declarative, state-tracked Terraform modules.
- **Direct Source API Integrations:** Connect directly to the CRM, ticketing, and email APIs to replace nightly CSV drops and enable bi-directional CRM write-back.
- **Multi-Channel Rep Outreach & Automated Missing-Data Recovery:** Add email, WhatsApp, and SMS outreach channels for reps, plus automated preference-center workflows to capture missing phone numbers for the `5,267` Whitespace Buyers and `1,368` phone-less CRM contacts.
- **Closed-Loop Conversion Attribution:** Link logged `app.call_outcomes` to subsequent `core.fact_order_line` purchases within 7–14 days to empirically calibrate scoring weights.

---

## How We Used AI Tools (And What We Checked Ourselves)

- **Workflow:** Used an AI **Solution Architect** agent to profile the raw CSVs and write authoritative specs in `project/`, then orchestrated **4 specialized engineering agents** (`data-engineer`, `backend-engineer`, `frontend-engineer`, `infra-engineer`) in parallel with strictly disjoint file ownership, flat module hierarchies, and incremental feature/chore commits.
- **What we personally reviewed, pushed back on, and verified:**
  - **ADR & scope discipline:** Split bundled `ADR-005` into separate paid/comp pacing (`ADR-005`) and configurable `AS_OF_DATE` (`ADR-006`) decisions; pushed back on over-engineered dual-transaction audit logging (`ADR-008`) in favor of the lightweight 1-row `mart.data_freshness` table + header badge; standardized domain naming on `fan` (`dim_fan`, `fan_360`).
  - **Territory & UX judgment:** Kept Unassigned CRM contacts as a manager/director coverage statistic instead of an open rep pool to prevent double-dialing; added a dedicated Manager Fan Base overview and a `sessionStorage` call checklist that auto-resets on data refresh.
  - **Live ranking audit:** Inspected real fans in the running UI — caught that a 4-game buyer (*Christopher Sanders*) had an inflated rank from a 14-day-old email click that had already converted into a newer purchase, and clarified the confusing `Single Game Buyer` badge (`Repeat Single-Game`), steepened click decay, and added converted-click suppression.
  - **End-to-end data & infra verification:** Wiped local Postgres and ran the ETL *without* `corrections/` (`67,592` lines, `\$16,850,832.78`) and then *with* the Jan 5 restatement (`67,497` lines, `\$16,881,831.42`, exact `+\$30,998.64` delta), verified double-run idempotency, and tested Cloud SQL provisioning against a clean GCP project (catching and fixing the `--edition=ENTERPRISE` flag for `db-f1-micro`).
