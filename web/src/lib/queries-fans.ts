import { query } from "@/lib/db";
import {
  ApiRouteError,
  getGameById,
  requireFreshness,
  toIsoString,
  toNullableNumber,
  toNumber,
} from "@/lib/queries-common";
import { getCallOutcomesForFan } from "@/lib/queries-outcomes";
import { scoreFanForGame, type ScoringFanInput } from "@/lib/scoring";
import type {
  CallListMode,
  CrmStage,
  FanDetailResponse,
  FanEmailEventRow,
  FanHoldingRow,
  RepTeam,
} from "@/types/api";

interface FanDetailRow {
  fan_id: string;
  full_name: string | null;
  email_norm: string;
  phone_display: string | null;
  phone_e164: string | null;
  company: string | null;
  crm_stage: CrmStage | null;
  assigned_rep_id: string | null;
  rep_name: string | null;
  rep_team: RepTeam | null;
  do_not_call: boolean;
  email_unsubscribed: boolean;
  email_bounced: boolean;
  in_crm: boolean;
  in_ticketing: boolean;
  in_email: boolean;
  last_crm_activity_at: Date | string | null;
  lifetime_net_revenue_usd: number | string;
  lifetime_paid_seats: number | string;
  lifetime_comp_seats: number | string;
  games_purchased_count: number | string;
  group_games_count: number | string;
  past_games_held_count: number | string;
  upcoming_games_held_count: number | string;
  preferred_section: string | null;
  preferred_plan_type: string | null;
  weekend_share: number | string | null;
  opponents_purchased: string[] | null;
  has_refund_history: boolean;
  email_opens_7d: number | string;
  email_opens_30d: number | string;
  email_clicks_7d: number | string;
  email_clicks_30d: number | string;
  last_email_click_at: Date | string | null;
  last_clicked_campaign_name: string | null;
  last_email_engagement_at: Date | string | null;
  last_purchase_at: Date | string | null;
}

interface HoldingDbRow {
  game_id: string;
  game_date: string;
  day_name: string;
  opponent: string;
  status: "final" | "scheduled";
  net_seats: number | string;
  paid_seats: number | string;
  comp_seats: number | string;
  net_revenue_usd: number | string;
  primary_plan_type: string | null;
  primary_section: string | null;
  has_refunded: boolean;
  has_exchanged_out: boolean;
  last_order_at: Date | string;
}

interface EmailEventDbRow {
  event_id: string;
  campaign_id: string;
  campaign_name: string;
  event_type: "sent" | "open" | "click" | "bounce" | "unsubscribe";
  event_at: Date | string;
}

export async function getFanDetail(
  fanId: string,
  gameId?: string | null,
): Promise<FanDetailResponse> {
  const fanRows = await query<FanDetailRow>(
    `SELECT
       f.fan_id,
       f.full_name,
       f.email_norm,
       f.phone_display,
       f.phone_e164,
       f.company,
       f.crm_stage,
       f.assigned_rep_id,
       r.name AS rep_name,
       r.team AS rep_team,
       f.do_not_call,
       f.email_unsubscribed,
       f.email_bounced,
       f.in_crm,
       f.in_ticketing,
       f.in_email,
       f.last_crm_activity_at,
       f360.lifetime_net_revenue_usd,
       f360.lifetime_paid_seats,
       f360.lifetime_comp_seats,
       f360.games_purchased_count,
       f360.group_games_count,
       f360.past_games_held_count,
       f360.upcoming_games_held_count,
       f360.preferred_section,
       f360.preferred_plan_type,
       f360.weekend_share,
       f360.opponents_purchased,
       f360.has_refund_history,
       f360.email_opens_7d,
       f360.email_opens_30d,
       f360.email_clicks_7d,
       f360.email_clicks_30d,
       f360.last_email_click_at,
       f360.last_clicked_campaign_name,
       f360.last_email_engagement_at,
       f360.last_purchase_at
     FROM core.dim_fan f
     JOIN mart.fan_360 f360 ON f360.fan_id = f.fan_id
     LEFT JOIN core.dim_rep r ON r.rep_id = f.assigned_rep_id
     WHERE f.fan_id = $1::uuid`,
    [fanId],
  );

  const fanRow = fanRows[0];
  if (!fanRow) {
    throw new ApiRouteError(404, "FAN_NOT_FOUND", `Fan '${fanId}' was not found.`);
  }

  const trimmedGameId = gameId?.trim() || null;

  const [holdingRows, emailRows, callOutcomes, targetGame, freshness] = await Promise.all([
    query<HoldingDbRow>(
      `SELECT
         h.game_id,
         TO_CHAR(g.game_date, 'YYYY-MM-DD') AS game_date,
         g.day_name,
         g.opponent,
         g.status,
         h.net_seats,
         h.paid_seats,
         h.comp_seats,
         h.net_revenue_usd,
         h.primary_plan_type,
         h.primary_section,
         h.has_refunded,
         h.has_exchanged_out,
         h.last_order_at
       FROM mart.fan_game_holdings h
       JOIN core.dim_game g ON g.game_id = h.game_id
       WHERE h.fan_id = $1::uuid
       ORDER BY g.game_date DESC, g.game_id DESC`,
      [fanId],
    ),
    query<EmailEventDbRow>(
      `SELECT
         e.event_id,
         e.campaign_id,
         c.campaign_name,
         e.event_type,
         e.event_at
       FROM core.fact_email_event e
       JOIN core.dim_campaign c ON c.campaign_id = e.campaign_id
       WHERE e.fan_id = $1::uuid
       ORDER BY e.event_at DESC, e.event_id DESC
       LIMIT 25`,
      [fanId],
    ),
    getCallOutcomesForFan(fanId, 25),
    trimmedGameId ? getGameById(trimmedGameId) : Promise.resolve(null),
    trimmedGameId ? requireFreshness() : Promise.resolve(null),
  ]);

  if (trimmedGameId && !targetGame) {
    throw new ApiRouteError(404, "GAME_NOT_FOUND", `Game '${trimmedGameId}' was not found.`);
  }

  const holdings: FanHoldingRow[] = holdingRows.map((row) => ({
    gameId: row.game_id,
    gameDate: row.game_date,
    dayName: row.day_name,
    opponent: row.opponent,
    status: row.status,
    netSeats: toNumber(row.net_seats),
    paidSeats: toNumber(row.paid_seats),
    compSeats: toNumber(row.comp_seats),
    netRevenueUsd: toNumber(row.net_revenue_usd),
    primaryPlanType: row.primary_plan_type,
    primarySection: row.primary_section,
    hasRefunded: Boolean(row.has_refunded),
    hasExchangedOut: Boolean(row.has_exchanged_out),
    lastOrderAt: toIsoString(row.last_order_at) ?? "",
  }));

  const recentEmailEvents: FanEmailEventRow[] = emailRows.map((row) => ({
    eventId: row.event_id,
    campaignId: row.campaign_id,
    campaignName: row.campaign_name,
    eventType: row.event_type,
    eventAt: toIsoString(row.event_at) ?? "",
  }));

  let targetGameContext: FanDetailResponse["targetGameContext"] = null;
  if (targetGame && freshness) {
    const targetHolding = holdings.find((h) => h.gameId === targetGame.gameId);
    const holdsTargetGame = targetHolding ? targetHolding.netSeats > 0 : false;
    const mode: CallListMode =
      fanRow.rep_team === "Season & Premium" || fanRow.crm_stage === "Season Ticket Holder"
        ? "sth_addon"
        : "standard";

    const scoringInput: ScoringFanInput = {
      fanId: fanRow.fan_id,
      fullName: fanRow.full_name,
      email: fanRow.email_norm,
      phoneDisplay: fanRow.phone_display,
      phoneE164: fanRow.phone_e164,
      company: fanRow.company,
      crmStage: fanRow.crm_stage,
      assignedRepId: fanRow.assigned_rep_id,
      assignedRepName: fanRow.rep_name,
      assignedRepTeam: fanRow.rep_team,
      doNotCall: Boolean(fanRow.do_not_call),
      emailUnsubscribed: Boolean(fanRow.email_unsubscribed),
      emailBounced: Boolean(fanRow.email_bounced),
      lastCrmActivityAt: toIsoString(fanRow.last_crm_activity_at),
      lifetimeNetRevenueUsd: toNumber(fanRow.lifetime_net_revenue_usd),
      lifetimePaidSeats: toNumber(fanRow.lifetime_paid_seats),
      gamesPurchasedCount: toNumber(fanRow.games_purchased_count),
      groupGamesCount: toNumber(fanRow.group_games_count),
      preferredSection: fanRow.preferred_section,
      weekendShare: toNullableNumber(fanRow.weekend_share),
      opponentsPurchased: Array.isArray(fanRow.opponents_purchased)
        ? fanRow.opponents_purchased
        : [],
      hasRefundHistory: Boolean(fanRow.has_refund_history),
      lastPurchaseAt: toIsoString(fanRow.last_purchase_at),
      emailOpens7d: toNumber(fanRow.email_opens_7d),
      emailOpens30d: toNumber(fanRow.email_opens_30d),
      emailClicks7d: toNumber(fanRow.email_clicks_7d),
      emailClicks30d: toNumber(fanRow.email_clicks_30d),
      lastEmailClickAt: toIsoString(fanRow.last_email_click_at),
      lastClickedCampaignName: fanRow.last_clicked_campaign_name,
      lastEmailEngagementAt: toIsoString(fanRow.last_email_engagement_at),
      holdsTargetGame,
      refundedTargetGame: targetHolding ? targetHolding.hasRefunded : false,
      exchangedOutTargetGame: targetHolding ? targetHolding.hasExchangedOut : false,
    };

    const scored = scoreFanForGame(scoringInput, targetGame, {
      asOfDate: freshness.asOfDate,
      mode,
    });

    targetGameContext = {
      gameId: targetGame.gameId,
      opponent: targetGame.opponent,
      gameDate: targetGame.gameDate,
      mode,
      score: scored.score,
      scoreBreakdown: scored.scoreBreakdown,
      reason: scored.reason,
      holdsTargetGame,
    };
  }

  return {
    fan: {
      fanId: fanRow.fan_id,
      fullName: fanRow.full_name,
      email: fanRow.email_norm,
      phoneDisplay: fanRow.phone_display,
      phoneE164: fanRow.phone_e164,
      company: fanRow.company,
      crmStage: fanRow.crm_stage,
      assignedRepId: fanRow.assigned_rep_id,
      assignedRepName: fanRow.rep_name,
      assignedRepTeam: fanRow.rep_team,
      doNotCall: Boolean(fanRow.do_not_call),
      emailUnsubscribed: Boolean(fanRow.email_unsubscribed),
      emailBounced: Boolean(fanRow.email_bounced),
      inCrm: Boolean(fanRow.in_crm),
      inTicketing: Boolean(fanRow.in_ticketing),
      inEmail: Boolean(fanRow.in_email),
      lastCrmActivityAt: toIsoString(fanRow.last_crm_activity_at),
      lifetimeNetRevenueUsd: toNumber(fanRow.lifetime_net_revenue_usd),
      lifetimePaidSeats: toNumber(fanRow.lifetime_paid_seats),
      lifetimeCompSeats: toNumber(fanRow.lifetime_comp_seats),
      gamesPurchasedCount: toNumber(fanRow.games_purchased_count),
      pastGamesHeldCount: toNumber(fanRow.past_games_held_count),
      upcomingGamesHeldCount: toNumber(fanRow.upcoming_games_held_count),
      preferredSection: fanRow.preferred_section,
      preferredPlanType: fanRow.preferred_plan_type,
      weekendShare: toNullableNumber(fanRow.weekend_share),
      emailOpens30d: toNumber(fanRow.email_opens_30d),
      emailClicks30d: toNumber(fanRow.email_clicks_30d),
      lastPurchaseAt: toIsoString(fanRow.last_purchase_at),
    },
    targetGameContext,
    holdings,
    recentEmailEvents,
    callOutcomes,
  };
}
