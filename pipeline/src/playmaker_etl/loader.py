"""Idempotent PostgreSQL migration runner and single-transaction atomic loader."""

from __future__ import annotations

import json
import uuid
from dataclasses import dataclass
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any

import psycopg

from playmaker_etl.copy_helpers import copy_core_tables, copy_raw_tables
from playmaker_etl.models import TransformedDataset
from playmaker_etl.orders import format_corrections_summary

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


def _query_row_counts(cur: psycopg.Cursor[Any]) -> dict[str, int]:
    counts: dict[str, int] = {}
    for table in COUNTED_TABLES:
        cur.execute(f"SELECT COUNT(*) FROM {table}")
        row = cur.fetchone()
        counts[table] = int(row[0]) if row is not None else 0
    return counts


def _record_audit_and_freshness(
    cur: psycopg.Cursor[Any],
    *,
    run_id: uuid.UUID,
    started_at: datetime,
    finished_at: datetime,
    as_of_date: date,
    data_source: str,
    dataset: TransformedDataset,
    corrections_summary: str | None,
    row_counts: dict[str, int],
) -> None:
    source_manifest_payload = [
        {
            "file": item.relative_path,
            "sha256": item.sha256,
            "raw_row_count": item.raw_row_count,
        }
        for item in dataset.source_manifest
    ]

    cur.execute(
        """
        INSERT INTO raw.etl_runs (
            run_id, started_at, finished_at, as_of_date, data_through_date,
            data_dir, source_manifest_json, row_counts_json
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
                run_id, correction_file, file_sha256, business_date_et,
                rows_replaced, rows_inserted, replaced_revenue_usd,
                inserted_revenue_usd, net_revenue_delta_usd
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
            id, last_run_id, last_success_at, as_of_date,
            data_through_date, corrections_applied, corrections_summary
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

    cur.execute("SELECT COUNT(*) FROM mart.data_freshness")
    fresh_row = cur.fetchone()
    if fresh_row is None or int(fresh_row[0]) != 1:
        raise RuntimeError(
            "Integrity assertion failed: mart.data_freshness must contain exactly 1 row"
        )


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

    with conn.transaction():
        with conn.cursor() as cur:
            cur.execute(TRUNCATE_SQL)
            copy_raw_tables(cur, dataset, loaded_at=started_at)
            copy_core_tables(cur, dataset)

            cur.execute(
                "SELECT set_config('playmaker.as_of_date', %s, true)",
                (as_of_date.isoformat(),),
            )
            cur.execute(build_marts_sql)

            finished_at = datetime.now(timezone.utc)
            row_counts = _query_row_counts(cur)
            row_counts["mart.data_freshness"] = 1

            _record_audit_and_freshness(
                cur,
                run_id=run_id,
                started_at=started_at,
                finished_at=finished_at,
                as_of_date=as_of_date,
                data_source=data_source,
                dataset=dataset,
                corrections_summary=corrections_summary,
                row_counts=row_counts,
            )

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
