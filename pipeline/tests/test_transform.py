"""Unit tests for Playmaker ETL business logic and baseline dataset invariants."""

from __future__ import annotations

import os
from collections import Counter, defaultdict
from datetime import date, datetime, timezone
from decimal import Decimal, ROUND_HALF_UP

import pytest

from playmaker_etl.sources import LocalDirSource
from playmaker_etl.transform import (
    apply_restatements,
    build_fans_and_bridge,
    clean_text,
    compute_fan_id,
    deduplicate_order_lines,
    format_corrections_summary,
    normalize_crm_stage,
    normalize_email,
    normalize_phone,
    parse_dirty_bool,
    transform_all,
    transform_crm,
    transform_email_events,
    transform_games,
)


def test_clean_text_strips_sentinels() -> None:
    for sentinel in (None, "", "   ", "null", "NULL", "Null", "N/A", "n/a", "-", " - "):
        assert clean_text(sentinel) is None
    assert clean_text("  Bayport Breakers  ") == "Bayport Breakers"


def test_parse_dirty_bool() -> None:
    for truthy in ("1", "yes", "YES", "Y", "y", "true", "TRUE", " True "):
        assert parse_dirty_bool(truthy) is True
    for falsy in ("0", "no", "NO", "N", "n", "false", "FALSE", " False "):
        assert parse_dirty_bool(falsy) is False
    for nullish in (None, "", "null", "N/A", "-"):
        assert parse_dirty_bool(nullish) is None
    with pytest.raises(ValueError, match="Unrecognized boolean"):
        parse_dirty_bool("maybe")


def test_normalize_phone() -> None:
    assert normalize_phone("840.236.6701") == ("840.236.6701", "+18402366701", "(840) 236-6701")
    assert normalize_phone("686-728-7216") == ("686-728-7216", "+16867287216", "(686) 728-7216")
    assert normalize_phone("(555) 123-4567") == ("(555) 123-4567", "+15551234567", "(555) 123-4567")
    assert normalize_phone("+1 (555) 987-6543") == (
        "+1 (555) 987-6543",
        "+15559876543",
        "(555) 987-6543",
    )
    assert normalize_phone("N/A") == (None, None, None)
    assert normalize_phone("12345") == ("12345", None, None)


def test_normalize_crm_stage() -> None:
    assert normalize_crm_stage("single game buyer") == "Single Game Buyer"
    assert normalize_crm_stage("PARTIAL PLAN") == "Partial Plan"
    assert normalize_crm_stage("Season Ticket Holder") == "Season Ticket Holder"
    assert normalize_crm_stage("null") is None
    with pytest.raises(ValueError, match="Unrecognized CRM stage"):
        normalize_crm_stage("VIP Platinum")


def test_email_normalization_and_deterministic_fan_id() -> None:
    e1 = normalize_email("  SUSAN.KIM56@GMAIL.COM  ")
    e2 = normalize_email("susan.kim56@gmail.com")
    e3 = normalize_email("susankim56@gmail.com")  # Gmail dots are NOT stripped
    assert e1 == e2 == "susan.kim56@gmail.com"
    assert e1 != e3
    assert compute_fan_id(e1) == compute_fan_id(e2)
    assert compute_fan_id(e1) != compute_fan_id(e3)


def test_transform_games_rescheduled_g15_and_dst() -> None:
    games_rows = [
        {
            "game_id": "G01",
            "game_date": "2026-10-09",  # Friday in EDT (UTC-4)
            "puck_drop_local": "17:00",
            "opponent": "Harborview Herons",
            "status": "final",
            "capacity": "8500",
        },
        {
            "game_id": "G15",
            "game_date": "2026-12-03",
            "puck_drop_local": "19:00",
            "opponent": "Lakeshore Lynx",
            "status": "postponed",
            "capacity": "8500",
        },
        {
            "game_id": "G15",
            "game_date": "2027-02-18",  # Thursday in EST (UTC-5)
            "puck_drop_local": "19:00",
            "opponent": "Lakeshore Lynx",
            "status": "scheduled",
            "capacity": "8500",
        },
    ]
    plan_rows = [
        {"game_id": "G01", "tickets_plan": "6630", "revenue_plan_usd": "630100.00"},
        {"game_id": "G15", "tickets_plan": "6400", "revenue_plan_usd": "647700.00"},
    ]

    games = {g.game_id: g for g in transform_games(games_rows, plan_rows)}
    assert set(games) == {"G01", "G15"}

    g01 = games["G01"]
    assert g01.was_rescheduled is False
    assert g01.original_game_date is None
    assert g01.day_of_week == 5
    assert g01.day_name == "Fri"
    assert g01.is_weekend is True
    assert g01.puck_drop_at == datetime(2026, 10, 9, 21, 0, tzinfo=timezone.utc)

    g15 = games["G15"]
    assert g15.game_date == date(2027, 2, 18)
    assert g15.status == "scheduled"
    assert g15.was_rescheduled is True
    assert g15.original_game_date == date(2026, 12, 3)
    assert g15.day_of_week == 4
    assert g15.day_name == "Thu"
    assert g15.is_weekend is False
    assert g15.puck_drop_at == datetime(2027, 2, 19, 0, 0, tzinfo=timezone.utc)


def _sample_order_row(
    order_line_id: str,
    created_at: str,
    *,
    seats: str = "2",
    price: str = "50.00",
    total: str = "100.00",
    line_type: str = "sale",
    plan_type: str = "single",
    email: str = "fan@example.com",
) -> dict[str, str]:
    return {
        "order_line_id": order_line_id,
        "order_id": "O100",
        "ticketing_account_id": "TA100",
        "email": email,
        "first_name": "ALEX",
        "last_name": "MERCER",
        "game_id": "G15",
        "section": "Lower Bowl",
        "seats": seats,
        "price_per_seat_usd": price,
        "line_total_usd": total,
        "line_type": line_type,
        "plan_type": plan_type,
        "created_at": created_at,
    }


def test_deduplicate_order_lines_exact_conflict_and_invariants() -> None:
    row_a = _sample_order_row("L1", "2027-01-05T15:00:00Z")
    deduped = deduplicate_order_lines([row_a, dict(row_a)], source_file="ticketing_orders.csv")
    assert len(deduped) == 1
    assert deduped[0].first_name == "Alex"
    assert deduped[0].last_name == "Mercer"

    # Conflicting duplicate must fail loudly
    row_conflict = _sample_order_row("L1", "2027-01-05T15:00:00Z", seats="4", total="200.00")
    with pytest.raises(ValueError, match="Conflicting duplicate order_line_id"):
        deduplicate_order_lines([row_a, row_conflict], source_file="ticketing_orders.csv")

    # Refund with positive seats must fail
    bad_refund = _sample_order_row(
        "L2", "2027-01-05T15:00:00Z", seats="2", total="100.00", line_type="refund"
    )
    with pytest.raises(ValueError, match="Expected seats < 0"):
        deduplicate_order_lines([bad_refund], source_file="ticketing_orders.csv")

    # Comp with non-zero revenue must fail
    bad_comp = _sample_order_row(
        "L3", "2027-01-05T15:00:00Z", seats="2", price="10.00", total="20.00", plan_type="comp"
    )
    with pytest.raises(ValueError, match="Expected \\$0.00 line_total_usd"):
        deduplicate_order_lines([bad_comp], source_file="ticketing_orders.csv")


def test_restatement_est_and_edt_boundaries_and_deltas() -> None:
    # EST (UTC-5): 2027-01-05 ET is [2027-01-05T05:00:00Z, 2027-01-06T05:00:00Z)
    base_est = deduplicate_order_lines(
        [
            _sample_order_row("L_BEFORE", "2027-01-05T04:59:59Z", total="100.00"),  # Jan 4 ET (keep)
            _sample_order_row("L_START", "2027-01-05T05:00:00Z", total="100.00"),   # Jan 5 ET (replace)
            _sample_order_row("L_END", "2027-01-06T04:59:59Z", total="100.00"),     # Jan 5 ET (replace)
            _sample_order_row("L_AFTER", "2027-01-06T05:00:00Z", total="100.00"),   # Jan 6 ET (keep)
        ],
        source_file="ticketing_orders.csv",
    )
    corr_est = deduplicate_order_lines(
        [
            _sample_order_row("L_NEW", "2027-01-05T18:00:00Z", seats="3", price="100.00", total="300.00"),
        ],
        source_file="corrections/ticketing_restatement_2027-01-05.csv",
    )

    after_est, applied_est = apply_restatements(
        base_est,
        [("corrections/ticketing_restatement_2027-01-05.csv", "sha1", date(2027, 1, 5), corr_est)],
    )
    assert {o.order_line_id for o in after_est} == {"L_BEFORE", "L_NEW", "L_AFTER"}
    assert len(applied_est) == 1
    assert applied_est[0].rows_replaced == 2
    assert applied_est[0].rows_inserted == 1
    assert applied_est[0].replaced_revenue_usd == Decimal("200.00")
    assert applied_est[0].inserted_revenue_usd == Decimal("300.00")
    assert applied_est[0].net_revenue_delta_usd == Decimal("100.00")
    assert format_corrections_summary(applied_est) == "2027-01-05 restatement (+$100.00)"

    # EDT (UTC-4): 2026-07-10 ET is [2026-07-10T04:00:00Z, 2026-07-11T04:00:00Z)
    base_edt = deduplicate_order_lines(
        [
            _sample_order_row("D_BEFORE", "2026-07-10T03:59:59Z", total="100.00"),  # Jul 9 ET (keep)
            _sample_order_row("D_START", "2026-07-10T04:00:00Z", total="100.00"),   # Jul 10 ET (replace)
            _sample_order_row("D_END", "2026-07-11T03:59:59Z", total="100.00"),     # Jul 10 ET (replace)
            _sample_order_row("D_AFTER", "2026-07-11T04:00:00Z", total="100.00"),   # Jul 11 ET (keep)
        ],
        source_file="ticketing_orders.csv",
    )
    corr_edt = deduplicate_order_lines(
        [_sample_order_row("D_NEW", "2026-07-11T03:30:00Z", total="100.00")],  # Jul 10 23:30 EDT
        source_file="corrections/ticketing_restatement_2026-07-10.csv",
    )
    after_edt, applied_edt = apply_restatements(
        base_edt,
        [("corrections/ticketing_restatement_2026-07-10.csv", "sha2", date(2026, 7, 10), corr_edt)],
    )
    assert {o.order_line_id for o in after_edt} == {"D_BEFORE", "D_NEW", "D_AFTER"}
    assert applied_edt[0].rows_replaced == 2
    assert applied_edt[0].rows_inserted == 1

    # Out-of-date row inside correction file must fail loudly
    bad_corr = deduplicate_order_lines(
        [_sample_order_row("BAD", "2027-01-05T04:59:59Z")],  # Jan 4 ET, not Jan 5 ET
        source_file="corrections/ticketing_restatement_2027-01-05.csv",
    )
    with pytest.raises(ValueError, match="expects Eastern business date 2027-01-05"):
        apply_restatements(
            base_est,
            [("corrections/ticketing_restatement_2027-01-05.csv", "sha3", date(2027, 1, 5), bad_corr)],
        )


def test_crm_survivorship_and_conservative_dnc_merge() -> None:
    crm_rows = [
        # Older row carries assigned_rep_id, company, and do_not_call = Y
        {
            "contact_id": "C100",
            "email": "Alex.Mercer@Example.com",
            "first_name": "Alex",
            "last_name": "Mercer",
            "phone": "555-222-3333",
            "company": "Bayport Logistics",
            "assigned_rep_id": "R11",
            "stage": "single game buyer",
            "last_activity_at": "2026-11-15 10:00:00",
            "do_not_call": "Y",
        },
        # Newer row has NULL/sentinel rep & company and do_not_call = 0
        {
            "contact_id": "C200",
            "email": " alex.mercer@example.com ",
            "first_name": "Alex",
            "last_name": "Mercer",
            "phone": "N/A",
            "company": "null",
            "assigned_rep_id": "N/A",
            "stage": "Partial Plan",
            "last_activity_at": "2027-01-10 14:30:00",
            "do_not_call": "0",
        },
    ]

    merged, bridge = transform_crm(crm_rows, valid_rep_ids={"R11"})
    fan = merged["alex.mercer@example.com"]

    # Newer non-null stage wins; older non-null rep/company/phone preserved; DNC conservatively TRUE
    assert fan.crm_stage == "Partial Plan"
    assert fan.assigned_rep_id == "R11"
    assert fan.company == "Bayport Logistics"
    assert fan.phone_e164 == "+15552223333"
    assert fan.phone_display == "(555) 222-3333"
    assert fan.do_not_call is True
    assert fan.source_crm_count == 2
    assert fan.last_crm_activity_at == datetime(2027, 1, 10, 19, 30, tzinfo=timezone.utc)

    by_contact = {b.source_id: b for b in bridge}
    assert by_contact["C200"].is_primary is True
    assert by_contact["C100"].is_primary is False


def test_email_events_et_to_utc_and_flags() -> None:
    email_rows = [
        {
            "event_id": "E1",
            "email": "User@Example.com",
            "campaign_id": "CMP-2601",
            "campaign_name": "Home Opener",
            "event_type": "sent",
            "event_at": "09/28/2026 10:30",  # EDT (UTC-4) -> 14:30Z
        },
        {
            "event_id": "E2",
            "email": "user@example.com",
            "campaign_id": "CMP-2601",
            "campaign_name": "Home Opener",
            "event_type": "unsubscribe",
            "event_at": "01/11/2027 10:30",  # EST (UTC-5) -> 15:30Z
        },
    ]
    campaigns, events, flags = transform_email_events(email_rows)
    assert len(campaigns) == 1
    assert campaigns[0].first_event_at == datetime(2026, 9, 28, 14, 30, tzinfo=timezone.utc)
    assert campaigns[0].last_event_at == datetime(2027, 1, 11, 15, 30, tzinfo=timezone.utc)
    assert len(events) == 2
    assert flags["user@example.com"] == (True, False)

    # Email unsubscribe must NOT flip do_not_call
    fans, _ = build_fans_and_bridge({}, [], [], flags)
    assert len(fans) == 1
    assert fans[0].email_unsubscribed is True
    assert fans[0].email_bounced is False
    assert fans[0].do_not_call is False
    assert fans[0].full_name is None


def test_transform_all_baseline_snapshot() -> None:
    data_dir = os.environ.get("PLAYMAKER_TEST_DATA_DIR")
    if not data_dir:
        pytest.skip("Set PLAYMAKER_TEST_DATA_DIR to run full baseline dataset invariant check.")

    ds = transform_all(LocalDirSource(data_dir))

    # Reps
    assert len(ds.dim_reps) == 20
    assert Counter(r.team for r in ds.dim_reps) == {
        "Season & Premium": 6,
        "Group Sales": 4,
        "Inside Sales": 10,
    }

    # Games & G15 reschedule
    assert len(ds.dim_games) == 41
    assert Counter(g.status for g in ds.dim_games) == {"final": 20, "scheduled": 21}
    g15 = next(g for g in ds.dim_games if g.game_id == "G15")
    assert g15.game_date == date(2027, 2, 18)
    assert g15.was_rescheduled is True
    assert g15.original_game_date == date(2026, 12, 3)

    # Campaigns
    assert len(ds.dim_campaigns) == 11

    # 2027-01-05 Eastern restatement
    assert len(ds.applied_corrections) == 1
    corr = ds.applied_corrections[0]
    assert corr.business_date_et == date(2027, 1, 5)
    assert corr.rows_replaced == 955
    assert corr.rows_inserted == 860
    assert corr.replaced_revenue_usd == Decimal("138727.05")
    assert corr.inserted_revenue_usd == Decimal("169725.69")
    assert corr.net_revenue_delta_usd == Decimal("30998.64")
    assert format_corrections_summary(ds.applied_corrections) == (
        "2027-01-05 restatement (+$30,998.64)"
    )

    # Orders & financial totals
    assert len(ds.fact_order_lines) == 67497
    assert sum(o.seats for o in ds.fact_order_lines) == 176813
    assert sum(o.seats for o in ds.fact_order_lines if not o.is_comp) == 175348
    assert sum(o.seats for o in ds.fact_order_lines if o.is_comp) == 1465
    assert sum((o.line_total_usd for o in ds.fact_order_lines), Decimal("0.00")) == Decimal(
        "16881831.42"
    )

    # Email events
    assert len(ds.fact_email_events) == 91069

    # Fans, bridge & compliance
    assert len(ds.dim_fans) == 20347
    assert sum(f.in_crm for f in ds.dim_fans) == 9089
    assert sum(f.in_ticketing for f in ds.dim_fans) == 11822
    assert sum(f.in_email for f in ds.dim_fans) == 20037
    assert sum(f.in_ticketing and not f.in_crm for f in ds.dim_fans) == 5267
    assert len(ds.bridge_identities) == 21434
    assert Counter(b.source_system for b in ds.bridge_identities) == {
        "crm": 9355,
        "ticketing": 12079,
    }
    assert sum(f.do_not_call for f in ds.dim_fans) == 454
    assert sum((not f.do_not_call and f.phone_e164 is not None) for f in ds.dim_fans) == 7332

    # Holdings invariants
    holdings: dict[tuple[object, str], int] = defaultdict(int)
    for o in ds.fact_order_lines:
        holdings[(o.fan_id, o.game_id)] += o.seats
    assert len(holdings) == 65418
    assert sum(1 for v in holdings.values() if v > 0) == 64362
    assert sum(1 for v in holdings.values() if v == 0) == 1056
    assert sum(1 for v in holdings.values() if v < 0) == 0

    # G15 pacing invariant
    g15_orders = [o for o in ds.fact_order_lines if o.game_id == "G15"]
    g15_paid = sum(o.seats for o in g15_orders if not o.is_comp)
    g15_comp = sum(o.seats for o in g15_orders if o.is_comp)
    g15_rev = sum((o.line_total_usd for o in g15_orders), Decimal("0.00"))
    assert g15_paid == 3690
    assert g15_comp == 0
    assert g15_rev == Decimal("361788.57")
    assert (Decimal(g15_paid) * Decimal("100") / Decimal(g15.tickets_plan)).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    ) == Decimal("57.66")
    assert (g15_rev * Decimal("100") / g15.revenue_plan_usd).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    ) == Decimal("55.86")

    # Freshness date derivation
    assert ds.data_through_date == date(2027, 1, 11)
