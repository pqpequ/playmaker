# Playmaker — Data Model & Pipeline Specification

**Status:** Approved  
**Database Engine:** PostgreSQL 16+  
**Arena Timezone:** `America/New_York` (US Eastern)  
**Configurable Reference Date:** `AS_OF_DATE` (defaults to `CURRENT_DATE` in live production; pinned to `2027-01-12` for the current season snapshot covering activity through `2027-01-11`).

---

## 1. Architecture Overview

Playmaker uses a three-layer PostgreSQL schema architecture (`raw`, `core`, `mart`) plus a dedicated `app` schema isolated from nightly ETL reloads:

```text
Source CSV Drops (DATA_DIR)
        │
        ▼
┌─────────────────────────────────────────┐
│  raw   (Staging & Operational Audit)    │  Untransformed drops, ETL run logs, correction manifests
└─────────────────────────────────────────┘
        │  Clean, deduplicate, restate, resolve identity (single atomic transaction)
        ▼
┌─────────────────────────────────────────┐
│  core  (Canonical Normalized Model)     │  Dimensions, identity bridge, signed order ledger, email events
└─────────────────────────────────────────┘
        │  Precompute aggregates & serving views (same atomic transaction)
        ▼
┌─────────────────────────────────────────┐
│  mart  (Serving / Analytics Layer)      │  Sub-20ms query tables for Call List, Pacing, and Insights
└─────────────────────────────────────────┘

┌─────────────────────────────────────────┐
│  app   (Reserved Application State)     │  Never truncated by ETL; joins via deterministic UUIDv5 fan_id
└─────────────────────────────────────────┘
```

### Entity-Relationship Diagram (`core` & `mart`)

```mermaid
erDiagram
    DIM_REP ||--o{ DIM_FAN : "assigned_rep_id"
    DIM_FAN ||--|{ BRIDGE_FAN_IDENTITY : "fan_id"
    DIM_FAN ||--o{ FACT_ORDER_LINE : "fan_id"
    DIM_FAN ||--o{ FACT_EMAIL_EVENT : "fan_id"
    DIM_GAME ||--o{ FACT_ORDER_LINE : "game_id"
    DIM_CAMPAIGN ||--o{ FACT_EMAIL_EVENT : "campaign_id"

    DIM_FAN ||--|| FAN_360 : "fan_id"
    DIM_FAN ||--o{ FAN_GAME_HOLDINGS : "fan_id"
    DIM_GAME ||--o{ FAN_GAME_HOLDINGS : "game_id"
    DIM_GAME ||--|| GAME_PACING : "game_id"
    DIM_GAME ||--|{ GAME_SECTION_PACING : "game_id"

    DIM_REP {
        text rep_id PK
        text name
        text team
    }

    DIM_GAME {
        text game_id PK
        date game_date
        time puck_drop_local
        timestamptz puck_drop_at
        text opponent
        text status
        int capacity
        int tickets_plan
        numeric revenue_plan_usd
        boolean was_rescheduled
        date original_game_date
    }

    DIM_FAN {
        uuid fan_id PK
        text email_norm UK
        text first_name
        text last_name
        text phone_e164
        text company
        text crm_stage
        text assigned_rep_id FK
        boolean do_not_call
        boolean email_unsubscribed
        boolean email_bounced
        boolean in_crm
        boolean in_ticketing
        boolean in_email
    }

    BRIDGE_FAN_IDENTITY {
        text source_system PK
        text source_id PK
        uuid fan_id FK
        text source_email_raw
        boolean is_primary
    }

    DIM_CAMPAIGN {
        text campaign_id PK
        text campaign_name
        timestamptz first_event_at
        timestamptz last_event_at
    }

    FACT_ORDER_LINE {
        text order_line_id PK
        text order_id
        uuid fan_id FK
        text game_id FK
        text section
        int seats
        numeric line_total_usd
        text line_type
        text plan_type
        boolean is_comp
        timestamptz created_at
        date business_date_et
    }

    FACT_EMAIL_EVENT {
        text event_id PK
        uuid fan_id FK
        text campaign_id FK
        text event_type
        timestamptz event_at
    }

    FAN_360 {
        uuid fan_id PK
        int lifetime_paid_seats
        numeric lifetime_net_revenue_usd
        int email_clicks_30d
        boolean is_callable
    }

    FAN_GAME_HOLDINGS {
        uuid fan_id PK
        text game_id PK
        int net_seats
        int paid_seats
        int comp_seats
        boolean has_active_seats
        boolean has_refunded
    }

    GAME_PACING {
        text game_id PK
        int paid_seats_sold
        int comp_seats_issued
        numeric net_revenue_usd
        numeric tickets_attainment_pct
        numeric revenue_attainment_pct
        int days_until_game
    }

    GAME_SECTION_PACING {
        text game_id PK
        text section PK
        int paid_seats_sold
        int comp_seats_issued
        numeric net_revenue_usd
    }
```

---

## 2. Schema Specifications

### 2.1 Layer 1: Ingestion & Audit (`raw`)

Operational audit tables (`etl_runs`, `applied_corrections`) record every successful load and applied vendor restatement. Source staging tables (`*_src`) are truncated and reloaded on every run to mirror the exact input CSV files for reconciliation and debugging.

#### `raw.etl_runs`
- **Grain:** 1 row per successful pipeline execution (committed atomically alongside `core` and `mart`).
- **Columns:**
  - `run_id UUID PRIMARY KEY`
  - `started_at TIMESTAMPTZ NOT NULL`
  - `finished_at TIMESTAMPTZ NOT NULL` (wall-clock completion timestamp in UTC)
  - `as_of_date DATE NOT NULL` (configured reference date for relative windows, e.g., `2027-01-12`)
  - `data_through_date DATE NOT NULL` (latest US Eastern business date observed across activity sources, e.g., `2027-01-11`)
  - `data_dir TEXT NOT NULL`
  - `source_manifest_json JSONB NOT NULL` (file names, SHA-256 checksums, and raw row counts)
  - `row_counts_json JSONB NOT NULL` (final row counts across `core` and `mart`)
- **Indexes:** `INDEX idx_etl_runs_finished (finished_at DESC)`.

#### `raw.applied_corrections`
- **Grain:** 1 row per restatement file applied during a run.
- **Columns:**
  - `run_id UUID NOT NULL REFERENCES raw.etl_runs(run_id)`
  - `correction_file TEXT NOT NULL`
  - `file_sha256 TEXT NOT NULL`
  - `business_date_et DATE NOT NULL`
  - `rows_replaced INTEGER NOT NULL`
  - `rows_inserted INTEGER NOT NULL`
  - `replaced_revenue_usd NUMERIC(12,2) NOT NULL`
  - `inserted_revenue_usd NUMERIC(12,2) NOT NULL`
  - `net_revenue_delta_usd NUMERIC(12,2) NOT NULL`
  - `applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`
  - `PRIMARY KEY (run_id, correction_file)`

#### Source Staging Tables (`raw.*_src`)
All columns stored as raw `TEXT` alongside `_source_file TEXT NOT NULL` and `_loaded_at TIMESTAMPTZ NOT NULL`:
- `raw.reps_src` (`rep_id`, `name`, `team`)
- `raw.games_src` (`game_id`, `game_date`, `puck_drop_local`, `opponent`, `status`, `capacity`) — preserves postponed schedule rows (e.g., `G15` on `2026-12-03`).
- `raw.plan_src` (`game_id`, `tickets_plan`, `revenue_plan_usd`)
- `raw.ticketing_orders_src` (`order_line_id`, `order_id`, `ticketing_account_id`, `email`, `first_name`, `last_name`, `game_id`, `section`, `seats`, `price_per_seat_usd`, `line_total_usd`, `line_type`, `plan_type`, `created_at`)
- `raw.crm_contacts_src` (`contact_id`, `email`, `first_name`, `last_name`, `phone`, `company`, `assigned_rep_id`, `stage`, `last_activity_at`, `do_not_call`)
- `raw.email_events_src` (`event_id`, `email`, `campaign_id`, `campaign_name`, `event_type`, `event_at`)

---

### 2.2 Layer 2: Canonical Normalized Model (`core`)

All timestamps are stored in UTC as `TIMESTAMPTZ`. Monetary amounts use exact `NUMERIC(12,2)`.

#### `core.dim_rep`
- **Grain:** 1 row per sales representative.
- **Columns:**
  - `rep_id TEXT PRIMARY KEY`
  - `name TEXT NOT NULL`
  - `team TEXT NOT NULL CHECK (team IN ('Season & Premium', 'Group Sales', 'Inside Sales'))`

#### `core.dim_game`
- **Grain:** 1 row per logical home game (`G01`–`G41`), combining active schedule and 1:1 revenue/ticket plan.
- **Columns:**
  - `game_id TEXT PRIMARY KEY`
  - `game_date DATE NOT NULL`
  - `puck_drop_local TIME NOT NULL`
  - `puck_drop_at TIMESTAMPTZ NOT NULL` (`game_date + puck_drop_local` in `America/New_York`)
  - `day_of_week SMALLINT NOT NULL CHECK (day_of_week BETWEEN 1 AND 7)` (ISO day of week: `1=Mon`..`7=Sun`)
  - `day_name TEXT NOT NULL` (`Mon`..`Sun`)
  - `is_weekend BOOLEAN NOT NULL` (`day_of_week IN (5, 6, 7)` — Friday/Saturday/Sunday weekend hockey slate)
  - `opponent TEXT NOT NULL`
  - `status TEXT NOT NULL CHECK (status IN ('final', 'scheduled'))`
  - `capacity INTEGER NOT NULL CHECK (capacity > 0)`
  - `tickets_plan INTEGER NOT NULL CHECK (tickets_plan >= 0)`
  - `revenue_plan_usd NUMERIC(12,2) NOT NULL CHECK (revenue_plan_usd >= 0)`
  - `was_rescheduled BOOLEAN NOT NULL DEFAULT FALSE`
  - `original_game_date DATE`
- **Indexes:** `INDEX idx_dim_game_status_date (status, game_date)`.

#### `core.dim_fan`
- **Grain:** 1 row per canonical fan across CRM, Ticketing, and Email systems.
- **Columns:**
  - `fan_id UUID PRIMARY KEY` — deterministic `uuid5(PLAYMAKER_FAN_NS, email_norm)`
  - `email_norm TEXT NOT NULL UNIQUE`
  - `first_name TEXT`
  - `last_name TEXT`
  - `full_name TEXT` (computed clean display name; `NULL` if neither first nor last name exists)
  - `phone_raw TEXT`
  - `phone_e164 TEXT` (`+1XXXXXXXXXX` when valid 10/11-digit North American number)
  - `phone_display TEXT` (`(XXX) XXX-XXXX`)
  - `company TEXT`
  - `crm_stage TEXT` (`Season Ticket Holder`, `Partial Plan`, `Single Game Buyer`, `Group`, `Lapsed`, `Prospect`, `Lead`, or `NULL` if not in CRM)
  - `assigned_rep_id TEXT REFERENCES core.dim_rep(rep_id)`
  - `do_not_call BOOLEAN NOT NULL DEFAULT FALSE`
  - `email_unsubscribed BOOLEAN NOT NULL DEFAULT FALSE`
  - `email_bounced BOOLEAN NOT NULL DEFAULT FALSE`
  - `last_crm_activity_at TIMESTAMPTZ`
  - `in_crm BOOLEAN NOT NULL DEFAULT FALSE`
  - `in_ticketing BOOLEAN NOT NULL DEFAULT FALSE`
  - `in_email BOOLEAN NOT NULL DEFAULT FALSE`
  - `source_crm_count INTEGER NOT NULL DEFAULT 0`
  - `source_ticketing_account_count INTEGER NOT NULL DEFAULT 0`
- **Indexes:** `INDEX idx_dim_fan_rep (assigned_rep_id)`, `INDEX idx_dim_fan_callable (do_not_call, phone_e164) WHERE do_not_call = FALSE AND phone_e164 IS NOT NULL`, `INDEX idx_dim_fan_stage (crm_stage)`.

#### `core.bridge_fan_identity`
- **Grain:** 1 row per `(source_system, source_id)` mapping.
- **Columns:**
  - `source_system TEXT NOT NULL CHECK (source_system IN ('crm', 'ticketing'))`
  - `source_id TEXT NOT NULL` (`contact_id` or `ticketing_account_id`)
  - `fan_id UUID NOT NULL REFERENCES core.dim_fan(fan_id)`
  - `source_email_raw TEXT NOT NULL`
  - `is_primary BOOLEAN NOT NULL DEFAULT FALSE`
  - `PRIMARY KEY (source_system, source_id)`
- **Indexes:** `INDEX idx_bridge_fan_id (fan_id)`.

#### `core.dim_campaign`
- **Grain:** 1 row per email campaign.
- **Columns:**
  - `campaign_id TEXT PRIMARY KEY`
  - `campaign_name TEXT NOT NULL`
  - `first_event_at TIMESTAMPTZ NOT NULL`
  - `last_event_at TIMESTAMPTZ NOT NULL`

#### `core.fact_order_line`
- **Grain:** 1 row per deduplicated, post-restatement ticketing order line.
- **Columns:**
  - `order_line_id TEXT PRIMARY KEY`
  - `order_id TEXT NOT NULL`
  - `fan_id UUID NOT NULL REFERENCES core.dim_fan(fan_id)`
  - `ticketing_account_id TEXT NOT NULL`
  - `game_id TEXT NOT NULL REFERENCES core.dim_game(game_id)`
  - `section TEXT NOT NULL CHECK (section IN ('Club', 'Lower Bowl', 'Upper Bowl'))`
  - `seats INTEGER NOT NULL` (positive for `sale`/`exchange_in`; negative for `refund`/`exchange_out`)
  - `price_per_seat_usd NUMERIC(10,2) NOT NULL`
  - `line_total_usd NUMERIC(12,2) NOT NULL` (`seats * price_per_seat_usd`)
  - `line_type TEXT NOT NULL CHECK (line_type IN ('sale', 'refund', 'exchange_out', 'exchange_in'))`
  - `plan_type TEXT NOT NULL CHECK (plan_type IN ('season', 'partial', 'single', 'group', 'comp'))`
  - `is_comp BOOLEAN NOT NULL` (`plan_type = 'comp'`)
  - `created_at TIMESTAMPTZ NOT NULL`
  - `business_date_et DATE NOT NULL` (`(created_at AT TIME ZONE 'America/New_York')::date`)
  - `source_file TEXT NOT NULL`
- **Indexes:** `INDEX idx_fact_order_game (game_id)`, `INDEX idx_fact_order_fan_game (fan_id, game_id)`, `INDEX idx_fact_order_bdate (business_date_et)`, `INDEX idx_fact_order_created (created_at)`.

#### `core.fact_email_event`
- **Grain:** 1 row per email event.
- **Columns:**
  - `event_id TEXT PRIMARY KEY`
  - `fan_id UUID NOT NULL REFERENCES core.dim_fan(fan_id)`
  - `campaign_id TEXT NOT NULL REFERENCES core.dim_campaign(campaign_id)`
  - `event_type TEXT NOT NULL CHECK (event_type IN ('sent', 'open', 'click', 'bounce', 'unsubscribe'))`
  - `event_at TIMESTAMPTZ NOT NULL`
- **Indexes:** `INDEX idx_fact_email_fan_at (fan_id, event_at DESC)`, `INDEX idx_fact_email_campaign (campaign_id, event_type)`.

---

### 2.3 Layer 3: Precomputed Serving / Analytics Mart (`mart`)

Rebuilt atomically inside the same ETL transaction as `core` so application endpoints query pre-joined, indexed tables with zero runtime multi-way aggregations.

#### `mart.fan_game_holdings`
- **Grain:** 1 row per `(fan_id, game_id)` that has at least one order line.
- **Columns:**
  - `fan_id UUID NOT NULL REFERENCES core.dim_fan(fan_id)`
  - `game_id TEXT NOT NULL REFERENCES core.dim_game(game_id)`
  - `net_seats INTEGER NOT NULL` (`SUM(seats)`)
  - `paid_seats INTEGER NOT NULL` (`SUM(seats) FILTER (WHERE NOT is_comp)`)
  - `comp_seats INTEGER NOT NULL` (`SUM(seats) FILTER (WHERE is_comp)`)
  - `net_revenue_usd NUMERIC(12,2) NOT NULL`
  - `has_active_seats BOOLEAN NOT NULL` (`net_seats > 0`)
  - `has_refunded BOOLEAN NOT NULL` (`BOOL_OR(line_type = 'refund')`)
  - `has_exchanged_out BOOLEAN NOT NULL` (`BOOL_OR(line_type = 'exchange_out')`)
  - `primary_plan_type TEXT` (plan type of most recent positive line, else latest line)
  - `primary_section TEXT` (section of most recent positive line, else latest line)
  - `last_order_at TIMESTAMPTZ NOT NULL`
  - `PRIMARY KEY (fan_id, game_id)`
- **Indexes:** `INDEX idx_fgh_game_active (game_id, has_active_seats)`, `INDEX idx_fgh_fan_active (fan_id, has_active_seats)`.

#### `mart.fan_360`
- **Grain:** 1 row per `fan_id` (all canonical fans).
- **Columns:**
  - `fan_id UUID PRIMARY KEY REFERENCES core.dim_fan(fan_id)`
  - `lifetime_net_seats INTEGER NOT NULL DEFAULT 0`
  - `lifetime_paid_seats INTEGER NOT NULL DEFAULT 0`
  - `lifetime_comp_seats INTEGER NOT NULL DEFAULT 0`
  - `lifetime_net_revenue_usd NUMERIC(12,2) NOT NULL DEFAULT 0`
  - `games_purchased_count INTEGER NOT NULL DEFAULT 0` (games with `net_seats > 0`)
  - `group_games_count INTEGER NOT NULL DEFAULT 0` (games with `net_seats > 0` containing a `group` plan line)
  - `past_games_held_count INTEGER NOT NULL DEFAULT 0` (`status = 'final'` and `net_seats > 0`)
  - `upcoming_games_held_count INTEGER NOT NULL DEFAULT 0` (`status = 'scheduled'` and `net_seats > 0`)
  - `preferred_section TEXT` (mode weighted by positive seats; tie-break by recency)
  - `preferred_plan_type TEXT` (highest commitment tier held: `season > partial > group > single > comp`)
  - `weekend_share NUMERIC(4,3)` (share of positive-seat games on Fri/Sat/Sun; `NULL` if 0 games)
  - `opponents_purchased TEXT[] NOT NULL DEFAULT '{}'` (distinct opponents from positive-seat games)
  - `has_refund_history BOOLEAN NOT NULL DEFAULT FALSE`
  - `last_purchase_at TIMESTAMPTZ` (most recent `sale` or `exchange_in`)
  - `email_sends_30d INTEGER NOT NULL DEFAULT 0` (window: `[AS_OF_DATE - 30d, AS_OF_DATE]` in ET)
  - `email_opens_30d INTEGER NOT NULL DEFAULT 0`
  - `email_opens_7d INTEGER NOT NULL DEFAULT 0`
  - `email_clicks_30d INTEGER NOT NULL DEFAULT 0`
  - `email_clicks_7d INTEGER NOT NULL DEFAULT 0`
  - `last_email_click_at TIMESTAMPTZ` (latest `click` timestamp across all campaigns)
  - `last_clicked_campaign_name TEXT` (campaign name of latest `click`)
  - `recent_clicked_campaign_ids TEXT[] NOT NULL DEFAULT '{}'` (clicked in last 30d, most recent first)
  - `recent_clicked_campaign_names TEXT[] NOT NULL DEFAULT '{}'`
  - `last_email_engagement_at TIMESTAMPTZ` (latest `open` or `click`)
  - `is_callable BOOLEAN NOT NULL` (`NOT do_not_call AND phone_e164 IS NOT NULL`)
  - `is_email_outreach_eligible BOOLEAN NOT NULL` (`NOT email_unsubscribed AND NOT email_bounced`)
  - `is_whitespace_buyer BOOLEAN NOT NULL` (`in_ticketing AND NOT in_crm`)
- **Indexes:** `INDEX idx_f360_callable (is_callable) WHERE is_callable = TRUE`, `INDEX idx_f360_whitespace (is_whitespace_buyer) WHERE is_whitespace_buyer = TRUE`, `INDEX idx_f360_clicks30 (email_clicks_30d DESC)`.

#### `mart.game_pacing`
- **Grain:** 1 row per `game_id` (`G01`–`G41`).
- **Columns:**
  - `game_id TEXT PRIMARY KEY REFERENCES core.dim_game(game_id)`
  - `paid_seats_sold INTEGER NOT NULL` (`SUM(seats) FILTER (WHERE NOT is_comp)`)
  - `comp_seats_issued INTEGER NOT NULL` (`SUM(seats) FILTER (WHERE is_comp)`)
  - `total_net_seats INTEGER NOT NULL` (`paid_seats_sold + comp_seats_issued`)
  - `net_revenue_usd NUMERIC(12,2) NOT NULL`
  - `tickets_plan INTEGER NOT NULL`
  - `revenue_plan_usd NUMERIC(12,2) NOT NULL`
  - `tickets_gap INTEGER NOT NULL` (`tickets_plan - paid_seats_sold`)
  - `revenue_gap_usd NUMERIC(12,2) NOT NULL` (`revenue_plan_usd - net_revenue_usd`)
  - `tickets_attainment_pct NUMERIC(6,2) NOT NULL` (`ROUND(paid_seats_sold * 100.0 / NULLIF(tickets_plan, 0), 2)`)
  - `revenue_attainment_pct NUMERIC(6,2) NOT NULL` (`ROUND(net_revenue_usd * 100.0 / NULLIF(revenue_plan_usd, 0), 2)`)
  - `capacity_utilization_pct NUMERIC(6,2) NOT NULL` (`ROUND(total_net_seats * 100.0 / NULLIF(capacity, 0), 2)`)
  - `days_until_game INTEGER NOT NULL` (`game_date - AS_OF_DATE`)
  - `recent_7d_paid_seats INTEGER NOT NULL` (orders with `business_date_et` in `[AS_OF_DATE - 7d, AS_OF_DATE - 1d]`)
  - `recent_7d_revenue_usd NUMERIC(12,2) NOT NULL`

#### `mart.game_section_pacing`
- **Grain:** 1 row per `(game_id, section)`.
- **Columns:**
  - `game_id TEXT NOT NULL REFERENCES core.dim_game(game_id)`
  - `section TEXT NOT NULL CHECK (section IN ('Club', 'Lower Bowl', 'Upper Bowl'))`
  - `paid_seats_sold INTEGER NOT NULL`
  - `comp_seats_issued INTEGER NOT NULL`
  - `total_net_seats INTEGER NOT NULL`
  - `net_revenue_usd NUMERIC(12,2) NOT NULL`
  - `avg_paid_price_usd NUMERIC(10,2)` (`ROUND(net_revenue_usd / NULLIF(paid_seats_sold, 0), 2)`)
  - `PRIMARY KEY (game_id, section)`

#### `mart.data_freshness`
- **Grain:** Exactly 1 row (`id = 1`), overwritten inside the same atomic ETL transaction as `core` and `mart`.
- **Columns:**
  - `id SMALLINT PRIMARY KEY CHECK (id = 1)`
  - `last_run_id UUID NOT NULL REFERENCES raw.etl_runs(run_id)`
  - `last_success_at TIMESTAMPTZ NOT NULL` (wall-clock completion timestamp of the last successful load)
  - `as_of_date DATE NOT NULL` (effective reference date, e.g., `2027-01-12`)
  - `data_through_date DATE NOT NULL` (latest US Eastern business date in source exports, e.g., `2027-01-11`)
  - `corrections_applied INTEGER NOT NULL DEFAULT 0`
  - `corrections_summary TEXT` (concise label, e.g., `"2027-01-05 restatement (+$30,998.64)"`)

---

### 2.4 Reserved Application State Schema (`app`)

The `first-useful` release is strictly read-only. The `app` schema is created empty (or via post-`first-useful` migration) and **never truncated or modified by the nightly ETL**. Because `core.dim_fan.fan_id` is a deterministic UUIDv5 derived from `email_norm`, future rep interactions remain permanently linked across reloads:

- **Planned table (`app.call_outcomes`):** `(outcome_id UUID PK, fan_id UUID NOT NULL, game_id TEXT NOT NULL, rep_id TEXT NOT NULL, status TEXT, notes TEXT, snooze_until DATE, created_at TIMESTAMPTZ, updated_at TIMESTAMPTZ)`. (Uses logical references rather than cascading FKs to `core` so atomic reloads of `core` never block or cascade-delete app writes.)

---

## 3. Data Quality, Cleaning & Business Rules

1. **Sentinel Null Stripping:** Before parsing any text field, trim whitespace and map case-insensitive values in `{"", "null", "n/a", "-"}` to SQL `NULL`.
2. **Identity Resolution (`email_norm` & `fan_id`):**
   - Normalize every email with `trim(lower(email))`. Do **not** strip Gmail dots or plus-tags (preserves distinct accounts and avoids false collisions).
   - Compute `fan_id = uuid5(PLAYMAKER_FAN_NS, email_norm)` using a fixed project UUID namespace constant (`uuid.UUID("6ba7b810-9dad-11d1-80b4-00c04fd430c8")` or dedicated Playmaker namespace UUID pinned in ETL config).
   - Every unique `contact_id` (`crm`) and `ticketing_account_id` (`ticketing`) is recorded in `core.bridge_fan_identity`.
3. **Schedule & Postponed Game Handling (`G15`):**
   - Group `raw.games_src` by `game_id`. Select the active row where `status != 'postponed'` as the canonical `core.dim_game` record.
   - If a `postponed` row exists for the same `game_id`, set `was_rescheduled = TRUE` and `original_game_date = postponed.game_date`.
   - All ticketing orders referencing that `game_id` carry over intact to the rescheduled date.
4. **Ticketing Order Deduplication:**
   - Deduplicate `raw.ticketing_orders_src` by `order_line_id`.
   - Assert that duplicate `order_line_id` rows have identical normalized values across all business columns; fail the run loudly if conflicting duplicate rows appear.
   - Validate sign invariants: `sale` and `exchange_in` have `seats > 0`; `refund` and `exchange_out` have `seats < 0`; `comp` has `line_total_usd = 0.00`.
5. **Generalized Vendor Restatement Mechanism:**
   - Discover all files matching `DATA_DIR/corrections/ticketing_restatement_YYYY-MM-DD.csv`, sorted chronologically by date.
   - For each correction file:
     1. Parse `target_date` (`YYYY-MM-DD`) from the filename.
     2. Deduplicate rows in the correction file by `order_line_id`.
     3. Parse every `created_at` (UTC ISO-8601) and convert to `America/New_York` via IANA `ZoneInfo("America/New_York")` (automatically handles EST UTC-5 and EDT UTC-4). Assert that every row in the correction file falls on `target_date` in `America/New_York`.
     4. Remove all rows from the working order set where `business_date_et == target_date`, and insert the deduplicated correction rows.
     5. Log file hash, `rows_replaced`, `rows_inserted`, and exact revenue delta to `raw.applied_corrections`.
6. **CRM Deduplication, Survivorship & Compliance:**
   - Dirty boolean parser for `do_not_call`: `{"1", "yes", "y", "true"}` → `TRUE`; `{"0", "no", "n", "false"}` → `FALSE`; sentinel nulls → `NULL`.
   - **Conservative DNC Merge:** For each `email_norm`, `do_not_call = BOOL_OR(COALESCE(parsed_dnc, FALSE))`. If *any* CRM record flags `do_not_call = TRUE`, the merged fan is permanently blocked from call lists.
   - **Attribute Survivorship:** Sort CRM rows per `email_norm` by `last_activity_at DESC NULLS LAST, contact_id ASC`. For each nullable field (`assigned_rep_id`, `phone`, `company`, `crm_stage`, `first_name`, `last_name`), take the **first non-null value** in that order (prevents a newer row with `NULL` `assigned_rep_id` from wiping out an existing rep assignment).
   - **`last_crm_activity_at`:** Parse `YYYY-MM-DD HH:MM:SS` in `America/New_York` → UTC `TIMESTAMPTZ`, taking `MAX` per `email_norm`.
   - **Stage Normalization:** Canonical Title Case (`Season Ticket Holder`, `Partial Plan`, `Single Game Buyer`, `Group`, `Lapsed`, `Prospect`, `Lead`).
   - **Phone Normalization:** Strip non-digits; 10-digit US/Canada numbers get `+1` prefix; 11-digit numbers starting with `1` get `+` prefix → store `phone_e164` (`+1XXXXXXXXXX`) and `phone_display` (`(XXX) XXX-XXXX`).
   - **Cross-System Name Priority:** Prefer cleaned CRM `first_name`/`last_name`; fall back to Title-Cased Ticketing name (latest order) when not in CRM; `NULL` for email-only records.
7. **Email Events Timezone & Flags:**
   - Parse `MM/DD/YYYY HH:MM` using `ZoneInfo("America/New_York")` → UTC `TIMESTAMPTZ`.
   - Derive `email_unsubscribed = BOOL_OR(event_type = 'unsubscribe')` and `email_bounced = BOOL_OR(event_type = 'bounce')` on `core.dim_fan`.
   - Email unsubscribes do **not** flip `do_not_call`, but set `is_email_outreach_eligible = FALSE` so email outreach lists strictly exclude them while call lists surface a badge.
8. **Paid vs. Comp Pacing & `AS_OF_DATE`:**
   - `mart.game_pacing.tickets_attainment_pct` compares `paid_seats_sold` against `tickets_plan`; `comp_seats_issued` is tracked and displayed separately.
   - `days_until_game` and rolling 7d/30d windows are computed relative to `AS_OF_DATE` (configurable environment variable / CLI parameter, defaulting to `CURRENT_DATE` in live operation and set to `2027-01-12` for the current snapshot).

---

## 4. Idempotency & Atomic Transactional Reload Strategy

- Every pipeline execution is **100% deterministic and idempotent**: running the nightly loader once or multiple times against the same `DATA_DIR` produces byte-for-byte identical row counts, `fan_id`s, monetary totals, and mart metrics.
- **Single Atomic Transaction (Zero Partial-Load Visibility):**
  1. **Extract, Validate & Transform (in-memory Python):**
     Read CSVs, compute SHA-256 hashes, validate schemas, deduplicate, apply generalized Eastern restatements, resolve identities, and derive `data_through_date` before opening the database write transaction.
  2. **Atomic Database Reload (single transaction):**
     - `TRUNCATE` `raw.*_src`, `mart.*`, and `core.*` (`RESTART IDENTITY CASCADE`, never touching `raw.etl_runs`, `raw.applied_corrections`, or `app.*`).
     - Bulk-load `raw.*_src` → `core.dim_*` → `core.bridge_fan_identity` → `core.fact_*` via PostgreSQL `COPY`.
     - Populate `mart.*` tables via set-based SQL inside the same transaction.
     - Insert the run record into `raw.etl_runs`, restatement deltas into `raw.applied_corrections`, and upsert the single row in `mart.data_freshness`.
     - Run post-load SQL integrity assertions (FK checks, sign checks, zero negative net seats, DNC merge check).
     - `COMMIT`.
  3. **Failure Behavior:**
     If any step fails, the single transaction executes `ROLLBACK` and the pipeline exits with a non-zero exit code (triggering the scheduled job runner's failure alert). Both `core`/`mart` data and `mart.data_freshness.last_success_at` stay cleanly at the last known-good run.

---

## 5. Data Freshness UI & Health Monitoring Contract

### 5.1 UI Freshness Badge
Every page displays a compact **Freshness Badge** in the top header backed by `SELECT * FROM mart.data_freshness`:
- **Healthy:** `Data through Jan 11, 2027 · Updated Jan 12, 6:02 AM ET` (with tooltip/hover showing `corrections_summary`, e.g., `2027-01-05 restatement applied`).
- **Stale (live mode):** If `FRESHNESS_SLA_HOURS > 0` (default `26`) and `(NOW() - last_success_at) > FRESHNESS_SLA_HOURS`, the badge highlights in amber (`Stale · Last updated <last_success_at>`) so reps and managers immediately notice if a nightly run did not complete.

### 5.2 Health Endpoint (`GET /api/health`)
Lightweight operational check querying `mart.data_freshness`:
- **HTTP `200 OK` (`status: "ok"`):** DB reachable, `mart.data_freshness` exists, and within `FRESHNESS_SLA_HOURS` (set `FRESHNESS_SLA_HOURS=0` only when explicitly disabling wall-clock staleness checks on a static snapshot).
- **HTTP `503 Service Unavailable` (`status: "stale" | "unhealthy"`):** DB unreachable, no load recorded yet, or `last_success_at` is older than `FRESHNESS_SLA_HOURS`.
- **Payload:**
  ```json
  {
    "status": "ok",
    "last_success_at": "2027-01-12T11:02:14Z",
    "data_through_date": "2027-01-11",
    "as_of_date": "2027-01-12",
    "corrections_applied": 1,
    "corrections_summary": "2027-01-05 restatement (+$30,998.64)"
  }
  ```

---

## 6. Automated ETL Verification Invariants (Baseline Snapshot `AS_OF_DATE = 2027-01-12`)

Automated pipeline tests verify these exact invariants after every load (and verify identical state after two consecutive runs):

| Check | Expected Value |
|---|---|
| `core.dim_rep` row count | `20` (`Season & Premium`: 6, `Group Sales`: 4, `Inside Sales`: 10) |
| `core.dim_game` row count | `41` (`20` final, `21` scheduled; `G15` has `game_date = 2027-02-18`, `was_rescheduled = TRUE`, `original_game_date = 2026-12-03`) |
| `core.dim_campaign` row count | `11` (`CMP-2601`..`CMP-2611`) |
| `raw.applied_corrections` (`2027-01-05`) | `rows_replaced = 955` (`$138,727.05`), `rows_inserted = 860` (`$169,725.69`), `net_revenue_delta_usd = +$30,998.64` |
| `core.fact_order_line` row count | `67,497` (`net_seats = 176,813`, `paid_seats = 175,348`, `comp_seats = 1,465`, `net_revenue_usd = $16,881,831.42`) |
| `core.fact_email_event` row count | `91,069` |
| `core.dim_fan` row count | `20,347` (`in_crm = 9,089`, `in_ticketing = 11,822`, `in_email = 20,037`, `is_whitespace_buyer = 5,267`) |
| `core.bridge_fan_identity` row count | `21,434` (`9,355` CRM `contact_id`s + `12,079` ticketing `ticketing_account_id`s) |
| Compliance & contactability | `do_not_call = 454` (all 7 duplicate-email DNC conflicts resolved `TRUE`); `is_callable = 7,332` (`phone_e164 IS NOT NULL AND NOT do_not_call`) |
| `mart.fan_game_holdings` row count | `65,418` (`64,362` with `net_seats > 0`, `1,056` with `net_seats = 0`, **`0` with `net_seats < 0`**) |
| `mart.game_pacing` (`G15`) | `paid_seats_sold = 3,690`, `comp_seats_issued = 0`, `net_revenue_usd = $361,788.57`, `tickets_attainment_pct = 57.66%`, `revenue_attainment_pct = 55.86%` |
| `mart.game_section_pacing` row count | `123` (`41` games × `3` sections) |
| `mart.data_freshness` | Exactly `1` row (`data_through_date = 2027-01-11`, `as_of_date = 2027-01-12`, `corrections_applied = 1`) |
| Failure rollback check | A simulated mid-load error rolls back cleanly, leaving `core`, `mart`, and `mart.data_freshness.last_success_at` untouched at the previous good run |
| Idempotency check | Re-running the pipeline produces identical row counts and checksums across all `core` and `mart` tables |
