"""Configuration loading for the Playmaker ETL pipeline."""

from __future__ import annotations

import os
import uuid
from dataclasses import dataclass
from datetime import date, datetime
from pathlib import Path
from zoneinfo import ZoneInfo

ARENA_TZ = ZoneInfo("America/New_York")

# Pinned UUIDv5 namespace for deterministic canonical fan_id derivation.
PLAYMAKER_FAN_NS = uuid.UUID("6ba7b810-9dad-11d1-80b4-00c04fd430c8")


def _default_migrations_dir() -> Path:
    candidates = [
        Path(__file__).resolve().parents[3] / "db" / "migrations",
        Path("/app/db/migrations"),
        Path.cwd() / "db" / "migrations",
    ]
    for candidate in candidates:
        if candidate.is_dir():
            return candidate
    return candidates[0]


def parse_as_of_date(raw: str | None) -> date:
    """Parse AS_OF_DATE from string, defaulting to current US Eastern date."""
    if raw is None:
        return datetime.now(ARENA_TZ).date()
    cleaned = raw.strip()
    if not cleaned or cleaned.lower() == "auto":
        return datetime.now(ARENA_TZ).date()
    return date.fromisoformat(cleaned)


@dataclass(frozen=True, slots=True)
class PipelineConfig:
    database_url: str
    data_source: str
    as_of_date: date
    migrations_dir: Path

    @classmethod
    def from_env(
        cls,
        *,
        database_url: str | None = None,
        data_source: str | None = None,
        as_of_date: str | None = None,
        migrations_dir: str | None = None,
        require_database_url: bool = True,
    ) -> PipelineConfig:
        db_url = (
            database_url
            if database_url is not None
            else os.environ.get("DATABASE_URL", "")
        ).strip()
        if require_database_url and not db_url:
            raise ValueError("DATABASE_URL environment variable is required.")

        src = (
            data_source
            if data_source is not None
            else os.environ.get("DATA_SOURCE", "/data")
        ).strip()

        raw_as_of = as_of_date if as_of_date is not None else os.environ.get("AS_OF_DATE")
        parsed_as_of = parse_as_of_date(raw_as_of)

        raw_mig = (
            migrations_dir
            if migrations_dir is not None
            else os.environ.get("MIGRATIONS_DIR")
        )
        mig_path = Path(raw_mig).expanduser() if raw_mig and raw_mig.strip() else _default_migrations_dir()

        return cls(
            database_url=db_url,
            data_source=src,
            as_of_date=parsed_as_of,
            migrations_dir=mig_path,
        )
