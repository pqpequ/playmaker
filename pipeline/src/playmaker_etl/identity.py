"""CRM survivorship, conservative DNC merge, email events, and canonical fan identity."""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timezone

from playmaker_etl.cleaning import (
    VALID_EMAIL_EVENT_TYPES,
    clean_text,
    compute_fan_id,
    first_non_null,
    normalize_crm_stage,
    normalize_email,
    normalize_phone,
    parse_dirty_bool,
    parse_et_timestamp,
)
from playmaker_etl.models import (
    BridgeFanIdentityRow,
    DimCampaignRow,
    DimFanRow,
    FactEmailEventRow,
    MergedCrmFan,
    ParsedCrmRow,
    ParsedOrderLine,
)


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

        grouped[email_norm].append(
            ParsedCrmRow(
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
        )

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
        do_not_call = any(r.do_not_call is True for r in ordered)

        phone_winner = next((r for r in ordered if r.phone_e164 is not None), None)
        if phone_winner is None:
            phone_winner = next((r for r in ordered if r.phone_raw is not None), None)

        merged_by_email[email_norm] = MergedCrmFan(
            email_norm=email_norm,
            fan_id=fan_id,
            first_name=first_non_null([r.first_name for r in ordered]),
            last_name=first_non_null([r.last_name for r in ordered]),
            phone_raw=phone_winner.phone_raw if phone_winner else None,
            phone_e164=phone_winner.phone_e164 if phone_winner else None,
            phone_display=phone_winner.phone_display if phone_winner else None,
            company=first_non_null([r.company for r in ordered]),
            crm_stage=first_non_null([r.crm_stage for r in ordered]),
            assigned_rep_id=first_non_null([r.assigned_rep_id for r in ordered]),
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
            campaigns[campaign_id] = (prev_name, min(first_at, event_at), max(last_at, event_at))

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

    flags_by_email = {email: (flags[0], flags[1]) for email, flags in email_flags.items()}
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

        tkt_first: str | None = None
        tkt_last: str | None = None
        account_count = 0

        if fan_orders:
            ordered_lines = sorted(fan_orders, key=lambda o: o.order_line_id)
            ordered_lines.sort(key=lambda o: o.created_at, reverse=True)

            tkt_first = first_non_null([o.first_name for o in ordered_lines])
            tkt_last = first_non_null([o.last_name for o in ordered_lines])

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

        first_name = crm.first_name if crm and crm.first_name else tkt_first
        last_name = crm.last_name if crm and crm.last_name else tkt_last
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
