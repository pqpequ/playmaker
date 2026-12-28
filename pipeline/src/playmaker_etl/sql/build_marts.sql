-- Set-based mart population and post-load SQL integrity assertions.
-- Expects session-local config `playmaker.as_of_date` (YYYY-MM-DD) to be set via set_config().

-- =============================================================================
-- 1. mart.fan_game_holdings
-- =============================================================================
WITH latest_line AS (
    SELECT DISTINCT ON (fan_id, game_id)
        fan_id,
        game_id,
        plan_type AS primary_plan_type,
        section   AS primary_section
    FROM core.fact_order_line
    ORDER BY
        fan_id,
        game_id,
        (seats > 0) DESC,
        created_at DESC,
        order_line_id DESC
),
agg AS (
    SELECT
        fan_id,
        game_id,
        SUM(seats)::integer                                       AS net_seats,
        COALESCE(SUM(seats) FILTER (WHERE NOT is_comp), 0)::integer AS paid_seats,
        COALESCE(SUM(seats) FILTER (WHERE is_comp), 0)::integer     AS comp_seats,
        SUM(line_total_usd)::numeric(12,2)                        AS net_revenue_usd,
        (SUM(seats) > 0)                                          AS has_active_seats,
        BOOL_OR(line_type = 'refund')                             AS has_refunded,
        BOOL_OR(line_type = 'exchange_out')                       AS has_exchanged_out,
        MAX(created_at)                                           AS last_order_at
    FROM core.fact_order_line
    GROUP BY fan_id, game_id
)
INSERT INTO mart.fan_game_holdings (
    fan_id,
    game_id,
    net_seats,
    paid_seats,
    comp_seats,
    net_revenue_usd,
    has_active_seats,
    has_refunded,
    has_exchanged_out,
    primary_plan_type,
    primary_section,
    last_order_at
)
SELECT
    a.fan_id,
    a.game_id,
    a.net_seats,
    a.paid_seats,
    a.comp_seats,
    a.net_revenue_usd,
    a.has_active_seats,
    a.has_refunded,
    a.has_exchanged_out,
    ll.primary_plan_type,
    ll.primary_section,
    a.last_order_at
FROM agg a
JOIN latest_line ll
  ON ll.fan_id = a.fan_id AND ll.game_id = a.game_id;

-- =============================================================================
-- 2. mart.fan_360
-- =============================================================================
WITH params AS (
    SELECT current_setting('playmaker.as_of_date')::date AS as_of_date
),
order_totals AS (
    SELECT
        fan_id,
        SUM(seats)::integer                                         AS lifetime_net_seats,
        COALESCE(SUM(seats) FILTER (WHERE NOT is_comp), 0)::integer AS lifetime_paid_seats,
        COALESCE(SUM(seats) FILTER (WHERE is_comp), 0)::integer     AS lifetime_comp_seats,
        SUM(line_total_usd)::numeric(12,2)                          AS lifetime_net_revenue_usd,
        BOOL_OR(line_type = 'refund')                               AS has_refund_history,
        MAX(created_at) FILTER (WHERE line_type IN ('sale', 'exchange_in')) AS last_purchase_at
    FROM core.fact_order_line
    GROUP BY fan_id
),
group_games AS (
    SELECT DISTINCT fan_id, game_id
    FROM core.fact_order_line
    WHERE plan_type = 'group'
),
holding_stats AS (
    SELECT
        h.fan_id,
        COUNT(*) FILTER (WHERE h.has_active_seats)::integer AS games_purchased_count,
        COUNT(*) FILTER (WHERE h.has_active_seats AND gg.game_id IS NOT NULL)::integer AS group_games_count,
        COUNT(*) FILTER (WHERE h.has_active_seats AND g.status = 'final')::integer AS past_games_held_count,
        COUNT(*) FILTER (WHERE h.has_active_seats AND g.status = 'scheduled')::integer AS upcoming_games_held_count,
        CASE
            WHEN COUNT(*) FILTER (WHERE h.has_active_seats) = 0 THEN NULL
            ELSE ROUND(
                (COUNT(*) FILTER (WHERE h.has_active_seats AND g.is_weekend))::numeric
                / (COUNT(*) FILTER (WHERE h.has_active_seats))::numeric,
                3
            )::numeric(4,3)
        END AS weekend_share,
        COALESCE(
            ARRAY_AGG(DISTINCT g.opponent ORDER BY g.opponent) FILTER (WHERE h.has_active_seats),
            '{}'::text[]
        ) AS opponents_purchased
    FROM mart.fan_game_holdings h
    JOIN core.dim_game g ON g.game_id = h.game_id
    LEFT JOIN group_games gg ON gg.fan_id = h.fan_id AND gg.game_id = h.game_id
    GROUP BY h.fan_id
),
pref_section AS (
    SELECT DISTINCT ON (fan_id)
        fan_id,
        section AS preferred_section
    FROM (
        SELECT
            fan_id,
            section,
            SUM(seats)      AS pos_seats,
            MAX(created_at) AS last_at
        FROM core.fact_order_line
        WHERE seats > 0
        GROUP BY fan_id, section
    ) s
    ORDER BY fan_id, pos_seats DESC, last_at DESC, section ASC
),
pref_plan AS (
    SELECT DISTINCT ON (o.fan_id)
        o.fan_id,
        o.plan_type AS preferred_plan_type
    FROM core.fact_order_line o
    JOIN mart.fan_game_holdings h
      ON h.fan_id = o.fan_id AND h.game_id = o.game_id
    WHERE o.seats > 0
    ORDER BY
        o.fan_id,
        h.has_active_seats DESC,
        CASE o.plan_type
            WHEN 'season'  THEN 1
            WHEN 'partial' THEN 2
            WHEN 'group'   THEN 3
            WHEN 'single'  THEN 4
            WHEN 'comp'    THEN 5
            ELSE 6
        END ASC,
        o.created_at DESC,
        o.order_line_id DESC
),
email_window_stats AS (
    SELECT
        e.fan_id,
        COUNT(*) FILTER (
            WHERE e.event_type = 'sent'
              AND (e.event_at AT TIME ZONE 'America/New_York')::date
                  BETWEEN (p.as_of_date - 30) AND p.as_of_date
        )::integer AS email_sends_30d,
        COUNT(*) FILTER (
            WHERE e.event_type = 'open'
              AND (e.event_at AT TIME ZONE 'America/New_York')::date
                  BETWEEN (p.as_of_date - 30) AND p.as_of_date
        )::integer AS email_opens_30d,
        COUNT(*) FILTER (
            WHERE e.event_type = 'open'
              AND (e.event_at AT TIME ZONE 'America/New_York')::date
                  BETWEEN (p.as_of_date - 7) AND p.as_of_date
        )::integer AS email_opens_7d,
        COUNT(*) FILTER (
            WHERE e.event_type = 'click'
              AND (e.event_at AT TIME ZONE 'America/New_York')::date
                  BETWEEN (p.as_of_date - 30) AND p.as_of_date
        )::integer AS email_clicks_30d,
        COUNT(*) FILTER (
            WHERE e.event_type = 'click'
              AND (e.event_at AT TIME ZONE 'America/New_York')::date
                  BETWEEN (p.as_of_date - 7) AND p.as_of_date
        )::integer AS email_clicks_7d,
        MAX(e.event_at) FILTER (WHERE e.event_type = 'click') AS last_email_click_at,
        MAX(e.event_at) FILTER (WHERE e.event_type IN ('open', 'click')) AS last_email_engagement_at
    FROM core.fact_email_event e
    CROSS JOIN params p
    GROUP BY e.fan_id
),
latest_click AS (
    SELECT DISTINCT ON (e.fan_id)
        e.fan_id,
        c.campaign_name AS last_clicked_campaign_name
    FROM core.fact_email_event e
    JOIN core.dim_campaign c ON c.campaign_id = e.campaign_id
    WHERE e.event_type = 'click'
    ORDER BY e.fan_id, e.event_at DESC, e.event_id DESC
),
recent_clicked_campaigns AS (
    SELECT
        fan_id,
        ARRAY_AGG(campaign_id ORDER BY last_click_at DESC, campaign_id ASC)   AS recent_clicked_campaign_ids,
        ARRAY_AGG(campaign_name ORDER BY last_click_at DESC, campaign_id ASC) AS recent_clicked_campaign_names
    FROM (
        SELECT
            e.fan_id,
            e.campaign_id,
            c.campaign_name,
            MAX(e.event_at) AS last_click_at
        FROM core.fact_email_event e
        JOIN core.dim_campaign c ON c.campaign_id = e.campaign_id
        CROSS JOIN params p
        WHERE e.event_type = 'click'
          AND (e.event_at AT TIME ZONE 'America/New_York')::date
              BETWEEN (p.as_of_date - 30) AND p.as_of_date
        GROUP BY e.fan_id, e.campaign_id, c.campaign_name
    ) rc
    GROUP BY fan_id
)
INSERT INTO mart.fan_360 (
    fan_id,
    lifetime_net_seats,
    lifetime_paid_seats,
    lifetime_comp_seats,
    lifetime_net_revenue_usd,
    games_purchased_count,
    group_games_count,
    past_games_held_count,
    upcoming_games_held_count,
    preferred_section,
    preferred_plan_type,
    weekend_share,
    opponents_purchased,
    has_refund_history,
    last_purchase_at,
    email_sends_30d,
    email_opens_30d,
    email_opens_7d,
    email_clicks_30d,
    email_clicks_7d,
    last_email_click_at,
    last_clicked_campaign_name,
    recent_clicked_campaign_ids,
    recent_clicked_campaign_names,
    last_email_engagement_at,
    is_callable,
    is_email_outreach_eligible,
    is_whitespace_buyer
)
SELECT
    f.fan_id,
    COALESCE(ot.lifetime_net_seats, 0),
    COALESCE(ot.lifetime_paid_seats, 0),
    COALESCE(ot.lifetime_comp_seats, 0),
    COALESCE(ot.lifetime_net_revenue_usd, 0.00),
    COALESCE(hs.games_purchased_count, 0),
    COALESCE(hs.group_games_count, 0),
    COALESCE(hs.past_games_held_count, 0),
    COALESCE(hs.upcoming_games_held_count, 0),
    ps.preferred_section,
    pp.preferred_plan_type,
    hs.weekend_share,
    COALESCE(hs.opponents_purchased, '{}'::text[]),
    COALESCE(ot.has_refund_history, FALSE),
    ot.last_purchase_at,
    COALESCE(ew.email_sends_30d, 0),
    COALESCE(ew.email_opens_30d, 0),
    COALESCE(ew.email_opens_7d, 0),
    COALESCE(ew.email_clicks_30d, 0),
    COALESCE(ew.email_clicks_7d, 0),
    ew.last_email_click_at,
    lc.last_clicked_campaign_name,
    COALESCE(rcc.recent_clicked_campaign_ids, '{}'::text[]),
    COALESCE(rcc.recent_clicked_campaign_names, '{}'::text[]),
    ew.last_email_engagement_at,
    (NOT f.do_not_call AND f.phone_e164 IS NOT NULL),
    (NOT f.email_unsubscribed AND NOT f.email_bounced),
    (f.in_ticketing AND NOT f.in_crm)
FROM core.dim_fan f
LEFT JOIN order_totals ot ON ot.fan_id = f.fan_id
LEFT JOIN holding_stats hs ON hs.fan_id = f.fan_id
LEFT JOIN pref_section ps ON ps.fan_id = f.fan_id
LEFT JOIN pref_plan pp ON pp.fan_id = f.fan_id
LEFT JOIN email_window_stats ew ON ew.fan_id = f.fan_id
LEFT JOIN latest_click lc ON lc.fan_id = f.fan_id
LEFT JOIN recent_clicked_campaigns rcc ON rcc.fan_id = f.fan_id;

-- =============================================================================
-- 3. mart.game_pacing
-- =============================================================================
WITH params AS (
    SELECT current_setting('playmaker.as_of_date')::date AS as_of_date
),
game_orders AS (
    SELECT
        o.game_id,
        COALESCE(SUM(o.seats) FILTER (WHERE NOT o.is_comp), 0)::integer AS paid_seats_sold,
        COALESCE(SUM(o.seats) FILTER (WHERE o.is_comp), 0)::integer     AS comp_seats_issued,
        COALESCE(SUM(o.seats), 0)::integer                              AS total_net_seats,
        COALESCE(SUM(o.line_total_usd), 0.00)::numeric(12,2)            AS net_revenue_usd,
        COALESCE(
            SUM(o.seats) FILTER (
                WHERE NOT o.is_comp
                  AND o.business_date_et BETWEEN (p.as_of_date - 7) AND (p.as_of_date - 1)
            ),
            0
        )::integer AS recent_7d_paid_seats,
        COALESCE(
            SUM(o.line_total_usd) FILTER (
                WHERE o.business_date_et BETWEEN (p.as_of_date - 7) AND (p.as_of_date - 1)
            ),
            0.00
        )::numeric(12,2) AS recent_7d_revenue_usd
    FROM core.fact_order_line o
    CROSS JOIN params p
    GROUP BY o.game_id
)
INSERT INTO mart.game_pacing (
    game_id,
    paid_seats_sold,
    comp_seats_issued,
    total_net_seats,
    net_revenue_usd,
    tickets_plan,
    revenue_plan_usd,
    tickets_gap,
    revenue_gap_usd,
    tickets_attainment_pct,
    revenue_attainment_pct,
    capacity_utilization_pct,
    days_until_game,
    recent_7d_paid_seats,
    recent_7d_revenue_usd
)
SELECT
    g.game_id,
    COALESCE(go.paid_seats_sold, 0),
    COALESCE(go.comp_seats_issued, 0),
    COALESCE(go.total_net_seats, 0),
    COALESCE(go.net_revenue_usd, 0.00),
    g.tickets_plan,
    g.revenue_plan_usd,
    (g.tickets_plan - COALESCE(go.paid_seats_sold, 0))::integer,
    (g.revenue_plan_usd - COALESCE(go.net_revenue_usd, 0.00))::numeric(12,2),
    COALESCE(
        ROUND(COALESCE(go.paid_seats_sold, 0) * 100.0 / NULLIF(g.tickets_plan, 0), 2),
        0.00
    )::numeric(6,2),
    COALESCE(
        ROUND(COALESCE(go.net_revenue_usd, 0.00) * 100.0 / NULLIF(g.revenue_plan_usd, 0), 2),
        0.00
    )::numeric(6,2),
    COALESCE(
        ROUND(COALESCE(go.total_net_seats, 0) * 100.0 / NULLIF(g.capacity, 0), 2),
        0.00
    )::numeric(6,2),
    (g.game_date - p.as_of_date)::integer,
    COALESCE(go.recent_7d_paid_seats, 0),
    COALESCE(go.recent_7d_revenue_usd, 0.00)
FROM core.dim_game g
CROSS JOIN params p
LEFT JOIN game_orders go ON go.game_id = g.game_id;

-- =============================================================================
-- 4. mart.game_section_pacing
-- =============================================================================
WITH sections(section) AS (
    VALUES ('Club'), ('Lower Bowl'), ('Upper Bowl')
),
sec_orders AS (
    SELECT
        game_id,
        section,
        COALESCE(SUM(seats) FILTER (WHERE NOT is_comp), 0)::integer AS paid_seats_sold,
        COALESCE(SUM(seats) FILTER (WHERE is_comp), 0)::integer     AS comp_seats_issued,
        COALESCE(SUM(seats), 0)::integer                            AS total_net_seats,
        COALESCE(SUM(line_total_usd), 0.00)::numeric(12,2)          AS net_revenue_usd
    FROM core.fact_order_line
    GROUP BY game_id, section
)
INSERT INTO mart.game_section_pacing (
    game_id,
    section,
    paid_seats_sold,
    comp_seats_issued,
    total_net_seats,
    net_revenue_usd,
    avg_paid_price_usd
)
SELECT
    g.game_id,
    s.section,
    COALESCE(so.paid_seats_sold, 0),
    COALESCE(so.comp_seats_issued, 0),
    COALESCE(so.total_net_seats, 0),
    COALESCE(so.net_revenue_usd, 0.00),
    ROUND(
        COALESCE(so.net_revenue_usd, 0.00) / NULLIF(COALESCE(so.paid_seats_sold, 0), 0),
        2
    )::numeric(10,2)
FROM core.dim_game g
CROSS JOIN sections s
LEFT JOIN sec_orders so
  ON so.game_id = g.game_id AND so.section = s.section;

-- =============================================================================
-- 5. Post-Load SQL Integrity Assertions
-- =============================================================================
DO $$
DECLARE
    v_count        INTEGER;
    v_fan_count    INTEGER;
    v_f360_count   INTEGER;
    v_game_count   INTEGER;
    v_pacing_count INTEGER;
    v_sec_count    INTEGER;
    v_rev_orders   NUMERIC(12,2);
    v_rev_pacing   NUMERIC(12,2);
    v_rev_fan360   NUMERIC(12,2);
BEGIN
    -- 1. Zero negative net seat holdings
    SELECT COUNT(*) INTO v_count
    FROM mart.fan_game_holdings
    WHERE net_seats < 0;
    IF v_count > 0 THEN
        RAISE EXCEPTION 'Integrity assertion failed: % fan_game_holdings rows have net_seats < 0', v_count;
    END IF;

    -- 2. Sign & comp revenue invariants on core.fact_order_line
    SELECT COUNT(*) INTO v_count
    FROM core.fact_order_line
    WHERE (line_type IN ('sale', 'exchange_in') AND seats <= 0)
       OR (line_type IN ('refund', 'exchange_out') AND seats >= 0)
       OR (is_comp AND line_total_usd <> 0.00);
    IF v_count > 0 THEN
        RAISE EXCEPTION 'Integrity assertion failed: % fact_order_line rows violate sign or comp invariants', v_count;
    END IF;

    -- 3. Conservative DNC merge check against raw CRM staging
    SELECT COUNT(*) INTO v_count
    FROM core.dim_fan f
    WHERE f.do_not_call = FALSE
      AND EXISTS (
          SELECT 1
          FROM raw.crm_contacts_src r
          WHERE LOWER(TRIM(r.email)) = f.email_norm
            AND LOWER(TRIM(COALESCE(r.do_not_call, ''))) IN ('1', 'yes', 'y', 'true')
      );
    IF v_count > 0 THEN
        RAISE EXCEPTION 'Integrity assertion failed: % fans violated conservative do_not_call merge', v_count;
    END IF;

    -- 4. Exact 1:1 row alignment between core dimensions and marts
    SELECT COUNT(*) INTO v_fan_count FROM core.dim_fan;
    SELECT COUNT(*) INTO v_f360_count FROM mart.fan_360;
    IF v_fan_count <> v_f360_count THEN
        RAISE EXCEPTION 'Integrity assertion failed: dim_fan (%) != fan_360 (%)', v_fan_count, v_f360_count;
    END IF;

    SELECT COUNT(*) INTO v_game_count FROM core.dim_game;
    SELECT COUNT(*) INTO v_pacing_count FROM mart.game_pacing;
    SELECT COUNT(*) INTO v_sec_count FROM mart.game_section_pacing;
    IF v_game_count <> v_pacing_count THEN
        RAISE EXCEPTION 'Integrity assertion failed: dim_game (%) != game_pacing (%)', v_game_count, v_pacing_count;
    END IF;
    IF v_sec_count <> (v_game_count * 3) THEN
        RAISE EXCEPTION 'Integrity assertion failed: game_section_pacing (%) != dim_game * 3 (%)', v_sec_count, v_game_count * 3;
    END IF;

    -- 5. Revenue reconciliation across core and marts
    SELECT COALESCE(SUM(line_total_usd), 0.00) INTO v_rev_orders FROM core.fact_order_line;
    SELECT COALESCE(SUM(net_revenue_usd), 0.00) INTO v_rev_pacing FROM mart.game_pacing;
    SELECT COALESCE(SUM(lifetime_net_revenue_usd), 0.00) INTO v_rev_fan360 FROM mart.fan_360;
    IF v_rev_orders <> v_rev_pacing OR v_rev_orders <> v_rev_fan360 THEN
        RAISE EXCEPTION 'Integrity assertion failed: revenue mismatch orders=%, pacing=%, fan_360=%',
            v_rev_orders, v_rev_pacing, v_rev_fan360;
    END IF;
END $$;
