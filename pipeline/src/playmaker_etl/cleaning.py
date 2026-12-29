"""Pure value-cleaning, parsing, and normalization helpers."""

from __future__ import annotations

import csv
import hashlib
import io
import uuid
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation

from playmaker_etl.config import ARENA_TZ, PLAYMAKER_FAN_NS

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


def first_non_null(values: list[str | None]) -> str | None:
    """Return the first non-None element in `values`, or None."""
    for val in values:
        if val is not None:
            return val
    return None
