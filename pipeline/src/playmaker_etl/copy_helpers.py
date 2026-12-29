"""PostgreSQL COPY bulk-load helpers for raw staging and core tables."""

from __future__ import annotations

from collections.abc import Iterable
from datetime import datetime
from typing import Any

import psycopg

from playmaker_etl.models import TransformedDataset

RAW_STAGING_SPECS: tuple[tuple[str, str, tuple[str, ...]], ...] = (
    ("raw.reps_src", "raw_reps", ("rep_id", "name", "team")),
    (
        "raw.games_src",
        "raw_games",
        ("game_id", "game_date", "puck_drop_local", "opponent", "status", "capacity"),
    ),
    ("raw.plan_src", "raw_plan", ("game_id", "tickets_plan", "revenue_plan_usd")),
    (
        "raw.ticketing_orders_src",
        "raw_orders",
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
        ),
    ),
    (
        "raw.crm_contacts_src",
        "raw_crm",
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
        ),
    ),
    (
        "raw.email_events_src",
        "raw_email_events",
        ("event_id", "email", "campaign_id", "campaign_name", "event_type", "event_at"),
    ),
)

CORE_TABLE_SPECS: tuple[tuple[str, str, tuple[str, ...]], ...] = (
    ("core.dim_rep", "dim_reps", ("rep_id", "name", "team")),
    (
        "core.dim_game",
        "dim_games",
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
    ),
    (
        "core.dim_fan",
        "dim_fans",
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
    ),
    (
        "core.bridge_fan_identity",
        "bridge_identities",
        ("source_system", "source_id", "fan_id", "source_email_raw", "is_primary"),
    ),
    (
        "core.dim_campaign",
        "dim_campaigns",
        ("campaign_id", "campaign_name", "first_event_at", "last_event_at"),
    ),
    (
        "core.fact_order_line",
        "fact_order_lines",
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
    ),
    (
        "core.fact_email_event",
        "fact_email_events",
        ("event_id", "fan_id", "campaign_id", "event_type", "event_at"),
    ),
)


def copy_rows(
    cur: psycopg.Cursor[Any],
    table: str,
    columns: tuple[str, ...],
    rows: Iterable[tuple[Any, ...]],
) -> None:
    """Bulk-load rows into `table` using PostgreSQL COPY FROM STDIN."""
    col_list = ", ".join(columns)
    with cur.copy(f"COPY {table} ({col_list}) FROM STDIN") as copy:
        for row in rows:
            copy.write_row(row)


def copy_raw_tables(
    cur: psycopg.Cursor[Any],
    dataset: TransformedDataset,
    *,
    loaded_at: datetime,
) -> None:
    """Bulk-load all raw.*_src staging tables."""
    for table, attr_name, data_cols in RAW_STAGING_SPECS:
        tagged_rows: list[tuple[dict[str, str], str]] = getattr(dataset, attr_name)
        columns = (*data_cols, "_source_file", "_loaded_at")
        copy_rows(
            cur,
            table,
            columns,
            (
                (*(row.get(col) for col in data_cols), src_file, loaded_at)
                for row, src_file in tagged_rows
            ),
        )


def copy_core_tables(cur: psycopg.Cursor[Any], dataset: TransformedDataset) -> None:
    """Bulk-load core dimensions, identity bridge, and fact tables in FK order."""
    for table, attr_name, columns in CORE_TABLE_SPECS:
        records = getattr(dataset, attr_name)
        copy_rows(
            cur,
            table,
            columns,
            (tuple(getattr(rec, col) for col in columns) for rec in records),
        )
