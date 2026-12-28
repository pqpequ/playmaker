"""Pure cleaning, deduplication, restatement, and identity resolution logic."""

from __future__ import annotations

import csv
import hashlib
import io
import uuid
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime, time, timezone
from decimal import Decimal, InvalidOperation

from playmaker_etl.config import ARENA_TZ, PLAYMAKER_FAN_NS
from playmaker_etl.sources import SourceReader, parse_correction_date

SENTINEL_NULLS = frozenset({"", "null", "n/a", "-"})
TRUE_VALUES = frozenset({"1", "yes", "y", "true"})
FALSE_VALUES = frozenset({"0", "no", "n", "false"})

VALID_TEAMS = frozenset({"Season & Premium", "Group Sales", "Inside Sales"})
VALID_SECTIONS = frozenset({"Club", "Lower Bowl", "Upper Bowl"})
VALID_LINE_TYPES = frozenset({"sale", "refund", "exchange_out", "exchange_in"})
VALID_PLAN_TYPES = frozenset({"season", "partial", "single", "group", "comp"})
VALID_EMAIL_EVENT_TYPES = frozenset({"sent", "open", "click", "bounce", "unsubscribe"})

CANONICAL_CRM_STAGES: dict[str, str] = {
    "season ticket holder": "Season Ticket Holder",
    "partial plan": "Partial Plan",
    "single game buyer": "Single Game Buyer",
    "group": "Group",
    "lapsed": "Lapsed",
    "prospect": "Prospect",
    "lead": "Lead",
}

DAY_NAMES = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")


# ---------------------------------------------------------------------------
# Pure value cleaning & normalization helpers
# ---------------------------------------------------------------------------


def clean_text(value: str | None) -> str | None:
    """Trim whitespace and convert sentinel nulls ('', 'null', 'N/A', '-') to None."""
    if value is None:
        return None
    stripped = value.strip()
    if stripped.lower() in SENTINEL_NULLS:
        return None
    return stripped


def normalize_email(email: str) -> str:
    """Canonical email normalization: trim(lower(email)). Does not strip Gmail dots."""
    cleaned = clean_text(email)
    if cleaned is None:
        raise ValueError("Email address cannot be blank or sentinel null.")
    return cleaned.lower()


def compute_fan_id(email_norm: str) -> uuid.UUID:
    """Deterministic UUIDv5 canonical fan_id derived from normalized email."""
    return uuid.uuid5(PLAYMAKER_FAN_NS, email_norm)


def parse_dirty_bool(value: str | None) -> bool | None:
    """Parse dirty CRM boolean values; returns None for sentinel nulls."""
    cleaned = clean_text(value)
    if cleaned is None:
        return None
    lowered = cleaned.lower()
    if lowered in TRUE_VALUES:
        return True
    if lowered in FALSE_VALUES:
        return False
    raise ValueError(f"Unrecognized boolean value: {value!r}")


def normalize_phone(raw: str | None) -> tuple[str | None, str | None, str | None]:
    """Normalize North American phone strings to (phone_raw, phone_e164, phone_display)."""
    cleaned = clean_text(raw)
    if cleaned is None:
        return (None, None, None)

    digits = "".join(ch for ch in cleaned if ch.isdigit())
    if len(digits) == 10:
        national = digits
    elif len(digits) == 11 and digits.startswith("1"):
        national = digits[1:]
    else:
        return (cleaned, None, None)

    e164 = f"+1{national}"
    display = f"({national[:3]}) {national[3:6]}-{national[6:]}"
    return (cleaned, e164, display)


def normalize_crm_stage(raw: str | None) -> str | None:
    """Normalize CRM lifecycle stage to canonical Title Case."""
    cleaned = clean_text(raw)
    if cleaned is None:
        return None
    canonical = CANONICAL_CRM_STAGES.get(cleaned.lower())
    if canonical is None:
        raise ValueError(f"Unrecognized CRM stage: {raw!r}")
    return canonical


def title_case_name(raw: str | None) -> str | None:
    """Clean and Title-Case a name fallback (e.g., all-caps ticketing names)."""
    cleaned = clean_text(raw)
    if cleaned is None:
        return None
    return cleaned.title()


def parse_utc_timestamp(raw: str) -> datetime:
    """Parse ISO-8601 UTC timestamp (supporting trailing 'Z') into UTC datetime."""
    cleaned = clean_text(raw)
    if cleaned is None:
        raise ValueError("UTC timestamp cannot be blank.")
    iso = cleaned[:-1] + "+00:00" if cleaned.endswith("Z") else cleaned
    dt = datetime.fromisoformat(iso)
    if dt.tzinfo is None:
        raise ValueError(f"Expected timezone-aware UTC timestamp, got: {raw!r}")
    return dt.astimezone(timezone.utc)


def parse_et_timestamp(raw: str, fmt: str) -> datetime:
    """Parse a US Eastern local timestamp string into a UTC-aware datetime."""
    cleaned = clean_text(raw)
    if cleaned is None:
        raise ValueError("Eastern timestamp cannot be blank.")
    naive = datetime.strptime(cleaned, fmt)
    return naive.replace(tzinfo=ARENA_TZ).astimezone(timezone.utc)


def parse_decimal(raw: str, *, field_name: str) -> Decimal:
    """Parse exact 2-decimal USD amount."""
    cleaned = clean_text(raw)
    if cleaned is None:
        raise ValueError(f"{field_name} cannot be blank.")
    try:
        return Decimal(cleaned).quantize(Decimal("0.01"))
    except InvalidOperation as exc:
        raise ValueError(f"Invalid decimal for {field_name}: {raw!r}") from exc


def parse_csv_bytes(raw_bytes: bytes) -> list[dict[str, str]]:
    """Decode UTF-8 (with optional BOM) CSV bytes into row dicts."""
    text = raw_bytes.decode("utf-8-sig")
    reader = csv.DictReader(io.StringIO(text, newline=""))
    if reader.fieldnames is None:
        raise ValueError("CSV file is empty or missing header row.")
    return list(reader)


def sha256_hex(raw_bytes: bytes) -> str:
    return hashlib.sha256(raw_bytes).hexdigest()


# ---------------------------------------------------------------------------
# Typed output row models
# ---------------------------------------------------------------------------


@dataclass(frozen=True, slots=True)
class DimRepRow:
    rep_id: str
    name: str
    team: str


@dataclass(frozen=True, slots=True)
class DimGameRow:
    game_id: str
    game_date: date
    puck_drop_local: time
    puck_drop_at: datetime
    day_of_week: int
    day_name: str
    is_weekend: bool
    opponent: str
    status: str
    capacity: int
    tickets_plan: int
    revenue_plan_usd: Decimal
    was_rescheduled: bool
    original_game_date: date | None


@dataclass(frozen=True, slots=True)
class ParsedOrderLine:
    order_line_id: str
    order_id: str
    ticketing_account_id: str
    email_raw: str
    email_norm: str
    fan_id: uuid.UUID
    first_name: str | None
    last_name: str | None
    game_id: str
    section: str
    seats: int
    price_per_seat_usd: Decimal
    line_total_usd: Decimal
    line_type: str
    plan_type: str
    is_comp: bool
    created_at: datetime
    business_date_et: date
    source_file: str

    def business_signature(self) -> tuple[object, ...]:
        return (
            self.order_id,
            self.ticketing_account_id,
            self.email_norm,
            self.game_id,
            self.section,
            self.seats,
            self.price_per_seat_usd,
            self.line_total_usd,
            self.line_type,
            self.plan_type,
            self.created_at,
        )


@dataclass(frozen=True, slots=True)
class AppliedCorrectionRow:
    correction_file: str
    file_sha256: str
    business_date_et: date
    rows_replaced: int
    rows_inserted: int
    replaced_revenue_usd: Decimal
    inserted_revenue_usd: Decimal
    net_revenue_delta_usd: Decimal


@dataclass(frozen=True, slots=True)
class ParsedCrmRow:
    contact_id: str
    email_raw: str
    email_norm: str
    first_name: str | None
    last_name: str | None
    phone_raw: str | None
    phone_e164: str | None
    phone_display: str | None
    company: str | None
    assigned_rep_id: str | None
    crm_stage: str | None
    last_activity_at: datetime | None
    do_not_call: bool | None


@dataclass(frozen=True, slots=True)
class MergedCrmFan:
    email_norm: str
    fan_id: uuid.UUID
    first_name: str | None
    last_name: str | None
    phone_raw: str | None
    phone_e164: str | None
    phone_display: str | None
    company: str | None
    crm_stage: str | None
    assigned_rep_id: str | None
    do_not_call: bool
    last_crm_activity_at: datetime | None
    source_crm_count: int


@dataclass(frozen=True, slots=True)
class DimCampaignRow:
    campaign_id: str
    campaign_name: str
    first_event_at: datetime
    last_event_at: datetime


@dataclass(frozen=True, slots=True)
class FactEmailEventRow:
    event_id: str
    fan_id: uuid.UUID
    email_norm: str
    campaign_id: str
    event_type: str
    event_at: datetime


@dataclass(frozen=True, slots=True)
class DimFanRow:
    fan_id: uuid.UUID
    email_norm: str
    first_name: str | None
    last_name: str | None
    full_name: str | None
    phone_raw: str | None
    phone_e164: str | None
    phone_display: str | None
    company: str | None
    crm_stage: str | None
    assigned_rep_id: str | None
    do_not_call: bool
    email_unsubscribed: bool
    email_bounced: bool
    last_crm_activity_at: datetime | None
    in_crm: bool
    in_ticketing: bool
    in_email: bool
    source_crm_count: int
    source_ticketing_account_count: int


@dataclass(frozen=True, slots=True)
class BridgeFanIdentityRow:
    source_system: str
    source_id: str
    fan_id: uuid.UUID
    source_email_raw: str
    is_primary: bool


@dataclass(frozen=True, slots=True)
class SourceFileManifest:
    relative_path: str
    sha256: str
    raw_row_count: int


@dataclass(frozen=True, slots=True)
class TransformedDataset:
    # Raw staging rows tagged with source_file
    raw_reps: list[tuple[dict[str, str], str]]
    raw_games: list[tuple[dict[str, str], str]]
    raw_plan: list[tuple[dict[str, str], str]]
    raw_orders: list[tuple[dict[str, str], str]]
    raw_crm: list[tuple[dict[str, str], str]]
    raw_email_events: list[tuple[dict[str, str], str]]
    # Canonical core rows
    dim_reps: list[DimRepRow]
    dim_games: list[DimGameRow]
    dim_fans: list[DimFanRow]
    bridge_identities: list[BridgeFanIdentityRow]
    dim_campaigns: list[DimCampaignRow]
    fact_order_lines: list[ParsedOrderLine]
    fact_email_events: list[FactEmailEventRow]
    # Operational metadata
    applied_corrections: list[AppliedCorrectionRow]
    source_manifest: list[SourceFileManifest]
    data_through_date: date


# ---------------------------------------------------------------------------
# Entity transformation functions
# ---------------------------------------------------------------------------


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

        # Sign and arithmetic invariants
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


def _first_non_null(values: list[str | None]) -> str | None:
    for val in values:
        if val is not None:
            return val
    return None


def transform_crm(
    rows: list[dict[str, str]],
    *,
    valid_rep_ids: set[str] | None = None,
) -> tuple[dict[str, MergedCrmFan], list[BridgeFanIdentityRow]]:
    """Apply CRM survivorship (first non-null by activity DESC, contact_id ASC) and conservative DNC merge."""
    seen_contact_ids: set[str] = set()
    grouped: dict[str, list[ParsedCrmRow]] = defaultdict(list)

    for row in rows:
        contact_id = clean_text(row["contact_id"])
        if not contact_id:
            raise ValueError(f"CRM row missing contact_id: {row}")
        if contact_id in seen_contact_ids:
            raise ValueError(f"Duplicate CRM contact_id: {contact_id}")
        seen_contact_ids.add(contact_id)

        email_raw = row["email"]
        email_norm = normalize_email(email_raw)
        phone_raw, phone_e164, phone_display = normalize_phone(row.get("phone"))
        assigned_rep_id = clean_text(row.get("assigned_rep_id"))
        if assigned_rep_id is not None and valid_rep_ids is not None and assigned_rep_id not in valid_rep_ids:
            raise ValueError(
                f"CRM contact {contact_id} references unknown assigned_rep_id {assigned_rep_id!r}"
            )

        raw_activity = clean_text(row.get("last_activity_at"))
        last_activity_at = (
            parse_et_timestamp(raw_activity, "%Y-%m-%d %H:%M:%S")
            if raw_activity is not None
            else None
        )

        parsed = ParsedCrmRow(
            contact_id=contact_id,
            email_raw=email_raw.strip(),
            email_norm=email_norm,
            first_name=clean_text(row.get("first_name")),
            last_name=clean_text(row.get("last_name")),
            phone_raw=phone_raw,
            phone_e164=phone_e164,
            phone_display=phone_display,
            company=clean_text(row.get("company")),
            assigned_rep_id=assigned_rep_id,
            crm_stage=normalize_crm_stage(row.get("stage")),
            last_activity_at=last_activity_at,
            do_not_call=parse_dirty_bool(row.get("do_not_call")),
        )
        grouped[email_norm].append(parsed)

    merged_by_email: dict[str, MergedCrmFan] = {}
    bridge_rows: list[BridgeFanIdentityRow] = []
    min_dt = datetime.min.replace(tzinfo=timezone.utc)

    for email_norm in sorted(grouped):
        # Deterministic two-pass stable sort: last_activity_at DESC NULLS LAST, contact_id ASC
        ordered = sorted(grouped[email_norm], key=lambda r: r.contact_id)
        ordered.sort(
            key=lambda r: r.last_activity_at if r.last_activity_at is not None else min_dt,
            reverse=True,
        )

        fan_id = compute_fan_id(email_norm)

        # Conservative DNC compliance merge: TRUE wins across all rows
        do_not_call = any(r.do_not_call is True for r in ordered)

        # Phone survivorship: prefer first row with valid E.164, else first non-null phone_raw
        phone_winner = next((r for r in ordered if r.phone_e164 is not None), None)
        if phone_winner is None:
            phone_winner = next((r for r in ordered if r.phone_raw is not None), None)

        merged_by_email[email_norm] = MergedCrmFan(
            email_norm=email_norm,
            fan_id=fan_id,
            first_name=_first_non_null([r.first_name for r in ordered]),
            last_name=_first_non_null([r.last_name for r in ordered]),
            phone_raw=phone_winner.phone_raw if phone_winner else None,
            phone_e164=phone_winner.phone_e164 if phone_winner else None,
            phone_display=phone_winner.phone_display if phone_winner else None,
            company=_first_non_null([r.company for r in ordered]),
            crm_stage=_first_non_null([r.crm_stage for r in ordered]),
            assigned_rep_id=_first_non_null([r.assigned_rep_id for r in ordered]),
            do_not_call=do_not_call,
            last_crm_activity_at=ordered[0].last_activity_at,
            source_crm_count=len(ordered),
        )

        for idx, rec in enumerate(ordered):
            bridge_rows.append(
                BridgeFanIdentityRow(
                    source_system="crm",
                    source_id=rec.contact_id,
                    fan_id=fan_id,
                    source_email_raw=rec.email_raw,
                    is_primary=(idx == 0),
                )
            )

    return merged_by_email, bridge_rows


def transform_email_events(
    rows: list[dict[str, str]],
) -> tuple[list[DimCampaignRow], list[FactEmailEventRow], dict[str, tuple[bool, bool]]]:
    """Parse email_events.csv (Eastern -> UTC), build dim_campaign, and derive email opt-out flags."""
    seen_event_ids: set[str] = set()
    events: list[FactEmailEventRow] = []
    campaigns: dict[str, tuple[str, datetime, datetime]] = {}
    email_flags: dict[str, list[bool]] = {}  # email_norm -> [unsubscribed, bounced]

    for row in rows:
        event_id = clean_text(row["event_id"])
        campaign_id = clean_text(row["campaign_id"])
        campaign_name = clean_text(row["campaign_name"])
        event_type = clean_text(row["event_type"])
        if not event_id or not campaign_id or not campaign_name or not event_type:
            raise ValueError(f"Email event missing required field: {row}")
        if event_id in seen_event_ids:
            raise ValueError(f"Duplicate email event_id: {event_id}")
        seen_event_ids.add(event_id)

        event_type_lower = event_type.lower()
        if event_type_lower not in VALID_EMAIL_EVENT_TYPES:
            raise ValueError(f"Invalid email event_type {event_type!r} on {event_id}")

        email_norm = normalize_email(row["email"])
        fan_id = compute_fan_id(email_norm)
        event_at = parse_et_timestamp(row["event_at"], "%m/%d/%Y %H:%M")

        events.append(
            FactEmailEventRow(
                event_id=event_id,
                fan_id=fan_id,
                email_norm=email_norm,
                campaign_id=campaign_id,
                event_type=event_type_lower,
                event_at=event_at,
            )
        )

        if campaign_id not in campaigns:
            campaigns[campaign_id] = (campaign_name, event_at, event_at)
        else:
            prev_name, first_at, last_at = campaigns[campaign_id]
            if prev_name != campaign_name:
                raise ValueError(
                    f"Conflicting campaign_name for {campaign_id}: {prev_name!r} vs {campaign_name!r}"
                )
            campaigns[campaign_id] = (
                prev_name,
                min(first_at, event_at),
                max(last_at, event_at),
            )

        flags = email_flags.get(email_norm)
        if flags is None:
            flags = [False, False]
            email_flags[email_norm] = flags
        if event_type_lower == "unsubscribe":
            flags[0] = True
        elif event_type_lower == "bounce":
            flags[1] = True

    dim_campaigns = [
        DimCampaignRow(
            campaign_id=cid,
            campaign_name=name,
            first_event_at=first_at,
            last_event_at=last_at,
        )
        for cid, (name, first_at, last_at) in sorted(campaigns.items())
    ]

    flags_by_email = {
        email: (flags[0], flags[1]) for email, flags in email_flags.items()
    }
    return dim_campaigns, events, flags_by_email


def build_fans_and_bridge(
    crm_by_email: dict[str, MergedCrmFan],
    crm_bridge_rows: list[BridgeFanIdentityRow],
    orders: list[ParsedOrderLine],
    email_flags_by_email: dict[str, tuple[bool, bool]],
) -> tuple[list[DimFanRow], list[BridgeFanIdentityRow]]:
    """Build canonical core.dim_fan and complete core.bridge_fan_identity across all three systems."""
    orders_by_email: dict[str, list[ParsedOrderLine]] = defaultdict(list)
    account_to_email: dict[str, str] = {}
    for order in orders:
        orders_by_email[order.email_norm].append(order)
        prev_email = account_to_email.get(order.ticketing_account_id)
        if prev_email is not None and prev_email != order.email_norm:
            raise ValueError(
                f"ticketing_account_id {order.ticketing_account_id} maps to multiple emails: "
                f"{prev_email!r} and {order.email_norm!r}"
            )
        account_to_email[order.ticketing_account_id] = order.email_norm

    all_emails = sorted(set(crm_by_email) | set(orders_by_email) | set(email_flags_by_email))

    dim_fans: list[DimFanRow] = []
    bridge_rows: list[BridgeFanIdentityRow] = list(crm_bridge_rows)

    for email_norm in all_emails:
        fan_id = compute_fan_id(email_norm)
        crm = crm_by_email.get(email_norm)
        fan_orders = orders_by_email.get(email_norm, [])
        em_flags = email_flags_by_email.get(email_norm)

        # Fallback ticketing name (latest order) and ticketing bridge rows
        tkt_first: str | None = None
        tkt_last: str | None = None
        account_count = 0

        if fan_orders:
            # Deterministic latest order first: created_at DESC, order_line_id ASC
            ordered_lines = sorted(fan_orders, key=lambda o: o.order_line_id)
            ordered_lines.sort(key=lambda o: o.created_at, reverse=True)

            tkt_first = _first_non_null([o.first_name for o in ordered_lines])
            tkt_last = _first_non_null([o.last_name for o in ordered_lines])

            # Latest metadata per ticketing_account_id
            latest_by_acct: dict[str, tuple[datetime, str]] = {}
            for line in ordered_lines:
                if line.ticketing_account_id not in latest_by_acct:
                    latest_by_acct[line.ticketing_account_id] = (line.created_at, line.email_raw)

            acct_items = sorted(latest_by_acct.items(), key=lambda kv: kv[0])
            acct_items.sort(key=lambda kv: kv[1][0], reverse=True)
            account_count = len(acct_items)

            for idx, (acct_id, (_, raw_email)) in enumerate(acct_items):
                bridge_rows.append(
                    BridgeFanIdentityRow(
                        source_system="ticketing",
                        source_id=acct_id,
                        fan_id=fan_id,
                        source_email_raw=raw_email,
                        is_primary=(idx == 0),
                    )
                )

        first_name = (crm.first_name if crm and crm.first_name else tkt_first)
        last_name = (crm.last_name if crm and crm.last_name else tkt_last)
        name_parts = [part for part in (first_name, last_name) if part]
        full_name = " ".join(name_parts) if name_parts else None

        dim_fans.append(
            DimFanRow(
                fan_id=fan_id,
                email_norm=email_norm,
                first_name=first_name,
                last_name=last_name,
                full_name=full_name,
                phone_raw=crm.phone_raw if crm else None,
                phone_e164=crm.phone_e164 if crm else None,
                phone_display=crm.phone_display if crm else None,
                company=crm.company if crm else None,
                crm_stage=crm.crm_stage if crm else None,
                assigned_rep_id=crm.assigned_rep_id if crm else None,
                do_not_call=crm.do_not_call if crm else False,
                email_unsubscribed=em_flags[0] if em_flags else False,
                email_bounced=em_flags[1] if em_flags else False,
                last_crm_activity_at=crm.last_crm_activity_at if crm else None,
                in_crm=crm is not None,
                in_ticketing=len(fan_orders) > 0,
                in_email=em_flags is not None,
                source_crm_count=crm.source_crm_count if crm else 0,
                source_ticketing_account_count=account_count,
            )
        )

    bridge_rows.sort(key=lambda b: (b.source_system, b.source_id))
    return dim_fans, bridge_rows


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


# ---------------------------------------------------------------------------
# Full in-memory extract + transform entrypoint
# ---------------------------------------------------------------------------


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
