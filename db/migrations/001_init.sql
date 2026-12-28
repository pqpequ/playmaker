-- Playmaker Initial Schema Migration (PostgreSQL 16+)
-- Idempotent DDL defining raw, core, mart, and reserved app schemas.

CREATE SCHEMA IF NOT EXISTS raw;
CREATE SCHEMA IF NOT EXISTS core;
CREATE SCHEMA IF NOT EXISTS mart;
CREATE SCHEMA IF NOT EXISTS app;

-- =============================================================================
-- Layer 1: Ingestion & Operational Audit (raw)
-- =============================================================================

CREATE TABLE IF NOT EXISTS raw.etl_runs (
    run_id               UUID PRIMARY KEY,
    started_at           TIMESTAMPTZ NOT NULL,
    finished_at          TIMESTAMPTZ NOT NULL,
    as_of_date           DATE NOT NULL,
    data_through_date    DATE NOT NULL,
    data_dir             TEXT NOT NULL,
    source_manifest_json JSONB NOT NULL,
    row_counts_json      JSONB NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_etl_runs_finished
    ON raw.etl_runs (finished_at DESC);

CREATE TABLE IF NOT EXISTS raw.applied_corrections (
    run_id                UUID NOT NULL REFERENCES raw.etl_runs(run_id),
    correction_file       TEXT NOT NULL,
    file_sha256           TEXT NOT NULL,
    business_date_et      DATE NOT NULL,
    rows_replaced         INTEGER NOT NULL,
    rows_inserted         INTEGER NOT NULL,
    replaced_revenue_usd  NUMERIC(12,2) NOT NULL,
    inserted_revenue_usd  NUMERIC(12,2) NOT NULL,
    net_revenue_delta_usd NUMERIC(12,2) NOT NULL,
    applied_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (run_id, correction_file)
);

CREATE TABLE IF NOT EXISTS raw.reps_src (
    rep_id       TEXT,
    name         TEXT,
    team         TEXT,
    _source_file TEXT NOT NULL,
    _loaded_at   TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS raw.games_src (
    game_id         TEXT,
    game_date       TEXT,
    puck_drop_local TEXT,
    opponent        TEXT,
    status          TEXT,
    capacity        TEXT,
    _source_file    TEXT NOT NULL,
    _loaded_at      TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS raw.plan_src (
    game_id          TEXT,
    tickets_plan     TEXT,
    revenue_plan_usd TEXT,
    _source_file     TEXT NOT NULL,
    _loaded_at       TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS raw.ticketing_orders_src (
    order_line_id        TEXT,
    order_id             TEXT,
    ticketing_account_id TEXT,
    email                TEXT,
    first_name           TEXT,
    last_name            TEXT,
    game_id              TEXT,
    section              TEXT,
    seats                TEXT,
    price_per_seat_usd   TEXT,
    line_total_usd       TEXT,
    line_type            TEXT,
    plan_type            TEXT,
    created_at           TEXT,
    _source_file         TEXT NOT NULL,
    _loaded_at           TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS raw.crm_contacts_src (
    contact_id       TEXT,
    email            TEXT,
    first_name       TEXT,
    last_name        TEXT,
    phone            TEXT,
    company          TEXT,
    assigned_rep_id  TEXT,
    stage            TEXT,
    last_activity_at TEXT,
    do_not_call      TEXT,
    _source_file     TEXT NOT NULL,
    _loaded_at       TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS raw.email_events_src (
    event_id      TEXT,
    email         TEXT,
    campaign_id   TEXT,
    campaign_name TEXT,
    event_type    TEXT,
    event_at      TEXT,
    _source_file  TEXT NOT NULL,
    _loaded_at    TIMESTAMPTZ NOT NULL
);

-- =============================================================================
-- Layer 2: Canonical Normalized Model (core)
-- =============================================================================

CREATE TABLE IF NOT EXISTS core.dim_rep (
    rep_id TEXT PRIMARY KEY,
    name   TEXT NOT NULL,
    team   TEXT NOT NULL CHECK (team IN ('Season & Premium', 'Group Sales', 'Inside Sales'))
);

CREATE TABLE IF NOT EXISTS core.dim_game (
    game_id            TEXT PRIMARY KEY,
    game_date          DATE NOT NULL,
    puck_drop_local    TIME NOT NULL,
    puck_drop_at       TIMESTAMPTZ NOT NULL,
    day_of_week        SMALLINT NOT NULL CHECK (day_of_week BETWEEN 1 AND 7),
    day_name           TEXT NOT NULL CHECK (day_name IN ('Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun')),
    is_weekend         BOOLEAN NOT NULL,
    opponent           TEXT NOT NULL,
    status             TEXT NOT NULL CHECK (status IN ('final', 'scheduled')),
    capacity           INTEGER NOT NULL CHECK (capacity > 0),
    tickets_plan       INTEGER NOT NULL CHECK (tickets_plan >= 0),
    revenue_plan_usd   NUMERIC(12,2) NOT NULL CHECK (revenue_plan_usd >= 0),
    was_rescheduled    BOOLEAN NOT NULL DEFAULT FALSE,
    original_game_date DATE
);

CREATE INDEX IF NOT EXISTS idx_dim_game_status_date
    ON core.dim_game (status, game_date);

CREATE TABLE IF NOT EXISTS core.dim_fan (
    fan_id                         UUID PRIMARY KEY,
    email_norm                     TEXT NOT NULL UNIQUE,
    first_name                     TEXT,
    last_name                      TEXT,
    full_name                      TEXT,
    phone_raw                      TEXT,
    phone_e164                     TEXT,
    phone_display                  TEXT,
    company                        TEXT,
    crm_stage                      TEXT CHECK (
        crm_stage IS NULL OR crm_stage IN (
            'Season Ticket Holder',
            'Partial Plan',
            'Single Game Buyer',
            'Group',
            'Lapsed',
            'Prospect',
            'Lead'
        )
    ),
    assigned_rep_id                TEXT REFERENCES core.dim_rep(rep_id),
    do_not_call                    BOOLEAN NOT NULL DEFAULT FALSE,
    email_unsubscribed             BOOLEAN NOT NULL DEFAULT FALSE,
    email_bounced                  BOOLEAN NOT NULL DEFAULT FALSE,
    last_crm_activity_at           TIMESTAMPTZ,
    in_crm                         BOOLEAN NOT NULL DEFAULT FALSE,
    in_ticketing                   BOOLEAN NOT NULL DEFAULT FALSE,
    in_email                       BOOLEAN NOT NULL DEFAULT FALSE,
    source_crm_count               INTEGER NOT NULL DEFAULT 0,
    source_ticketing_account_count INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_dim_fan_rep
    ON core.dim_fan (assigned_rep_id);

CREATE INDEX IF NOT EXISTS idx_dim_fan_callable
    ON core.dim_fan (do_not_call, phone_e164)
    WHERE do_not_call = FALSE AND phone_e164 IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_dim_fan_stage
    ON core.dim_fan (crm_stage);

CREATE TABLE IF NOT EXISTS core.bridge_fan_identity (
    source_system    TEXT NOT NULL CHECK (source_system IN ('crm', 'ticketing')),
    source_id        TEXT NOT NULL,
    fan_id           UUID NOT NULL REFERENCES core.dim_fan(fan_id),
    source_email_raw TEXT NOT NULL,
    is_primary       BOOLEAN NOT NULL DEFAULT FALSE,
    PRIMARY KEY (source_system, source_id)
);

CREATE INDEX IF NOT EXISTS idx_bridge_fan_id
    ON core.bridge_fan_identity (fan_id);

CREATE TABLE IF NOT EXISTS core.dim_campaign (
    campaign_id    TEXT PRIMARY KEY,
    campaign_name  TEXT NOT NULL,
    first_event_at TIMESTAMPTZ NOT NULL,
    last_event_at  TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS core.fact_order_line (
    order_line_id        TEXT PRIMARY KEY,
    order_id             TEXT NOT NULL,
    fan_id               UUID NOT NULL REFERENCES core.dim_fan(fan_id),
    ticketing_account_id TEXT NOT NULL,
    game_id              TEXT NOT NULL REFERENCES core.dim_game(game_id),
    section              TEXT NOT NULL CHECK (section IN ('Club', 'Lower Bowl', 'Upper Bowl')),
    seats                INTEGER NOT NULL,
    price_per_seat_usd   NUMERIC(10,2) NOT NULL,
    line_total_usd       NUMERIC(12,2) NOT NULL,
    line_type            TEXT NOT NULL CHECK (line_type IN ('sale', 'refund', 'exchange_out', 'exchange_in')),
    plan_type            TEXT NOT NULL CHECK (plan_type IN ('season', 'partial', 'single', 'group', 'comp')),
    is_comp              BOOLEAN NOT NULL,
    created_at           TIMESTAMPTZ NOT NULL,
    business_date_et     DATE NOT NULL,
    source_file          TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_fact_order_game
    ON core.fact_order_line (game_id);

CREATE INDEX IF NOT EXISTS idx_fact_order_fan_game
    ON core.fact_order_line (fan_id, game_id);

CREATE INDEX IF NOT EXISTS idx_fact_order_bdate
    ON core.fact_order_line (business_date_et);

CREATE INDEX IF NOT EXISTS idx_fact_order_created
    ON core.fact_order_line (created_at);

CREATE TABLE IF NOT EXISTS core.fact_email_event (
    event_id    TEXT PRIMARY KEY,
    fan_id      UUID NOT NULL REFERENCES core.dim_fan(fan_id),
    campaign_id TEXT NOT NULL REFERENCES core.dim_campaign(campaign_id),
    event_type  TEXT NOT NULL CHECK (event_type IN ('sent', 'open', 'click', 'bounce', 'unsubscribe')),
    event_at    TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_fact_email_fan_at
    ON core.fact_email_event (fan_id, event_at DESC);

CREATE INDEX IF NOT EXISTS idx_fact_email_campaign
    ON core.fact_email_event (campaign_id, event_type);

-- =============================================================================
-- Layer 3: Precomputed Serving / Analytics Mart (mart)
-- =============================================================================

CREATE TABLE IF NOT EXISTS mart.fan_game_holdings (
    fan_id            UUID NOT NULL REFERENCES core.dim_fan(fan_id),
    game_id           TEXT NOT NULL REFERENCES core.dim_game(game_id),
    net_seats         INTEGER NOT NULL,
    paid_seats        INTEGER NOT NULL,
    comp_seats        INTEGER NOT NULL,
    net_revenue_usd   NUMERIC(12,2) NOT NULL,
    has_active_seats  BOOLEAN NOT NULL,
    has_refunded      BOOLEAN NOT NULL,
    has_exchanged_out BOOLEAN NOT NULL,
    primary_plan_type TEXT,
    primary_section   TEXT,
    last_order_at     TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (fan_id, game_id)
);

CREATE INDEX IF NOT EXISTS idx_fgh_game_active
    ON mart.fan_game_holdings (game_id, has_active_seats);

CREATE INDEX IF NOT EXISTS idx_fgh_fan_active
    ON mart.fan_game_holdings (fan_id, has_active_seats);

CREATE TABLE IF NOT EXISTS mart.fan_360 (
    fan_id                        UUID PRIMARY KEY REFERENCES core.dim_fan(fan_id),
    lifetime_net_seats            INTEGER NOT NULL DEFAULT 0,
    lifetime_paid_seats           INTEGER NOT NULL DEFAULT 0,
    lifetime_comp_seats           INTEGER NOT NULL DEFAULT 0,
    lifetime_net_revenue_usd      NUMERIC(12,2) NOT NULL DEFAULT 0,
    games_purchased_count         INTEGER NOT NULL DEFAULT 0,
    group_games_count             INTEGER NOT NULL DEFAULT 0,
    past_games_held_count         INTEGER NOT NULL DEFAULT 0,
    upcoming_games_held_count     INTEGER NOT NULL DEFAULT 0,
    preferred_section             TEXT,
    preferred_plan_type           TEXT,
    weekend_share                 NUMERIC(4,3),
    opponents_purchased           TEXT[] NOT NULL DEFAULT '{}',
    has_refund_history            BOOLEAN NOT NULL DEFAULT FALSE,
    last_purchase_at              TIMESTAMPTZ,
    email_sends_30d               INTEGER NOT NULL DEFAULT 0,
    email_opens_30d               INTEGER NOT NULL DEFAULT 0,
    email_opens_7d                INTEGER NOT NULL DEFAULT 0,
    email_clicks_30d              INTEGER NOT NULL DEFAULT 0,
    email_clicks_7d               INTEGER NOT NULL DEFAULT 0,
    last_email_click_at           TIMESTAMPTZ,
    last_clicked_campaign_name    TEXT,
    recent_clicked_campaign_ids   TEXT[] NOT NULL DEFAULT '{}',
    recent_clicked_campaign_names TEXT[] NOT NULL DEFAULT '{}',
    last_email_engagement_at      TIMESTAMPTZ,
    is_callable                   BOOLEAN NOT NULL,
    is_email_outreach_eligible    BOOLEAN NOT NULL,
    is_whitespace_buyer           BOOLEAN NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_f360_callable
    ON mart.fan_360 (is_callable)
    WHERE is_callable = TRUE;

CREATE INDEX IF NOT EXISTS idx_f360_whitespace
    ON mart.fan_360 (is_whitespace_buyer)
    WHERE is_whitespace_buyer = TRUE;

CREATE INDEX IF NOT EXISTS idx_f360_clicks30
    ON mart.fan_360 (email_clicks_30d DESC);

CREATE TABLE IF NOT EXISTS mart.game_pacing (
    game_id                  TEXT PRIMARY KEY REFERENCES core.dim_game(game_id),
    paid_seats_sold          INTEGER NOT NULL,
    comp_seats_issued        INTEGER NOT NULL,
    total_net_seats          INTEGER NOT NULL,
    net_revenue_usd          NUMERIC(12,2) NOT NULL,
    tickets_plan             INTEGER NOT NULL,
    revenue_plan_usd         NUMERIC(12,2) NOT NULL,
    tickets_gap              INTEGER NOT NULL,
    revenue_gap_usd          NUMERIC(12,2) NOT NULL,
    tickets_attainment_pct   NUMERIC(6,2) NOT NULL,
    revenue_attainment_pct   NUMERIC(6,2) NOT NULL,
    capacity_utilization_pct NUMERIC(6,2) NOT NULL,
    days_until_game          INTEGER NOT NULL,
    recent_7d_paid_seats     INTEGER NOT NULL,
    recent_7d_revenue_usd    NUMERIC(12,2) NOT NULL
);

CREATE TABLE IF NOT EXISTS mart.game_section_pacing (
    game_id           TEXT NOT NULL REFERENCES core.dim_game(game_id),
    section           TEXT NOT NULL CHECK (section IN ('Club', 'Lower Bowl', 'Upper Bowl')),
    paid_seats_sold   INTEGER NOT NULL,
    comp_seats_issued INTEGER NOT NULL,
    total_net_seats   INTEGER NOT NULL,
    net_revenue_usd   NUMERIC(12,2) NOT NULL,
    avg_paid_price_usd NUMERIC(10,2),
    PRIMARY KEY (game_id, section)
);

CREATE TABLE IF NOT EXISTS mart.data_freshness (
    id                  SMALLINT PRIMARY KEY CHECK (id = 1),
    last_run_id         UUID NOT NULL REFERENCES raw.etl_runs(run_id),
    last_success_at     TIMESTAMPTZ NOT NULL,
    as_of_date          DATE NOT NULL,
    data_through_date   DATE NOT NULL,
    corrections_applied INTEGER NOT NULL DEFAULT 0,
    corrections_summary TEXT
);
