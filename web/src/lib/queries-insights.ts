import { query } from "@/lib/db";
import {
  GAME_SELECT_SQL,
  mapGameRow,
  requireFreshness,
  toIsoString,
  toNumber,
  type GameRow,
} from "@/lib/queries-common";
import type {
  CrmStage,
  FanBaseSummary,
  InsightsResponse,
  LeadershipFanPreview,
  RepTeam,
  RepWorkloadRow,
  TeamCoverageRow,
} from "@/types/api";

interface FanSummaryAggRow {
  total_canonical_fans: number | string;
  in_crm_count: number | string;
  assigned_callable_count: number | string;
  unassigned_callable_count: number | string;
  crm_missing_phone_count: number | string;
  do_not_call_count: number | string;
  whitespace_buyers_count: number | string;
  email_only_leads_count: number | string;
  email_unsubscribed_count: number | string;
  email_bounced_count: number | string;
  unassigned_total_contacts: number | string;
  unassigned_high_spend_500_count: number | string;
  unassigned_hot_clickers_7d_count: number | string;
  unassigned_hot_clickers_30d_count: number | string;
  unassigned_total_net_revenue_usd: number | string;
  whitespace_total_net_revenue_usd: number | string;
  whitespace_repeat_buyers_count: number | string;
  whitespace_high_spend_500_count: number | string;
  lapsed_callable_count: number | string;
  lapsed_high_spend_500_count: number | string;
}

interface TeamCoverageDbRow {
  team: RepTeam;
  rep_count: number | string;
  total_assigned_fans: number | string;
  callable_fans: number | string;
  overdue_touch_60d_count: number | string;
  hot_clickers_30d_count: number | string;
}

interface RepWorkloadDbRow {
  rep_id: string;
  name: string;
  team: RepTeam;
  callable_fans: number | string;
  overdue_touch_60d_count: number | string;
  hot_clickers_30d_count: number | string;
  hot_clickers_7d_count: number | string;
}

interface LeadershipFanPreviewDbRow {
  fan_id: string;
  full_name: string | null;
  email_norm: string;
  phone_display: string | null;
  crm_stage: CrmStage | null;
  lifetime_net_revenue_usd: number | string;
  games_purchased_count: number | string;
  email_clicks_7d: number | string;
  email_clicks_30d: number | string;
  last_clicked_campaign_name: string | null;
  last_purchase_at: Date | string | null;
}

interface RefundedCountRow {
  cnt: number | string;
}

interface CampaignClicksDbRow {
  campaign_id: string;
  campaign_name: string;
  clicks: number | string;
  opens: number | string;
}

function mapLeadershipFanPreview(row: LeadershipFanPreviewDbRow): LeadershipFanPreview {
  return {
    fanId: row.fan_id,
    fullName: row.full_name,
    email: row.email_norm,
    phoneDisplay: row.phone_display,
    crmStage: row.crm_stage,
    lifetimeNetRevenueUsd: toNumber(row.lifetime_net_revenue_usd),
    gamesPurchasedCount: toNumber(row.games_purchased_count),
    emailClicks7d: toNumber(row.email_clicks_7d),
    emailClicks30d: toNumber(row.email_clicks_30d),
    lastClickedCampaignName: row.last_clicked_campaign_name,
    lastPurchaseAt: toIsoString(row.last_purchase_at),
  };
}

export async function getInsights(): Promise<InsightsResponse> {
  const freshness = await requireFreshness();

  const [
    summaryRows,
    urgentGameRows,
    teamCoverageRows,
    repWorkloadRows,
    topUnassignedRows,
    topWhitespaceRows,
    refundedCountRows,
    campaignClickRows,
  ] = await Promise.all([
    query<FanSummaryAggRow>(
      `SELECT
         COUNT(*)::int AS total_canonical_fans,
         COUNT(*) FILTER (WHERE f.in_crm)::int AS in_crm_count,
         COUNT(*) FILTER (WHERE f.assigned_rep_id IS NOT NULL AND f360.is_callable)::int AS assigned_callable_count,
         COUNT(*) FILTER (WHERE f.in_crm AND f.assigned_rep_id IS NULL AND f360.is_callable)::int AS unassigned_callable_count,
         COUNT(*) FILTER (WHERE f.in_crm AND f.phone_e164 IS NULL)::int AS crm_missing_phone_count,
         COUNT(*) FILTER (WHERE f.do_not_call)::int AS do_not_call_count,
         COUNT(*) FILTER (WHERE f360.is_whitespace_buyer)::int AS whitespace_buyers_count,
         COUNT(*) FILTER (WHERE f.in_email AND NOT f.in_crm AND NOT f.in_ticketing)::int AS email_only_leads_count,
         COUNT(*) FILTER (WHERE f.email_unsubscribed)::int AS email_unsubscribed_count,
         COUNT(*) FILTER (WHERE f.email_bounced)::int AS email_bounced_count,
         COUNT(*) FILTER (WHERE f.in_crm AND f.assigned_rep_id IS NULL)::int AS unassigned_total_contacts,
         COUNT(*) FILTER (
           WHERE f.in_crm AND f.assigned_rep_id IS NULL AND f360.is_callable AND f360.lifetime_net_revenue_usd >= 500
         )::int AS unassigned_high_spend_500_count,
         COUNT(*) FILTER (
           WHERE f.in_crm
             AND f.assigned_rep_id IS NULL
             AND f360.is_callable
             AND f360.email_clicks_7d > 0
             AND (
               f360.last_purchase_at IS NULL
               OR f360.last_email_click_at IS NULL
               OR f360.last_purchase_at <= f360.last_email_click_at
             )
         )::int AS unassigned_hot_clickers_7d_count,
         COUNT(*) FILTER (
           WHERE f.in_crm AND f.assigned_rep_id IS NULL AND f360.is_callable AND f360.email_clicks_30d > 0
         )::int AS unassigned_hot_clickers_30d_count,
         COALESCE(
           SUM(f360.lifetime_net_revenue_usd) FILTER (WHERE f.in_crm AND f.assigned_rep_id IS NULL),
           0
         )::numeric(12,2) AS unassigned_total_net_revenue_usd,
         COALESCE(
           SUM(f360.lifetime_net_revenue_usd) FILTER (WHERE f360.is_whitespace_buyer),
           0
         )::numeric(12,2) AS whitespace_total_net_revenue_usd,
         COUNT(*) FILTER (
           WHERE f360.is_whitespace_buyer AND f360.games_purchased_count >= 2
         )::int AS whitespace_repeat_buyers_count,
         COUNT(*) FILTER (
           WHERE f360.is_whitespace_buyer AND f360.lifetime_net_revenue_usd >= 500
         )::int AS whitespace_high_spend_500_count,
         COUNT(*) FILTER (
           WHERE f.crm_stage = 'Lapsed' AND f360.is_callable
         )::int AS lapsed_callable_count,
         COUNT(*) FILTER (
           WHERE f.crm_stage = 'Lapsed' AND f360.is_callable AND f360.lifetime_net_revenue_usd >= 500
         )::int AS lapsed_high_spend_500_count
       FROM core.dim_fan f
       JOIN mart.fan_360 f360 ON f360.fan_id = f.fan_id`,
    ),
    query<GameRow>(
      `${GAME_SELECT_SQL}
       WHERE g.status = 'scheduled'
         AND gp.days_until_game BETWEEN 0 AND 30
       ORDER BY gp.revenue_gap_usd DESC, g.game_date ASC
       LIMIT 5`,
    ),
    query<TeamCoverageDbRow>(
      `SELECT
         r.team,
         COUNT(DISTINCT r.rep_id)::int AS rep_count,
         COUNT(f.fan_id)::int AS total_assigned_fans,
         COUNT(f.fan_id) FILTER (WHERE f360.is_callable)::int AS callable_fans,
         COUNT(f.fan_id) FILTER (
           WHERE f360.is_callable
             AND (
               f.last_crm_activity_at IS NULL
               OR ($1::date - (f.last_crm_activity_at AT TIME ZONE 'America/New_York')::date) > 60
             )
         )::int AS overdue_touch_60d_count,
         COUNT(f.fan_id) FILTER (
           WHERE f360.is_callable AND f360.email_clicks_30d > 0
         )::int AS hot_clickers_30d_count
       FROM core.dim_rep r
       LEFT JOIN core.dim_fan f ON f.assigned_rep_id = r.rep_id
       LEFT JOIN mart.fan_360 f360 ON f360.fan_id = f.fan_id
       GROUP BY r.team
       ORDER BY r.team ASC`,
      [freshness.asOfDate],
    ),
    query<RepWorkloadDbRow>(
      `SELECT
         r.rep_id,
         r.name,
         r.team,
         COUNT(f.fan_id) FILTER (WHERE f360.is_callable)::int AS callable_fans,
         COUNT(f.fan_id) FILTER (
           WHERE f360.is_callable
             AND (
               f.last_crm_activity_at IS NULL
               OR ($1::date - (f.last_crm_activity_at AT TIME ZONE 'America/New_York')::date) > 60
             )
         )::int AS overdue_touch_60d_count,
         COUNT(f.fan_id) FILTER (
           WHERE f360.is_callable AND f360.email_clicks_30d > 0
         )::int AS hot_clickers_30d_count,
         COUNT(f.fan_id) FILTER (
           WHERE f360.is_callable
             AND f360.email_clicks_7d > 0
             AND (
               f360.last_purchase_at IS NULL
               OR f360.last_email_click_at IS NULL
               OR f360.last_purchase_at <= f360.last_email_click_at
             )
         )::int AS hot_clickers_7d_count
       FROM core.dim_rep r
       LEFT JOIN core.dim_fan f ON f.assigned_rep_id = r.rep_id
       LEFT JOIN mart.fan_360 f360 ON f360.fan_id = f.fan_id
       GROUP BY r.rep_id, r.name, r.team
       ORDER BY r.team ASC, r.name ASC`,
      [freshness.asOfDate],
    ),
    query<LeadershipFanPreviewDbRow>(
      `SELECT
         f.fan_id,
         f.full_name,
         f.email_norm,
         f.phone_display,
         f.crm_stage,
         f360.lifetime_net_revenue_usd,
         f360.games_purchased_count,
         f360.email_clicks_7d,
         f360.email_clicks_30d,
         f360.last_clicked_campaign_name,
         f360.last_purchase_at
       FROM core.dim_fan f
       JOIN mart.fan_360 f360 ON f360.fan_id = f.fan_id
       WHERE f.in_crm = TRUE
         AND f.assigned_rep_id IS NULL
         AND f360.is_callable = TRUE
       ORDER BY
         f360.email_clicks_7d DESC,
         f360.lifetime_net_revenue_usd DESC,
         f360.email_clicks_30d DESC,
         f.fan_id ASC
       LIMIT 15`,
    ),
    query<LeadershipFanPreviewDbRow>(
      `SELECT
         f.fan_id,
         f.full_name,
         f.email_norm,
         f.phone_display,
         f.crm_stage,
         f360.lifetime_net_revenue_usd,
         f360.games_purchased_count,
         f360.email_clicks_7d,
         f360.email_clicks_30d,
         f360.last_clicked_campaign_name,
         f360.last_purchase_at
       FROM core.dim_fan f
       JOIN mart.fan_360 f360 ON f360.fan_id = f.fan_id
       WHERE f360.is_whitespace_buyer = TRUE
       ORDER BY
         f360.lifetime_net_revenue_usd DESC,
         f360.games_purchased_count DESC,
         f.fan_id ASC
       LIMIT 15`,
    ),
    query<RefundedCountRow>(
      `SELECT COUNT(DISTINCT h.fan_id)::int AS cnt
       FROM mart.fan_game_holdings h
       JOIN core.dim_game g ON g.game_id = h.game_id
       JOIN mart.fan_360 f360 ON f360.fan_id = h.fan_id
       WHERE g.status = 'scheduled'
         AND f360.is_callable = TRUE
         AND (h.has_refunded OR h.has_exchanged_out)
         AND NOT h.has_active_seats`,
    ),
    query<CampaignClicksDbRow>(
      `WITH latest_campaigns AS (
         SELECT campaign_id, campaign_name, last_event_at
         FROM core.dim_campaign
         ORDER BY last_event_at DESC, campaign_id DESC
         LIMIT 5
       )
       SELECT
         c.campaign_id,
         c.campaign_name,
         COUNT(e.event_id) FILTER (WHERE e.event_type = 'click')::int AS clicks,
         COUNT(e.event_id) FILTER (WHERE e.event_type = 'open')::int AS opens
       FROM latest_campaigns c
       LEFT JOIN core.fact_email_event e ON e.campaign_id = c.campaign_id
       GROUP BY c.campaign_id, c.campaign_name, c.last_event_at
       ORDER BY c.last_event_at DESC, c.campaign_id DESC`,
    ),
  ]);

  const agg = summaryRows[0];
  const fanBaseSummary: FanBaseSummary = {
    totalCanonicalFans: toNumber(agg?.total_canonical_fans),
    inCrmCount: toNumber(agg?.in_crm_count),
    assignedCallableCount: toNumber(agg?.assigned_callable_count),
    unassignedCallableCount: toNumber(agg?.unassigned_callable_count),
    crmMissingPhoneCount: toNumber(agg?.crm_missing_phone_count),
    doNotCallCount: toNumber(agg?.do_not_call_count),
    whitespaceBuyersCount: toNumber(agg?.whitespace_buyers_count),
    emailOnlyLeadsCount: toNumber(agg?.email_only_leads_count),
    emailUnsubscribedCount: toNumber(agg?.email_unsubscribed_count),
    emailBouncedCount: toNumber(agg?.email_bounced_count),
  };

  const teamCoverage: TeamCoverageRow[] = teamCoverageRows.map((row) => ({
    team: row.team,
    repCount: toNumber(row.rep_count),
    totalAssignedFans: toNumber(row.total_assigned_fans),
    callableFans: toNumber(row.callable_fans),
    overdueTouch60dCount: toNumber(row.overdue_touch_60d_count),
    hotClickers30dCount: toNumber(row.hot_clickers_30d_count),
  }));

  const repWorkloads: RepWorkloadRow[] = repWorkloadRows.map((row) => ({
    repId: row.rep_id,
    name: row.name,
    team: row.team,
    callableFans: toNumber(row.callable_fans),
    overdueTouch60dCount: toNumber(row.overdue_touch_60d_count),
    hotClickers30dCount: toNumber(row.hot_clickers_30d_count),
    hotClickers7dCount: toNumber(row.hot_clickers_7d_count),
  }));

  return {
    freshness,
    fanBaseSummary,
    urgentGames: urgentGameRows.map(mapGameRow),
    teamCoverage,
    repWorkloads,
    unassignedPool: {
      totalContacts: toNumber(agg?.unassigned_total_contacts),
      callableCount: toNumber(agg?.unassigned_callable_count),
      highSpend500Count: toNumber(agg?.unassigned_high_spend_500_count),
      hotClickers7dCount: toNumber(agg?.unassigned_hot_clickers_7d_count),
      hotClickers30dCount: toNumber(agg?.unassigned_hot_clickers_30d_count),
      totalNetRevenueUsd: toNumber(agg?.unassigned_total_net_revenue_usd),
      topUnassignedFans: topUnassignedRows.map(mapLeadershipFanPreview),
    },
    whitespaceBuyers: {
      totalBuyers: toNumber(agg?.whitespace_buyers_count),
      totalNetRevenueUsd: toNumber(agg?.whitespace_total_net_revenue_usd),
      repeatBuyersCount: toNumber(agg?.whitespace_repeat_buyers_count),
      highSpend500Count: toNumber(agg?.whitespace_high_spend_500_count),
      topWhitespaceBuyers: topWhitespaceRows.map(mapLeadershipFanPreview),
    },
    recoverySignals: {
      lapsedCallableCount: toNumber(agg?.lapsed_callable_count),
      lapsedHighSpend500Count: toNumber(agg?.lapsed_high_spend_500_count),
      refundedUpcomingFansCount: toNumber(refundedCountRows[0]?.cnt),
      recentCampaignClicks: campaignClickRows.map((row) => ({
        campaignId: row.campaign_id,
        campaignName: row.campaign_name,
        clicks: toNumber(row.clicks),
        opens: toNumber(row.opens),
      })),
    },
  };
}
