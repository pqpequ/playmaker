"""Typed row and dataset models for the Playmaker ETL pipeline."""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import date, datetime, time
from decimal import Decimal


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
    raw_reps: list[tuple[dict[str, str], str]]
    raw_games: list[tuple[dict[str, str], str]]
    raw_plan: list[tuple[dict[str, str], str]]
    raw_orders: list[tuple[dict[str, str], str]]
    raw_crm: list[tuple[dict[str, str], str]]
    raw_email_events: list[tuple[dict[str, str], str]]
    dim_reps: list[DimRepRow]
    dim_games: list[DimGameRow]
    dim_fans: list[DimFanRow]
    bridge_identities: list[BridgeFanIdentityRow]
    dim_campaigns: list[DimCampaignRow]
    fact_order_lines: list[ParsedOrderLine]
    fact_email_events: list[FactEmailEventRow]
    applied_corrections: list[AppliedCorrectionRow]
    source_manifest: list[SourceFileManifest]
    data_through_date: date
