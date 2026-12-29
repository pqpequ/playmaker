import { query } from "@/lib/db";
import {
  ApiRouteError,
  getGameById,
  getRepById,
  requireFreshness,
  toIsoString,
  toNullableNumber,
  toNumber,
} from "@/lib/queries-common";
import { getLatestOutcomesForGame } from "@/lib/queries-outcomes";
import {
  compareScoredFans,
  computeChipCounts,
  matchesFilterChip,
  matchesSearchQuery,
  scoreFanForGame,
  toCallListItem,
  type ScoredFanEntry,
  type ScoringFanInput,
} from "@/lib/scoring";
import type {
  CallListMode,
  CallListResponse,
  CrmStage,
  FilterChip,
  RepTeam,
} from "@/types/api";

export interface CallListQueryParams {
  gameId: string;
  repId: string; // "ALL" or a rep_id
  team: RepTeam | null;
  chip: FilterChip;
  search: string;
  limit: number;
  offset: number;
}

interface CallListCandidateRow {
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
  last_crm_activity_at: Date | string | null;
  lifetime_net_revenue_usd: number | string;
  lifetime_paid_seats: number | string;
  games_purchased_count: number | string;
  group_games_count: number | string;
  preferred_section: string | null;
  weekend_share: number | string | null;
  opponents_purchased: string[] | null;
  has_refund_history: boolean;
  last_purchase_at: Date | string | null;
  email_opens_7d: number | string;
  email_opens_30d: number | string;
  email_clicks_7d: number | string;
  email_clicks_30d: number | string;
  last_email_click_at: Date | string | null;
  last_clicked_campaign_name: string | null;
  last_email_engagement_at: Date | string | null;
  holds_target_game: boolean;
  refunded_target_game: boolean;
  exchanged_out_target_game: boolean;
}

function mapCandidateRowToScoringInput(row: CallListCandidateRow): ScoringFanInput {
  return {
    fanId: row.fan_id,
    fullName: row.full_name,
    email: row.email_norm,
    phoneDisplay: row.phone_display,
    phoneE164: row.phone_e164,
    company: row.company,
    crmStage: row.crm_stage,
    assignedRepId: row.assigned_rep_id,
    assignedRepName: row.rep_name,
    assignedRepTeam: row.rep_team,
    doNotCall: Boolean(row.do_not_call),
    emailUnsubscribed: Boolean(row.email_unsubscribed),
    emailBounced: Boolean(row.email_bounced),
    lastCrmActivityAt: toIsoString(row.last_crm_activity_at),
    lifetimeNetRevenueUsd: toNumber(row.lifetime_net_revenue_usd),
    lifetimePaidSeats: toNumber(row.lifetime_paid_seats),
    gamesPurchasedCount: toNumber(row.games_purchased_count),
    groupGamesCount: toNumber(row.group_games_count),
    preferredSection: row.preferred_section,
    weekendShare: toNullableNumber(row.weekend_share),
    opponentsPurchased: Array.isArray(row.opponents_purchased) ? row.opponents_purchased : [],
    hasRefundHistory: Boolean(row.has_refund_history),
    lastPurchaseAt: toIsoString(row.last_purchase_at),
    emailOpens7d: toNumber(row.email_opens_7d),
    emailOpens30d: toNumber(row.email_opens_30d),
    emailClicks7d: toNumber(row.email_clicks_7d),
    emailClicks30d: toNumber(row.email_clicks_30d),
    lastEmailClickAt: toIsoString(row.last_email_click_at),
    lastClickedCampaignName: row.last_clicked_campaign_name,
    lastEmailEngagementAt: toIsoString(row.last_email_engagement_at),
    holdsTargetGame: Boolean(row.holds_target_game),
    refundedTargetGame: Boolean(row.refunded_target_game),
    exchangedOutTargetGame: Boolean(row.exchanged_out_target_game),
  };
}

export async function getCallList(params: CallListQueryParams): Promise<CallListResponse> {
  const { gameId, repId, team, chip, search, limit, offset } = params;

  const [freshness, game, rep] = await Promise.all([
    requireFreshness(),
    getGameById(gameId),
    repId === "ALL" ? Promise.resolve(null) : getRepById(repId),
  ]);

  if (!game) {
    throw new ApiRouteError(404, "GAME_NOT_FOUND", `Game '${gameId}' was not found.`);
  }
  if (repId !== "ALL" && !rep) {
    throw new ApiRouteError(404, "REP_NOT_FOUND", `Rep '${repId}' was not found.`);
  }

  const isSthAddonMode =
    (rep !== null && rep.team === "Season & Premium") ||
    (repId === "ALL" && team === "Season & Premium");
  const mode: CallListMode = isSthAddonMode ? "sth_addon" : "standard";

  const repFilterParam = repId === "ALL" ? null : repId;
  const teamFilterParam = repId === "ALL" ? team : null;

  const candidateRows = await query<CallListCandidateRow>(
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
       f.last_crm_activity_at,
       f360.lifetime_net_revenue_usd,
       f360.lifetime_paid_seats,
       f360.games_purchased_count,
       f360.group_games_count,
       f360.preferred_section,
       f360.weekend_share,
       f360.opponents_purchased,
       f360.has_refund_history,
       f360.last_purchase_at,
       f360.email_opens_7d,
       f360.email_opens_30d,
       f360.email_clicks_7d,
       f360.email_clicks_30d,
       f360.last_email_click_at,
       f360.last_clicked_campaign_name,
       f360.last_email_engagement_at,
       COALESCE(h.has_active_seats, FALSE) AS holds_target_game,
       COALESCE(h.has_refunded, FALSE) AS refunded_target_game,
       COALESCE(h.has_exchanged_out, FALSE) AS exchanged_out_target_game
     FROM core.dim_fan f
     JOIN mart.fan_360 f360 ON f360.fan_id = f.fan_id
     JOIN core.dim_rep r ON r.rep_id = f.assigned_rep_id
     LEFT JOIN mart.fan_game_holdings h
       ON h.fan_id = f.fan_id AND h.game_id = $1
     WHERE f.do_not_call = FALSE
       AND f.phone_e164 IS NOT NULL
       AND f.assigned_rep_id IS NOT NULL
       AND ($2::text IS NULL OR f.assigned_rep_id = $2)
       AND ($3::text IS NULL OR r.team = $3)
       AND (
         $4::boolean = TRUE
         OR COALESCE(h.has_active_seats, FALSE) = FALSE
       )`,
    [game.gameId, repFilterParam, teamFilterParam, isSthAddonMode],
  );

  const scoredEntries: ScoredFanEntry[] = candidateRows.map((row) => {
    const fan = mapCandidateRowToScoringInput(row);
    const result = scoreFanForGame(fan, game, {
      asOfDate: freshness.asOfDate,
      mode,
    });
    return { fan, result };
  });

  // Compute chip counts across the full eligible scope BEFORE chip/search/pagination.
  const chipCounts = computeChipCounts(scoredEntries);

  const filtered = scoredEntries.filter(
    ({ fan, result }) =>
      matchesFilterChip(fan, chip, result.daysSinceLastCrmActivity) &&
      matchesSearchQuery(fan, search),
  );

  filtered.sort(compareScoredFans);

  const total = filtered.length;
  const pageEntries = filtered.slice(offset, offset + limit);
  const pageFanIds = pageEntries.map((e) => e.fan.fanId);
  const latestOutcomesByFan = await getLatestOutcomesForGame(game.gameId, pageFanIds);
  const pageItems = pageEntries.map((entry) => ({
    ...toCallListItem(entry),
    latestOutcome: latestOutcomesByFan.get(entry.fan.fanId) ?? null,
  }));

  return {
    freshness,
    game,
    rep,
    mode,
    activeChip: chip,
    chipCounts,
    total,
    limit,
    offset,
    items: pageItems,
  };
}
