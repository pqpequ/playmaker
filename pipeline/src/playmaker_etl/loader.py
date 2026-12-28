"""Idempotent PostgreSQL migration runner and single-transaction atomic loader."""

from __future__ import annotations

import json
import uuid
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any

import psycopg

from playmaker_etl.transform import TransformedDataset, format_corrections_summary

BUILD_MARTS_SQL_PATH = Path(__file__).resolve().parent / "sql" / "build_marts.sql"

COUNTED_TABLES = (
    "core.dim_rep",
    "core.dim_game",
    "core.dim_fan",
    "core.bridge_fan_identity",
    "core.dim_campaign",
    "core.fact_order_line",
    "core.fact_email_event",
    "mart.fan_game_holdings",
    "mart.fan_360",
    "mart.game_pacing",
    "mart.game_section_pacing",
    "mart.data_freshness",
)

TRUNCATE_SQL = """
TRUNCATE TABLE
    raw.reps_src,
    raw.games_src,
    raw.plan_src,
    raw.ticketing_orders_src,
    raw.crm_contacts_src,
    raw.email_events_src,
    mart.fan_game_holdings,
    mart.fan_360,
    mart.game_pacing,
    mart.game_section_pacing,
    mart.data_freshness,
    core.fact_email_event,
    core.fact_order_line,
    core.bridge_fan_identity,
    core.dim_campaign,
    core.dim_fan,
    core.dim_game,
    core.dim_rep
RESTART IDENTITY CASCADE;
"""


@dataclass(frozen=True, slots=True)
class LoadSummary:
    run_id: uuid.UUID
    started_at: datetime
    finished_at: datetime
    as_of_date: date
    data_through_date: date
    data_source: str
    corrections_applied: int
    corrections_summary: str | None
    row_counts: dict[str, int]


def apply_migrations(conn: psycopg.Connection[Any], migrations_dir: Path) -> list[str]:
    """Execute all *.sql migrations in sorted order idempotently."""
    if not migrations_dir.is_dir():
        raise FileNotFoundError(f"Migrations directory not found: {migrations_dir}")

    sql_files = sorted(p for p in migrations_dir.iterdir() if p.is_file() and p.suffix == ".sql")
    applied: list[str] = []
    with conn.transaction():
        with conn.cursor() as cur:
            for sql_file in sql_files:
                cur.execute(sql_file.read_text(encoding="utf-8"))
                applied.append(sql_file.name)
    return applied


def _copy_rows(
    cur: psycopg.Cursor[Any],
    table: str,
    columns: tuple[str, ...],
    rows: Iterable[tuple[Any, ...]],
) -> None:
    col_list = ", ".join(columns)
    with cur.copy(f"COPY {table} ({col_list}) FROM STDIN") as copy:
        for row in rows:
            copy.write_row(row)


def _query_row_counts(cur: psycopg.Cursor[Any]) -> dict[str, int]:
    counts: dict[str, int] = {}
    for table in COUNTED_TABLES:
        cur.execute(f"SELECT COUNT(*) FROM {table}")
        row = cur.fetchone()
        counts[table] = int(row[0]) if row is not None else 0
    return counts


def load_dataset(
    conn: psycopg.Connection[Any],
    dataset: TransformedDataset,
    *,
    as_of_date: date,
    data_source: str,
) -> LoadSummary:
    """Atomically reload raw staging, core, and mart tables in a single DB transaction.

    Never truncates raw.etl_runs, raw.applied_corrections, or app.*.
    Rolls back completely on any SQL, COPY, or post-load assertion error.
    """
    run_id = uuid.uuid4()
    started_at = datetime.now(timezone.utc)
    build_marts_sql = BUILD_MARTS_SQL_PATH.read_text(encoding="utf-8")
    corrections_summary = format_corrections_summary(dataset.applied_corrections)

    source_manifest_payload = [
        {
            "file": item.relative_path,
            "sha256": item.sha256,
            "raw_row_count": item.raw_row_count,
        }
        for item in dataset.source_manifest
    ]

    with conn.transaction():
        with conn.cursor() as cur:
            # 1. Truncate staging, mart, and core (leaving raw.etl_runs, raw.applied_corrections, app.* intact)
            cur.execute(TRUNCATE_SQL)

            # 2. Bulk-load raw.*_src staging tables
            loaded_at = started_at
            _copy_rows(
                cur,
                "raw.reps_src",
                ("rep_id", "name", "team", "_source_file", "_loaded_at"),
                (
                    (r.get("rep_id"), r.get("name"), r.get("team"), src, loaded_at)
                    for r, src in dataset.raw_reps
                ),
            )
            _copy_rows(
                cur,
                "raw.games_src",
                (
                    "game_id",
                    "game_date",
                    "puck_drop_local",
                    "opponent",
                    "status",
                    "capacity",
                    "_source_file",
                    "_loaded_at",
                ),
                (
                    (
                        r.get("game_id"),
                        r.get("game_date"),
                        r.get("puck_drop_local"),
                        r.get("opponent"),
                        r.get("status"),
                        r.get("capacity"),
                        src,
                        loaded_at,
                    )
                    for r, src in dataset.raw_games
                ),
            )
            _copy_rows(
                cur,
                "raw.plan_src",
                ("game_id", "tickets_plan", "revenue_plan_usd", "_source_file", "_loaded_at"),
                (
                    (
                        r.get("game_id"),
                        r.get("tickets_plan"),
                        r.get("revenue_plan_usd"),
                        src,
                        loaded_at,
                    )
                    for r, src in dataset.raw_plan
                ),
            )
            _copy_rows(
                cur,
                "raw.ticketing_orders_src",
                (
                    "order_line_id",
                    "order_id",
                    "ticketing_account_id",
                    "email",
                    "first_name",
                    "last_name",
                    "game_id",
                    "section",
                    "seats",
                    "price_per_seat_usd",
                    "line_total_usd",
                    "line_type",
                    "plan_type",
                    "created_at",
                    "_source_file",
                    "_loaded_at",
                ),
                (
                    (
                        r.get("order_line_id"),
                        r.get("order_id"),
                        r.get("ticketing_account_id"),
                        r.get("email"),
                        r.get("first_name"),
                        r.get("last_name"),
                        r.get("game_id"),
                        r.get("section"),
                        r.get("seats"),
                        r.get("price_per_seat_usd"),
                        r.get("line_total_usd"),
                        r.get("line_type"),
                        r.get("plan_type"),
                        r.get("created_at"),
                        src,
                        loaded_at,
                    )
                    for r, src in dataset.raw_orders
                ),
            )
            _copy_rows(
                cur,
                "raw.crm_contacts_src",
                (
                    "contact_id",
                    "email",
                    "first_name",
                    "last_name",
                    "phone",
                    "company",
                    "assigned_rep_id",
                    "stage",
                    "last_activity_at",
                    "do_not_call",
                    "_source_file",
                    "_loaded_at",
                ),
                (
                    (
                        r.get("contact_id"),
                        r.get("email"),
                        r.get("first_name"),
                        r.get("last_name"),
                        r.get("phone"),
                        r.get("company"),
                        r.get("assigned_rep_id"),
                        r.get("stage"),
                        r.get("last_activity_at"),
                        r.get("do_not_call"),
                        src,
                        loaded_at,
                    )
                    for r, src in dataset.raw_crm
                ),
            )
            _copy_rows(
                cur,
                "raw.email_events_src",
                (
                    "event_id",
                    "email",
                    "campaign_id",
                    "campaign_name",
                    "event_type",
                    "event_at",
                    "_source_file",
                    "_loaded_at",
                ),
                (
                    (
                        r.get("event_id"),
                        r.get("email"),
                        r.get("campaign_id"),
                        r.get("campaign_name"),
                        r.get("event_type"),
                        r.get("event_at"),
                        src,
                        loaded_at,
                    )
                    for r, src in dataset.raw_email_events
                ),
            )

            # 3. Bulk-load core dimensions, bridge, and facts in FK order
            _copy_rows(
                cur,
                "core.dim_rep",
                ("rep_id", "name", "team"),
                ((r.rep_id, r.name, r.team) for r in dataset.dim_reps),
            )
            _copy_rows(
                cur,
                "core.dim_game",
                (
                    "game_id",
                    "game_date",
                    "puck_drop_local",
                    "puck_drop_at",
                    "day_of_week",
                    "day_name",
                    "is_weekend",
                    "opponent",
                    "status",
                    "capacity",
                    "tickets_plan",
                    "revenue_plan_usd",
                    "was_rescheduled",
                    "original_game_date",
                ),
                (
                    (
                        g.game_id,
                        g.game_date,
                        g.puck_drop_local,
                        g.puck_drop_at,
                        g.day_of_week,
                        g.day_name,
                        g.is_weekend,
                        g.opponent,
                        g.status,
                        g.capacity,
                        g.tickets_plan,
                        g.revenue_plan_usd,
                        g.was_rescheduled,
                        g.original_game_date,
                    )
                    for g in dataset.dim_games
                ),
            )
            _copy_rows(
                cur,
                "core.dim_fan",
                (
                    "fan_id",
                    "email_norm",
                    "first_name",
                    "last_name",
                    "full_name",
                    "phone_raw",
                    "phone_e164",
                    "phone_display",
                    "company",
                    "crm_stage",
                    "assigned_rep_id",
                    "do_not_call",
                    "email_unsubscribed",
                    "email_bounced",
                    "last_crm_activity_at",
                    "in_crm",
                    "in_ticketing",
                    "in_email",
                    "source_crm_count",
                    "source_ticketing_account_count",
                ),
                (
                    (
                        f.fan_id,
                        f.email_norm,
                        f.first_name,
                        f.last_name,
                        f.full_name,
                        f.phone_raw,
                        f.phone_e164,
                        f.phone_display,
                        f.company,
                        f.crm_stage,
                        f.assigned_rep_id,
                        f.do_not_call,
                        f.email_unsubscribed,
                        f.email_bounced,
                        f.last_crm_activity_at,
                        f.in_crm,
                        f.in_ticketing,
                        f.in_email,
                        f.source_crm_count,
                        f.source_ticketing_account_count,
                    )
                    for f in dataset.dim_fans
                ),
            )
            _copy_rows(
                cur,
                "core.bridge_fan_identity",
                ("source_system", "source_id", "fan_id", "source_email_raw", "is_primary"),
                (
                    (
                        b.source_system,
                        b.source_id,
                        b.fan_id,
                        b.source_email_raw,
                        b.is_primary,
                    )
                    for b in dataset.bridge_identities
                ),
            )
            _copy_rows(
                cur,
                "core.dim_campaign",
                ("campaign_id", "campaign_name", "first_event_at", "last_event_at"),
                (
                    (c.campaign_id, c.campaign_name, c.first_event_at, c.last_event_at)
                    for c in dataset.dim_campaigns
                ),
            )
            _copy_rows(
                cur,
                "core.fact_order_line",
                (
                    "order_line_id",
                    "order_id",
                    "fan_id",
                    "ticketing_account_id",
                    "game_id",
                    "section",
                    "seats",
                    "price_per_seat_usd",
                    "line_total_usd",
                    "line_type",
                    "plan_type",
                    "is_comp",
                    "created_at",
                    "business_date_et",
                    "source_file",
                ),
                (
                    (
                        o.order_line_id,
                        o.order_id,
                        o.fan_id,
                        o.ticketing_account_id,
                        o.game_id,
                        o.section,
                        o.seats,
                        o.price_per_seat_usd,
                        o.line_total_usd,
                        o.line_type,
                        o.plan_type,
                        o.is_comp,
                        o.created_at,
                        o.business_date_et,
                        o.source_file,
                    )
                    for o in dataset.fact_order_lines
                ),
            )
            _copy_rows(
                cur,
                "core.fact_email_event",
                ("event_id", "fan_id", "campaign_id", "event_type", "event_at"),
                (
                    (e.event_id, e.fan_id, e.campaign_id, e.event_type, e.event_at)
                    for e in dataset.fact_email_events
                ),
            )

            # 4. Populate mart tables and run post-load integrity assertions
            cur.execute(
                "SELECT set_config('playmaker.as_of_date', %s, true)",
                (as_of_date.isoformat(),),
            )
            cur.execute(build_marts_sql)

            # 5. Record operational audit rows and upsert single freshness row
            finished_at = datetime.now(timezone.utc)
            row_counts = _query_row_counts(cur)
            row_counts["mart.data_freshness"] = 1

            cur.execute(
                """
                INSERT INTO raw.etl_runs (
                    run_id,
                    started_at,
                    finished_at,
                    as_of_date,
                    data_through_date,
                    data_dir,
                    source_manifest_json,
                    row_counts_json
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s::jsonb, %s::jsonb)
                """,
                (
                    run_id,
                    started_at,
                    finished_at,
                    as_of_date,
                    dataset.data_through_date,
                    data_source,
                    json.dumps(source_manifest_payload),
                    json.dumps(row_counts),
                ),
            )

            for corr in dataset.applied_corrections:
                cur.execute(
                    """
                    INSERT INTO raw.applied_corrections (
                        run_id,
                        correction_file,
                        file_sha256,
                        business_date_et,
                        rows_replaced,
                        rows_inserted,
                        replaced_revenue_usd,
                        inserted_revenue_usd,
                        net_revenue_delta_usd
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                    """,
                    (
                        run_id,
                        corr.correction_file,
                        corr.file_sha256,
                        corr.business_date_et,
                        corr.rows_replaced,
                        corr.rows_inserted,
                        corr.replaced_revenue_usd,
                        corr.inserted_revenue_usd,
                        corr.net_revenue_delta_usd,
                    ),
                )

            cur.execute(
                """
                INSERT INTO mart.data_freshness (
                    id,
                    last_run_id,
                    last_success_at,
                    as_of_date,
                    data_through_date,
                    corrections_applied,
                    corrections_summary
                )
                VALUES (1, %s, %s, %s, %s, %s, %s)
                ON CONFLICT (id) DO UPDATE SET
                    last_run_id = EXCLUDED.last_run_id,
                    last_success_at = EXCLUDED.last_success_at,
                    as_of_date = EXCLUDED.as_of_date,
                    data_through_date = EXCLUDED.data_through_date,
                    corrections_applied = EXCLUDED.corrections_applied,
                    corrections_summary = EXCLUDED.corrections_summary
                """,
                (
                    run_id,
                    finished_at,
                    as_of_date,
                    dataset.data_through_date,
                    len(dataset.applied_corrections),
                    corrections_summary,
                ),
            )

            # Final freshness row count assertion before commit
            cur.execute("SELECT COUNT(*) FROM mart.data_freshness")
            fresh_row = cur.fetchone()
            if fresh_row is None or int(fresh_row[0]) != 1:
                raise RuntimeError("Integrity assertion failed: mart.data_freshness must contain exactly 1 row")

    return LoadSummary(
        run_id=run_id,
        started_at=started_at,
        finished_at=finished_at,
        as_of_date=as_of_date,
        data_through_date=dataset.data_through_date,
        data_source=data_source,
        corrections_applied=len(dataset.applied_corrections),
        corrections_summary=corrections_summary,
        row_counts=row_counts,
    )
