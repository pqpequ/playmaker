"""Top-level ETL transformation orchestrator and public symbol re-exports."""

from __future__ import annotations

from datetime import date

from playmaker_etl.cleaning import (
    CANONICAL_CRM_STAGES,
    DAY_NAMES,
    FALSE_VALUES,
    SENTINEL_NULLS,
    TRUE_VALUES,
    VALID_EMAIL_EVENT_TYPES,
    VALID_LINE_TYPES,
    VALID_PLAN_TYPES,
    VALID_SECTIONS,
    VALID_TEAMS,
    clean_text,
    compute_fan_id,
    normalize_crm_stage,
    normalize_email,
    normalize_phone,
    parse_csv_bytes,
    parse_decimal,
    parse_dirty_bool,
    parse_et_timestamp,
    parse_utc_timestamp,
    sha256_hex,
    title_case_name,
)
from playmaker_etl.config import ARENA_TZ
from playmaker_etl.identity import (
    build_fans_and_bridge,
    transform_crm,
    transform_email_events,
)
from playmaker_etl.models import (
    AppliedCorrectionRow,
    BridgeFanIdentityRow,
    DimCampaignRow,
    DimFanRow,
    DimGameRow,
    DimRepRow,
    FactEmailEventRow,
    MergedCrmFan,
    ParsedCrmRow,
    ParsedOrderLine,
    SourceFileManifest,
    TransformedDataset,
)
from playmaker_etl.orders import (
    apply_restatements,
    deduplicate_order_lines,
    format_corrections_summary,
    transform_games,
)
from playmaker_etl.sources import SourceReader, parse_correction_date

__all__ = [
    "AppliedCorrectionRow",
    "BridgeFanIdentityRow",
    "CANONICAL_CRM_STAGES",
    "DAY_NAMES",
    "DimCampaignRow",
    "DimFanRow",
    "DimGameRow",
    "DimRepRow",
    "FALSE_VALUES",
    "FactEmailEventRow",
    "MergedCrmFan",
    "ParsedCrmRow",
    "ParsedOrderLine",
    "SENTINEL_NULLS",
    "SourceFileManifest",
    "TRUE_VALUES",
    "TransformedDataset",
    "VALID_EMAIL_EVENT_TYPES",
    "VALID_LINE_TYPES",
    "VALID_PLAN_TYPES",
    "VALID_SECTIONS",
    "VALID_TEAMS",
    "apply_restatements",
    "build_fans_and_bridge",
    "clean_text",
    "compute_fan_id",
    "deduplicate_order_lines",
    "derive_data_through_date",
    "format_corrections_summary",
    "normalize_crm_stage",
    "normalize_email",
    "normalize_phone",
    "parse_csv_bytes",
    "parse_decimal",
    "parse_dirty_bool",
    "parse_et_timestamp",
    "parse_utc_timestamp",
    "sha256_hex",
    "title_case_name",
    "transform_all",
    "transform_crm",
    "transform_email_events",
    "transform_games",
    "transform_reps",
]


def transform_reps(rows: list[dict[str, str]]) -> list[DimRepRow]:
    """Validate and transform reps.csv rows into core.dim_rep records."""
    seen: set[str] = set()
    result: list[DimRepRow] = []
    for row in rows:
        rep_id = clean_text(row["rep_id"])
        name = clean_text(row["name"])
        team = clean_text(row["team"])
        if not rep_id or not name or not team:
            raise ValueError(f"Invalid rep row with missing fields: {row}")
        if team not in VALID_TEAMS:
            raise ValueError(f"Invalid team {team!r} for rep {rep_id}")
        if rep_id in seen:
            raise ValueError(f"Duplicate rep_id: {rep_id}")
        seen.add(rep_id)
        result.append(DimRepRow(rep_id=rep_id, name=name, team=team))
    result.sort(key=lambda r: r.rep_id)
    return result


def derive_data_through_date(
    orders: list[ParsedOrderLine],
    email_events: list[FactEmailEventRow],
    crm_by_email: dict[str, MergedCrmFan],
) -> date:
    """Derive latest US Eastern business date observed across activity sources."""
    dates: list[date] = []
    if orders:
        dates.append(max(o.business_date_et for o in orders))
    if email_events:
        dates.append(max(e.event_at.astimezone(ARENA_TZ).date() for e in email_events))
    crm_dates = [
        fan.last_crm_activity_at.astimezone(ARENA_TZ).date()
        for fan in crm_by_email.values()
        if fan.last_crm_activity_at is not None
    ]
    if crm_dates:
        dates.append(max(crm_dates))
    if not dates:
        raise ValueError("Cannot derive data_through_date: no activity rows present.")
    return max(dates)


def transform_all(source: SourceReader) -> TransformedDataset:
    """Read all required CSVs and restatements from `source` and build the canonical dataset."""
    manifest: list[SourceFileManifest] = []

    def load_csv(relative_path: str) -> tuple[list[dict[str, str]], str]:
        raw_bytes = source.read_bytes(relative_path)
        digest = sha256_hex(raw_bytes)
        parsed_rows = parse_csv_bytes(raw_bytes)
        manifest.append(
            SourceFileManifest(
                relative_path=relative_path,
                sha256=digest,
                raw_row_count=len(parsed_rows),
            )
        )
        return parsed_rows, digest

    reps_rows, _ = load_csv("reps.csv")
    games_rows, _ = load_csv("games.csv")
    plan_rows, _ = load_csv("plan.csv")
    orders_rows, _ = load_csv("ticketing_orders.csv")
    crm_rows, _ = load_csv("crm_contacts.csv")
    email_rows, _ = load_csv("email_events.csv")

    dim_reps = transform_reps(reps_rows)
    valid_rep_ids = {r.rep_id for r in dim_reps}

    dim_games = transform_games(games_rows, plan_rows)
    valid_game_ids = {g.game_id for g in dim_games}

    base_orders = deduplicate_order_lines(
        orders_rows,
        source_file="ticketing_orders.csv",
        valid_game_ids=valid_game_ids,
    )

    raw_orders: list[tuple[dict[str, str], str]] = [
        (r, "ticketing_orders.csv") for r in orders_rows
    ]
    correction_inputs: list[tuple[str, str, date, list[ParsedOrderLine]]] = []
    for rel_path in source.list_corrections():
        corr_rows, corr_sha = load_csv(rel_path)
        target_date = parse_correction_date(rel_path)
        deduped_corr = deduplicate_order_lines(
            corr_rows,
            source_file=rel_path,
            valid_game_ids=valid_game_ids,
        )
        correction_inputs.append((rel_path, corr_sha, target_date, deduped_corr))
        raw_orders.extend((r, rel_path) for r in corr_rows)

    final_orders, applied_corrections = apply_restatements(base_orders, correction_inputs)

    crm_by_email, crm_bridge = transform_crm(crm_rows, valid_rep_ids=valid_rep_ids)
    dim_campaigns, fact_email_events, email_flags = transform_email_events(email_rows)
    dim_fans, bridge_identities = build_fans_and_bridge(
        crm_by_email=crm_by_email,
        crm_bridge_rows=crm_bridge,
        orders=final_orders,
        email_flags_by_email=email_flags,
    )

    data_through_date = derive_data_through_date(final_orders, fact_email_events, crm_by_email)

    return TransformedDataset(
        raw_reps=[(r, "reps.csv") for r in reps_rows],
        raw_games=[(r, "games.csv") for r in games_rows],
        raw_plan=[(r, "plan.csv") for r in plan_rows],
        raw_orders=raw_orders,
        raw_crm=[(r, "crm_contacts.csv") for r in crm_rows],
        raw_email_events=[(r, "email_events.csv") for r in email_rows],
        dim_reps=dim_reps,
        dim_games=dim_games,
        dim_fans=dim_fans,
        bridge_identities=bridge_identities,
        dim_campaigns=dim_campaigns,
        fact_order_lines=final_orders,
        fact_email_events=fact_email_events,
        applied_corrections=applied_corrections,
        source_manifest=manifest,
        data_through_date=data_through_date,
    )
