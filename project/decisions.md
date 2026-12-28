# Playmaker — Architecture Decision Records (ADRs)

This log records key technical and product decisions made for Playmaker. Each ADR is concise, evidence-based, and treated as authoritative by all engineering workstreams.

---

## ADR-001: Three-Layer PostgreSQL Schema Architecture (`raw` / `core` / `mart`)

- **Status:** Accepted
- **Context:** Playmaker must ingest nightly CSV exports from three heterogeneous source systems (Ticketing, CRM, Email) plus vendor restatement files, while serving fast interactive call lists and pacing dashboards for 20 sales reps and sales leadership.
- **Decision:** Use PostgreSQL with three cleanly separated data schemas (`raw` for staging and ETL/correction audit logs, `core` for normalized canonical dimensions/facts/identity bridge, and `mart` for precomputed serving tables) reloaded atomically inside a single database transaction.
- **Consequences:**
  - *Pros:* Sub-20ms web queries against `mart.*` without complex runtime joins; full operational auditability in `raw.etl_runs` and `raw.applied_corrections`; zero partial-load visibility because `core` and `mart` swap atomically.
  - *Cons:* Slight ETL overhead to rebuild `mart` nightly (under a few seconds at current ~200k-row scale, easily scalable to millions of rows before requiring incremental mart updates).

---

## ADR-002: Email-Based Identity Resolution & Deterministic UUIDv5 `fan_id`

- **Status:** Accepted
- **Context:** Fans appear across Ticketing (with 257 emails spanning multiple `ticketing_account_id`s), CRM (with 266 duplicate emails across distinct `contact_id`s), and Email engagement logs. No shared cross-system customer ID exists, while `trim(lower(email))` achieves zero name mismatches across systems and zero blank emails.
- **Decision:** Resolve canonical identity strictly via `email_norm = trim(lower(email))` without stripping Gmail dots or plus-aliases. Generate `core.dim_fan.fan_id` deterministically via `UUIDv5(PLAYMAKER_FAN_NS, email_norm)` and preserve every source ID in `core.bridge_fan_identity`.
- **Consequences:**
  - *Pros:* 100% deterministic `fan_id` across idempotent nightly reloads; deep-links, bookmarks, and future `app.*` tables never break when `core` reloads; full lineage back to every CRM `contact_id` and `ticketing_account_id`.
  - *Cons:* If a single fan uses two completely different email addresses, they appear as two distinct `fan_id`s (acceptable without verified phone/household graph).

---

## ADR-003: Generalized US Eastern Business-Day Restatement Mechanism

- **Status:** Accepted
- **Context:** Vendor ticketing restatement files replace a full **US Eastern (`America/New_York`) business day** of order lines (e.g., `2027-01-05` covers `2027-01-05T05:00:00Z` through `2027-01-06T04:59:59Z`), rather than a UTC midnight-to-midnight day. Future drops may include additional restatement files across both EST and EDT dates.
- **Decision:** Implement a generalized correction loader that scans `DATA_DIR/corrections/ticketing_restatement_YYYY-MM-DD.csv` in chronological order, converts `created_at` to `America/New_York` via IANA `ZoneInfo`, validates that all correction rows match the filename date, replaces all working order lines for that Eastern business date, and logs exact counts and revenue deltas to `raw.applied_corrections`.
- **Consequences:**
  - *Pros:* Accurate financial reconciliation (e.g., +`$30,998.64` net delta on `2027-01-05`), automatic EST/EDT DST handling, zero hardcoded dates, and strictly idempotent nightly execution.
  - *Cons:* Requires vendor correction filenames to follow the `ticketing_restatement_YYYY-MM-DD.csv` convention.

---

## ADR-004: CRM Survivorship, Conservative DNC Merge & Contactability Channels

- **Status:** Accepted
- **Context:** Duplicate CRM records share the same `email_norm` and identical name/phone/company/stage values, but differ in `last_activity_at`, `do_not_call` (including 7 compliance conflicts where one row is `TRUE` and the other is `FALSE`/`NULL`), and `assigned_rep_id` (where 36 of 69 differences have `NULL` on the *newer* row and a valid rep on the *older* row). Additionally, 5,267 ticket buyers are not in CRM (no phone number), and 181 email unsubscribes overlap minimally (only 2) with CRM `do_not_call`.
- **Decision:**
  1. Merge `do_not_call` conservatively with `BOOL_OR` (`TRUE` wins across all duplicate rows). Hard-exclude `do_not_call = TRUE` from all phone call lists.
  2. Merge nullable CRM attributes (`assigned_rep_id`, `phone`, `company`, `crm_stage`, names) by picking the first non-null value ordered by `last_activity_at DESC NULLS LAST, contact_id ASC`.
  3. Track `email_unsubscribed` and `email_bounced` separately from `do_not_call` (surface badges on call lists without hard-blocking phone calls; hard-exclude unsubscribes/bounces from email-outreach views).
  4. Default the rep Call List to callable prospects (`phone_e164 IS NOT NULL AND NOT do_not_call`), while surfacing **Whitespace Buyers** (no phone / not in CRM) as an executive coverage-gap view for leadership (see ADR-011).
- **Consequences:**
  - *Pros:* Zero DNC compliance leaks, preserves all 36 at-risk rep assignments, keeps dial sheets clean and phone-ready while still unlocking the 5,267 whitespace ticket buyers.
  - *Cons:* Reps working whitespace buyers must switch to the email-outreach view or enrich phone numbers in CRM.

---

## ADR-005: Paid vs. Comp Ticket Pacing

- **Status:** Accepted
- **Context:** Promotional `comp` order lines carry `$0.00` revenue and should not mask paid ticket shortfalls against revenue and ticket sales plans, while still occupying physical seats toward the 8,500 arena capacity.
- **Decision:** Separate `paid_seats_sold` and `comp_seats_issued` in `mart.game_pacing` and `mart.game_section_pacing`. Measure `tickets_attainment_pct` against `plan.tickets_plan` using **paid net seats**, display `comp_seats_issued` transparently alongside it, and compute `capacity_utilization_pct` using total net seats (`paid + comp`).
- **Consequences:**
  - *Pros:* Honest sales pacing metrics aligned with revenue targets, with full visibility into complimentary seat volume and real remaining arena capacity.
  - *Cons:* UI must label paid vs. comp clearly so stakeholders aren't confused when total seats held exceed paid seats sold.

---

## ADR-006: Configurable `AS_OF_DATE` for Relative Metrics

- **Status:** Accepted
- **Context:** Relative time calculations (`days_until_game`, rolling 7-day sales velocity, and 30-day email engagement windows) must evaluate accurately against both a historical data snapshot (e.g., `2027-01-12`) and live nightly production dates without depending on the host wall clock.
- **Decision:** Anchor all relative time calculations in the ETL pipeline and serving layer to an explicit, configurable `AS_OF_DATE` parameter (defaulting to `CURRENT_DATE` in live operation and pinned to `2027-01-12` when loading the current dataset). Record the effective `as_of_date` on each `raw.etl_runs` row.
- **Consequences:**
  - *Pros:* Deterministic, reproducible metrics across snapshot replays, local development, automated tests, and live nightly runs.
  - *Cons:* Operators or scripts replaying historical exports must pass `AS_OF_DATE` explicitly.

---

## ADR-007: Read-Only `first-useful` Release with Isolated `app` Schema

- **Status:** Accepted
- **Context:** Getting a reliable, ranked call list deployed to sales reps quickly (`first-useful`) is the highest priority, while post-`first-useful` iterations will likely add rep workflow state (e.g., marking prospects as called, logging notes, snoozing).
- **Decision:** Keep the `first-useful` release strictly read-only on top of `mart` and `core`, and reserve an isolated `app` schema (starting with `app.call_outcomes`) for post-`first-useful` rep state. The ETL pipeline never truncates `app.*`, and `app.*` joins to `core.dim_fan` via deterministic UUIDv5 `fan_id` (logical reference, no cascading delete).
- **Consequences:**
  - *Pros:* Fastest path to a deployed, high-value `first-useful` release with zero auth/concurrency write complexity upfront, and zero schema rework when call logging is added next.
  - *Cons:* Reps cannot persist call dispositions inside Playmaker until the post-`first-useful` `app.call_outcomes` feature ships.

---

## ADR-008: Lightweight Pipeline Freshness Visibility & Health Check

- **Status:** Accepted
- **Context:** Reps and managers need clear visibility into when Playmaker's data was last successfully refreshed so they never unknowingly act on stale numbers, and operators need basic monitoring if a nightly load stops succeeding. However, managing a second audit database connection and per-source lineage tables adds unnecessary complexity for `first-useful`.
- **Decision:**
  1. Keep the entire nightly load inside a **single atomic PostgreSQL transaction**. As the final step before commit, write a single row to `mart.data_freshness` (`last_success_at`, `data_through_date`, `as_of_date`, `corrections_summary`). If a run fails midway, the single transaction rolls back, leaving both the data and `last_success_at` at the last known-good snapshot.
  2. Display a compact freshness badge in the UI header (`Data through <data_through_date> · Updated <last_success_at>`), shifting to an amber stale indicator if `last_success_at` exceeds the freshness SLA (`26h` in live mode).
  3. Rely on the scheduled job runner's native failure alerts (non-zero exit code) plus a lightweight `GET /api/health` endpoint that queries `mart.data_freshness` (HTTP `200` when healthy, HTTP `503` if DB is unreachable or stale past SLA).
- **Consequences:**
  - *Pros:* Minimal code and zero extra transaction/connection plumbing for `first-useful`; impossible to show a misleading refresh timestamp on partial failures; easy to extend with per-source lineage or in-app failure history later if needed.
  - *Cons:* Failed runs are surfaced via the job runner's alerts and staleness SLA rather than an explicit "last run failed" error message inside the UI.

---

## ADR-009: Season & Premium STH Add-On / Upgrade Mode

- **Status:** Accepted
- **Context:** All 700 Season Ticket Holders in CRM are owned exclusively by the 6 `Season & Premium` reps, and all 700 already hold seats for all 21 remaining home games. Applying the standard "exclude fans holding seats for target game" rule would leave every `Season & Premium` rep with an empty call list (`0` fans) for every upcoming game.
- **Decision:** Keep the seat-holding exclusion for `Inside Sales`, `Group Sales`, and `All Reps` views, but automatically run `Season & Premium` reps' *My Book* in **STH Add-On / Upgrade Mode**. Include their callable Season Ticket Holders with an explicit badge (`"Already holds seats — Guest Add-On / Upgrade"`) and swap Game Fit scoring to Account Scale & Club Upgrade Headroom.
- **Consequences:**
  - *Pros:* All 20 reps across all 3 teams get an immediately actionable, tailored call list on day one; zero confusion about why an STH appears on a game's call sheet.
  - *Cons:* Requires a lightweight mode flag in the scoring module and UI banner when a `Season & Premium` rep is selected.

---

## ADR-010: Transparent 5-Signal Scoring, Soft Cooldown & Zero-Training Filter Chips

- **Status:** Accepted
- **Context:** Sales reps reject opaque "black-box" lead scores and will not configure complex weight sliders before making morning calls. At the same time, hiding recently contacted fans completely risks suppressing someone who clicked a promotional email yesterday.
- **Decision:**
  1. Score every eligible fan on a deterministic `0–100` scale across 5 orthogonal components: **Recent Email Intent** (`0–30`), **Buyer Value & Commitment** (`0–25`), **Game Fit** (`0–20`), **Purchase Momentum & Refund Recovery** (`0–15`), and **Touch Cadence & Cooldown** (`-5 to +10`).
  2. Apply a **soft `-5 pt` cooldown penalty** + visible `"Touched Xd ago"` badge for CRM activity within 3 days instead of hard-hiding the fan.
  3. Surface the top 2 scoring drivers as a crisp 1-line call reason, pair each score pill with an expandable 5-bar breakdown, and provide single-click filter chips (`Hot Email Clickers`, `Partial Plan Gaps`, `Group Accounts`, `Refund Recovery`, `Overdue Touch 60d+`) instead of weight-tuning sliders.
- **Consequences:**
  - *Pros:* Zero rep training required, instant trust via explainable reasons, hot inbound clickers never disappear due to a recent touch, and scoring logic stays simple and unit-testable.
  - *Cons:* Weight adjustments require a code/config change rather than live end-user sliders (acceptable for v1; easy to parameterize later if needed).

---

## ADR-011: Strict Territory Isolation for Reps; Unassigned & Whitespace in Leadership Views

- **Status:** Accepted
- **Context:** `3,528` CRM contacts (`2,836` callable, including `752` with ≥`$500` spend and `105` recent 7-day clickers) have no assigned rep, and `5,267` ticket buyers (`$3.39M` spend) are not yet in CRM. Exposing an open unassigned pool directly to all 20 reps without CRM assignment locks would cause territory collisions and double-dialing.
- **Decision:** Restrict rep call lists strictly to each rep's assigned CRM book (`My Book`), with an **All Reps / Team View** available for managers. Surface the **Unassigned CRM Pool** and **Whitespace Buyers** exclusively on Sales Manager / Director coverage-gap views as actionable executive statistics and top-account lists for structured assignment in CRM.
- **Consequences:**
  - *Pros:* Clean territory discipline, zero double-dialing across reps, and a high-leverage Monday-morning executive view highlighting over `$3.39M` in uncaptured CRM whitespace and `2,836` unassigned callable leads.
  - *Cons:* Reps cannot self-claim unassigned leads inside Playmaker until CRM ownership is assigned by managers (aligns with read-only `first-useful` scope per ADR-007).

---

## ADR-012: Implementation Stack — Python (`uv`) ETL, Next.js Strict TS, Direct `pg`, PostgreSQL 16

- **Status:** Accepted
- **Context:** Playmaker requires a fast, reliable nightly CSV ingestion pipeline (~200k rows with strict validation and bulk loading), an interactive low-latency web application, and clear separation between data engineering and UI workstreams.
- **Decision:** Build the ETL in **Python 3.12** managed with **`uv`**, **`psycopg[binary]`** (bulk `COPY`), and **`pytest`**; build the web app and HTTP API in **Next.js 15 (App Router)** with **strict TypeScript**, **Tailwind CSS**, and direct parameterized SQL via **`pg`** (no heavy ORM); store all data in **PostgreSQL 16**.
- **Consequences:**
  - *Pros:* Sub-3-second bulk loads via `psycopg` `COPY`; explicit, auditable SQL queries matching `data-model.md` 1:1 with zero ORM translation overhead; strict end-to-end TypeScript contracts between API and UI.
  - *Cons:* SQL schema changes require maintaining explicit TypeScript row mappers rather than generated ORM models (mitigated by shared `web/src/types/api.ts` and automated tests).

---

## ADR-013: Production Platform — Google Cloud Platform (Cloud Run, Cloud SQL, GCS, Cloud Build)

- **Status:** Accepted
- **Context:** Playmaker needs a cost-effective, production-grade deployment with one-command local parity (`docker compose up --build`), managed PostgreSQL, automated nightly ETL execution with failure alerting, and CI/CD.
- **Decision:** Deploy on **Google Cloud Platform**:
  - **Cloud Run Service** (`playmaker-web`) running the standalone Next.js container.
  - **Cloud Run Job** (`playmaker-etl`) triggered nightly by **Cloud Scheduler** (plus manual `gcloud run jobs execute` for ad-hoc restatement runs).
  - **Cloud SQL (PostgreSQL 16)** connected via native Cloud SQL Unix sockets (`/cloudsql/...`) from Cloud Run.
  - **Cloud Storage (GCS)** for incoming CSV drops and `corrections/` restatement files.
  - **Artifact Registry** + **Cloud Build** (`cloudbuild.yaml`) for automated testing, container builds, and deployments.
- **Consequences:**
  - *Pros:* Identical Docker containers locally and in production; scale-to-zero cost efficiency on Cloud Run; native IAM/Workload Identity (no static GCS keys); built-in Cloud Monitoring alerts on failed ETL jobs and `/api/health` checks.
  - *Cons:* Requires initial GCP project bootstrap (`infra/gcp-setup.sh`) and careful `pg` connection-pool sizing + Unix socket handling.

---

## ADR-014: Pluggable ETL Source Reader (`LocalDirSource` & `GcsSource`)

- **Status:** Accepted
- **Context:** Local development mounts CSV files read-only into the Docker `etl` container (`/data`), whereas production ingests nightly exports and vendor restatements from a Google Cloud Storage bucket (`gs://<bucket>/<prefix>`).
- **Decision:** Implement a minimal `SourceReader` protocol controlled by a single `DATA_SOURCE` environment variable, dispatching to `LocalDirSource` for filesystem paths and `GcsSource` (`google-cloud-storage` via ADC) for `gs://` URIs, with identical chronological discovery of `corrections/ticketing_restatement_YYYY-MM-DD.csv`.
- **Consequences:**
  - *Pros:* Zero environment-specific branching in transformation or load logic; effortless local testing of the exact same ETL code that runs in Cloud Run Jobs; no external data copied into source control.
  - *Cons:* Adding a future source (e.g., SFTP or S3) requires implementing one small adapter class conforming to `SourceReader`.
