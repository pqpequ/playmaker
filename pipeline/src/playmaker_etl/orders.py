"""Schedule merging, ticketing order deduplication, and Eastern restatement logic."""

from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, time, timezone
from decimal import Decimal

from playmaker_etl.cleaning import (
    DAY_NAMES,
    VALID_LINE_TYPES,
    VALID_PLAN_TYPES,
    VALID_SECTIONS,
    clean_text,
    compute_fan_id,
    normalize_email,
    parse_decimal,
    parse_utc_timestamp,
    title_case_name,
)
from playmaker_etl.config import ARENA_TZ
from playmaker_etl.models import AppliedCorrectionRow, DimGameRow, ParsedOrderLine


def transform_games(
    games_rows: list[dict[str, str]],
    plan_rows: list[dict[str, str]],
) -> list[DimGameRow]:
    """Merge games.csv and plan.csv, resolving postponed/rescheduled rows (e.g., G15)."""
    plans_by_game: dict[str, tuple[int, Decimal]] = {}
    for row in plan_rows:
        game_id = clean_text(row["game_id"])
        if not game_id:
            raise ValueError(f"Missing game_id in plan row: {row}")
        if game_id in plans_by_game:
            raise ValueError(f"Duplicate game_id in plan.csv: {game_id}")
        tickets_plan = int(row["tickets_plan"].strip())
        revenue_plan_usd = parse_decimal(row["revenue_plan_usd"], field_name="revenue_plan_usd")
        if tickets_plan < 0 or revenue_plan_usd < Decimal("0.00"):
            raise ValueError(f"Negative plan value for game {game_id}")
        plans_by_game[game_id] = (tickets_plan, revenue_plan_usd)

    grouped: dict[str, list[dict[str, str]]] = defaultdict(list)
    for row in games_rows:
        game_id = clean_text(row["game_id"])
        if not game_id:
            raise ValueError(f"Missing game_id in games row: {row}")
        grouped[game_id].append(row)

    result: list[DimGameRow] = []
    for game_id in sorted(grouped):
        entries = grouped[game_id]
        active = [r for r in entries if r["status"].strip().lower() != "postponed"]
        postponed = [r for r in entries if r["status"].strip().lower() == "postponed"]

        if len(active) != 1:
            raise ValueError(
                f"Expected exactly 1 non-postponed row for game {game_id}, found {len(active)}"
            )
        if game_id not in plans_by_game:
            raise ValueError(f"Game {game_id} missing from plan.csv")

        row = active[0]
        status = row["status"].strip().lower()
        if status not in {"final", "scheduled"}:
            raise ValueError(f"Invalid game status {status!r} for game {game_id}")

        game_date = date.fromisoformat(row["game_date"].strip())
        puck_drop_local = time.fromisoformat(row["puck_drop_local"].strip())
        puck_drop_at = datetime.combine(game_date, puck_drop_local, tzinfo=ARENA_TZ).astimezone(
            timezone.utc
        )
        day_of_week = game_date.isoweekday()
        day_name = DAY_NAMES[day_of_week - 1]
        is_weekend = day_of_week in (5, 6, 7)

        opponent = clean_text(row["opponent"])
        if not opponent:
            raise ValueError(f"Missing opponent for game {game_id}")

        capacity = int(row["capacity"].strip())
        if capacity <= 0:
            raise ValueError(f"Capacity must be > 0 for game {game_id}")

        was_rescheduled = len(postponed) > 0
        original_game_date = (
            min(date.fromisoformat(r["game_date"].strip()) for r in postponed)
            if was_rescheduled
            else None
        )

        tickets_plan, revenue_plan_usd = plans_by_game[game_id]
        result.append(
            DimGameRow(
                game_id=game_id,
                game_date=game_date,
                puck_drop_local=puck_drop_local,
                puck_drop_at=puck_drop_at,
                day_of_week=day_of_week,
                day_name=day_name,
                is_weekend=is_weekend,
                opponent=opponent,
                status=status,
                capacity=capacity,
                tickets_plan=tickets_plan,
                revenue_plan_usd=revenue_plan_usd,
                was_rescheduled=was_rescheduled,
                original_game_date=original_game_date,
            )
        )

    extra_plans = set(plans_by_game) - set(grouped)
    if extra_plans:
        raise ValueError(f"plan.csv contains unknown game_ids: {sorted(extra_plans)}")

    return result


def deduplicate_order_lines(
    rows: list[dict[str, str]],
    *,
    source_file: str,
    valid_game_ids: set[str] | None = None,
) -> list[ParsedOrderLine]:
    """Parse, validate invariants, and deduplicate order lines by order_line_id."""
    seen: dict[str, ParsedOrderLine] = {}
    ordered_result: list[ParsedOrderLine] = []

    for row in rows:
        order_line_id = clean_text(row["order_line_id"])
        order_id = clean_text(row["order_id"])
        ticketing_account_id = clean_text(row["ticketing_account_id"])
        game_id = clean_text(row["game_id"])
        section = clean_text(row["section"])
        line_type = clean_text(row["line_type"])
        plan_type = clean_text(row["plan_type"])

        if (
            not order_line_id
            or not order_id
            or not ticketing_account_id
            or not game_id
            or not section
            or not line_type
            or not plan_type
        ):
            raise ValueError(f"Order line missing required field in {source_file}: {row}")

        if valid_game_ids is not None and game_id not in valid_game_ids:
            raise ValueError(f"Order line {order_line_id} references unknown game_id {game_id!r}")

        if section not in VALID_SECTIONS:
            raise ValueError(f"Invalid section {section!r} on {order_line_id}")
        if line_type not in VALID_LINE_TYPES:
            raise ValueError(f"Invalid line_type {line_type!r} on {order_line_id}")
        if plan_type not in VALID_PLAN_TYPES:
            raise ValueError(f"Invalid plan_type {plan_type!r} on {order_line_id}")

        email_raw = row["email"]
        email_norm = normalize_email(email_raw)
        fan_id = compute_fan_id(email_norm)

        seats = int(row["seats"].strip())
        price_per_seat_usd = parse_decimal(row["price_per_seat_usd"], field_name="price_per_seat_usd")
        line_total_usd = parse_decimal(row["line_total_usd"], field_name="line_total_usd")
        is_comp = plan_type == "comp"

        if line_type in {"sale", "exchange_in"} and seats <= 0:
            raise ValueError(f"Expected seats > 0 for {line_type} on {order_line_id}, got {seats}")
        if line_type in {"refund", "exchange_out"} and seats >= 0:
            raise ValueError(f"Expected seats < 0 for {line_type} on {order_line_id}, got {seats}")
        if (Decimal(seats) * price_per_seat_usd).quantize(Decimal("0.01")) != line_total_usd:
            raise ValueError(
                f"Arithmetic mismatch on {order_line_id}: "
                f"{seats} * {price_per_seat_usd} != {line_total_usd}"
            )
        if is_comp and line_total_usd != Decimal("0.00"):
            raise ValueError(
                f"Expected $0.00 line_total_usd for comp line {order_line_id}, got {line_total_usd}"
            )

        created_at = parse_utc_timestamp(row["created_at"])
        business_date_et = created_at.astimezone(ARENA_TZ).date()

        parsed = ParsedOrderLine(
            order_line_id=order_line_id,
            order_id=order_id,
            ticketing_account_id=ticketing_account_id,
            email_raw=email_raw.strip(),
            email_norm=email_norm,
            fan_id=fan_id,
            first_name=title_case_name(row.get("first_name")),
            last_name=title_case_name(row.get("last_name")),
            game_id=game_id,
            section=section,
            seats=seats,
            price_per_seat_usd=price_per_seat_usd,
            line_total_usd=line_total_usd,
            line_type=line_type,
            plan_type=plan_type,
            is_comp=is_comp,
            created_at=created_at,
            business_date_et=business_date_et,
            source_file=source_file,
        )

        existing = seen.get(order_line_id)
        if existing is not None:
            if existing.business_signature() != parsed.business_signature():
                raise ValueError(
                    f"Conflicting duplicate order_line_id {order_line_id} in {source_file}"
                )
            continue

        seen[order_line_id] = parsed
        ordered_result.append(parsed)

    return ordered_result


def apply_restatements(
    base_orders: list[ParsedOrderLine],
    corrections: list[tuple[str, str, date, list[ParsedOrderLine]]],
) -> tuple[list[ParsedOrderLine], list[AppliedCorrectionRow]]:
    """Apply chronological US Eastern business-day restatements and track revenue deltas.

    Each element of `corrections` is `(correction_file, file_sha256, target_date, parsed_rows)`.
    """
    working = list(base_orders)
    applied: list[AppliedCorrectionRow] = []

    for correction_file, file_sha256, target_date, correction_rows in sorted(
        corrections, key=lambda item: (item[2], item[0])
    ):
        for row in correction_rows:
            if row.business_date_et != target_date:
                raise ValueError(
                    f"Restatement {correction_file} expects Eastern business date "
                    f"{target_date.isoformat()}, but order_line_id {row.order_line_id} "
                    f"has created_at {row.created_at.isoformat()} "
                    f"({row.business_date_et.isoformat()} ET)."
                )

        replaced: list[ParsedOrderLine] = []
        kept: list[ParsedOrderLine] = []
        for row in working:
            if row.business_date_et == target_date:
                replaced.append(row)
            else:
                kept.append(row)

        kept_ids = {row.order_line_id for row in kept}
        collisions = [r.order_line_id for r in correction_rows if r.order_line_id in kept_ids]
        if collisions:
            raise ValueError(
                f"Restatement {correction_file} has order_line_id(s) colliding with "
                f"other business days: {collisions[:5]}"
            )

        replaced_rev = sum((r.line_total_usd for r in replaced), Decimal("0.00"))
        inserted_rev = sum((r.line_total_usd for r in correction_rows), Decimal("0.00"))
        delta_rev = inserted_rev - replaced_rev

        working = kept + list(correction_rows)
        applied.append(
            AppliedCorrectionRow(
                correction_file=correction_file,
                file_sha256=file_sha256,
                business_date_et=target_date,
                rows_replaced=len(replaced),
                rows_inserted=len(correction_rows),
                replaced_revenue_usd=replaced_rev,
                inserted_revenue_usd=inserted_rev,
                net_revenue_delta_usd=delta_rev,
            )
        )

    return working, applied


def format_corrections_summary(corrections: list[AppliedCorrectionRow]) -> str | None:
    """Build a concise human-readable summary label for mart.data_freshness."""
    if not corrections:
        return None
    parts: list[str] = []
    for corr in corrections:
        sign = "+" if corr.net_revenue_delta_usd >= Decimal("0.00") else "-"
        amount = f"{abs(corr.net_revenue_delta_usd):,.2f}"
        parts.append(f"{corr.business_date_et.isoformat()} restatement ({sign}${amount})")
    return "; ".join(parts)
