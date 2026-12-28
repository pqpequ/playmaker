-- Playmaker Milestone 2 Migration: Rep Call-Outcome Logging (app.call_outcomes)
-- Isolated in the `app` schema and never truncated by nightly ETL reloads.
-- Uses logical references (no FKs to core.*) so atomic core reloads never block
-- or cascade-delete rep workflow history.

CREATE SCHEMA IF NOT EXISTS app;

CREATE TABLE IF NOT EXISTS app.call_outcomes (
    outcome_id   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    fan_id       UUID NOT NULL,
    game_id      TEXT NOT NULL,
    rep_id       TEXT,
    status       TEXT NOT NULL CHECK (
        status IN ('called', 'voicemail', 'interested', 'booked', 'not_interested', 'snooze')
    ),
    notes        TEXT,
    snooze_until DATE,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_call_outcomes_fan_game_created
    ON app.call_outcomes (fan_id, game_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_call_outcomes_game_created
    ON app.call_outcomes (game_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_call_outcomes_fan_created
    ON app.call_outcomes (fan_id, created_at DESC);
