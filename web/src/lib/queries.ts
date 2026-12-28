import { randomUUID } from "node:crypto";
import type { ValidatedCallOutcomeInput } from "@/lib/call-outcomes";
import { pingDb, query } from "@/lib/db";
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
  ApiErrorResponse,
  CallListMode,
  CallListResponse,
  CallOutcomeRecord,
  CallOutcomeStatus,
  CallOutcomesResponse,
  CrmStage,
  DataFreshness,
  FanBaseSummary,
  FanDetailResponse,
  FanEmailEventRow,
  FanHoldingRow,
  FilterChip,
  GameSectionPacingRow,
  GameSummary,
  GamesResponse,
  HealthResponse,
  InsightsResponse,
  LeadershipFanPreview,
  PacingGameRow,
  PacingResponse,
  RepSummary,
  RepTeam,
  RepWorkloadRow,
  RepsResponse,
  TeamCoverageRow,
} from "@/types/api";

export class ApiRouteError extends Error {
  readonly status: 400 | 404 | 500 | 503;
  readonly code: string;

  constructor(status: 400 | 404 | 500 | 503, code: string, message: string) {
    super(message);
    this.name = "ApiRouteError";
    this.status = status;
    this.code = code;
  }
}

const DB_UNAVAILABLE_CODES = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
  "ENOENT",
  "08001",
  "08006",
  "57P01",
  "57P03",
]);

export function toApiError(err: unknown): {
  status: 400 | 404 | 500 | 503;
  body: ApiErrorResponse;
} {
  if (err instanceof ApiRouteError) {
    return {
      status: err.status,
      body: { error: { code: err.code, message: err.message } },
    };
  }

  const code =
    typeof err === "object" && err !== null && "code" in err && typeof err.code === "string"
      ? err.code
      : null;

  if (code && DB_UNAVAILABLE_CODES.has(code)) {
    return {
      status: 503,
      body: {
        error: {
          code: "DATABASE_UNAVAILABLE",
          message: "Database is temporarily unavailable.",
        },
      },
    };
  }

  console.error("[playmaker-api] Unexpected error:", err);
  return {
    status: 500,
    body: {
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected server error occurred.",
      },
    },
  };
}

export function getFreshnessSlaHours(): number {
  const raw = process.env.FRESHNESS_SLA_HOURS;
  if (raw === undefined || raw.trim() === "") {
    return 26;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return 26;
  }
  return parsed;
}

function toIsoString(val: Date | string | null): string | null {
  if (val === null || val === undefined) return null;
  if (val instanceof Date) return val.toISOString();
  const parsed = new Date(val);
  return Number.isNaN(parsed.getTime()) ? String(val) : parsed.toISOString();
}

function toNumber(val: string | number | null | undefined): number {
  if (val === null || val === undefined) return 0;
  const n = typeof val === "number" ? val : Number(val);
  return Number.isFinite(n) ? n : 0;
}

function toNullableNumber(val: string | number | null | undefined): number | null {
  if (val === null || val === undefined) return null;
  const n = typeof val === "number" ? val : Number(val);
  return Number.isFinite(n) ? n : null;
}

function computeIsStale(lastSuccessAtIso: string, slaHours: number): boolean {
  if (slaHours <= 0) return false;
  const lastSuccessMs = Date.parse(lastSuccessAtIso);
  if (Number.isNaN(lastSuccessMs)) return true;
  return Date.now() - lastSuccessMs > slaHours * 3_600_000;
}

interface FreshnessRow {
  last_success_at: Date | string;
  data_through_date: string;
  as_of_date: string;
  corrections_applied: number | string;
  corrections_summary: string | null;
}

export async function getFreshness(): Promise<DataFreshness | null> {
  const rows = await query<FreshnessRow>(
    `SELECT
       last_success_at,
       TO_CHAR(data_through_date, 'YYYY-MM-DD') AS data_through_date,
       TO_CHAR(as_of_date, 'YYYY-MM-DD') AS as_of_date,
       corrections_applied,
       corrections_summary
     FROM mart.data_freshness
     WHERE id = 1`,
  );

  const row = rows[0];
  if (!row) return null;

  const lastSuccessAt = toIsoString(row.last_success_at);
  if (!lastSuccessAt) return null;

  const freshnessSlaHours = getFreshnessSlaHours();
  return {
    lastSuccessAt,
    dataThroughDate: row.data_through_date,
    asOfDate: row.as_of_date,
    correctionsApplied: toNumber(row.corrections_applied),
    correctionsSummary: row.corrections_summary,
    isStale: computeIsStale(lastSuccessAt, freshnessSlaHours),
    freshnessSlaHours,
  };
}

async function requireFreshness(): Promise<DataFreshness> {
  const freshness = await getFreshness();
  if (!freshness) {
    throw new ApiRouteError(
      503,
      "DATA_NOT_READY",
      "Data freshness metadata is unavailable. Run the ETL pipeline first.",
    );
  }
  return freshness;
}

export async function getHealth(): Promise<{ statusCode: 200 | 503; body: HealthResponse }> {
  const freshnessSlaHours = getFreshnessSlaHours();

  const dbOk = await pingDb();
  if (!dbOk) {
    return {
      statusCode: 503,
      body: {
        status: "unhealthy",
        db: "error",
        lastSuccessAt: null,
        dataThroughDate: null,
        asOfDate: null,
        correctionsApplied: 0,
        correctionsSummary: null,
        freshnessSlaHours,
      },
    };
  }

  try {
    const freshness = await getFreshness();
    if (!freshness) {
      return {
        statusCode: 503,
        body: {
          status: "unhealthy",
          db: "ok",
          lastSuccessAt: null,
          dataThroughDate: null,
          asOfDate: null,
          correctionsApplied: 0,
          correctionsSummary: null,
          freshnessSlaHours,
        },
      };
    }

    if (freshness.isStale) {
      return {
        statusCode: 503,
        body: {
          status: "stale",
          db: "ok",
          lastSuccessAt: freshness.lastSuccessAt,
          dataThroughDate: freshness.dataThroughDate,
          asOfDate: freshness.asOfDate,
          correctionsApplied: freshness.correctionsApplied,
          correctionsSummary: freshness.correctionsSummary,
          freshnessSlaHours: freshness.freshnessSlaHours,
        },
      };
    }

    return {
      statusCode: 200,
      body: {
        status: "ok",
        db: "ok",
        lastSuccessAt: freshness.lastSuccessAt,
        dataThroughDate: freshness.dataThroughDate,
        asOfDate: freshness.asOfDate,
        correctionsApplied: freshness.correctionsApplied,
        correctionsSummary: freshness.correctionsSummary,
        freshnessSlaHours: freshness.freshnessSlaHours,
      },
    };
  } catch {
    return {
      statusCode: 503,
      body: {
        status: "unhealthy",
        db: "error",
        lastSuccessAt: null,
        dataThroughDate: null,
        asOfDate: null,
        correctionsApplied: 0,
        correctionsSummary: null,
        freshnessSlaHours,
      },
    };
  }
}

interface GameRow {
  game_id: string;
  game_date: string;
  puck_drop_local: string;
  day_name: string;
  is_weekend: boolean;
  opponent: string;
  status: "final" | "scheduled";
  capacity: number | string;
  was_rescheduled: boolean;
  original_game_date: string | null;
  days_until_game: number | string;
  paid_seats_sold: number | string;
  comp_seats_issued: number | string;
  total_net_seats: number | string;
  tickets_plan: number | string;
  tickets_gap: number | string;
  tickets_attainment_pct: number | string;
  net_revenue_usd: number | string;
  revenue_plan_usd: number | string;
  revenue_gap_usd: number | string;
  revenue_attainment_pct: number | string;
  capacity_utilization_pct: number | string;
  recent_7d_paid_seats: number | string;
  recent_7d_revenue_usd: number | string;
}

const GAME_SELECT_SQL = `
  SELECT
    g.game_id,
    TO_CHAR(g.game_date, 'YYYY-MM-DD') AS game_date,
    TO_CHAR(g.puck_drop_local, 'HH24:MI') AS puck_drop_local,
    g.day_name,
    g.is_weekend,
    g.opponent,
    g.status,
    g.capacity,
    g.was_rescheduled,
    TO_CHAR(g.original_game_date, 'YYYY-MM-DD') AS original_game_date,
    gp.days_until_game,
    gp.paid_seats_sold,
    gp.comp_seats_issued,
    gp.total_net_seats,
    gp.tickets_plan,
    gp.tickets_gap,
    gp.tickets_attainment_pct,
    gp.net_revenue_usd,
    gp.revenue_plan_usd,
    gp.revenue_gap_usd,
    gp.revenue_attainment_pct,
    gp.capacity_utilization_pct,
    gp.recent_7d_paid_seats,
    gp.recent_7d_revenue_usd
  FROM core.dim_game g
  JOIN mart.game_pacing gp ON gp.game_id = g.game_id
`;

function mapGameRow(row: GameRow): GameSummary {
  return {
    gameId: row.game_id,
    gameDate: row.game_date,
    puckDropLocal: row.puck_drop_local,
    dayName: row.day_name,
    isWeekend: Boolean(row.is_weekend),
    opponent: row.opponent,
    status: row.status,
    capacity: toNumber(row.capacity),
    wasRescheduled: Boolean(row.was_rescheduled),
    originalGameDate: row.original_game_date,
    daysUntilGame: toNumber(row.days_until_game),
    paidSeatsSold: toNumber(row.paid_seats_sold),
    compSeatsIssued: toNumber(row.comp_seats_issued),
    totalNetSeats: toNumber(row.total_net_seats),
    ticketsPlan: toNumber(row.tickets_plan),
    ticketsGap: toNumber(row.tickets_gap),
    ticketsAttainmentPct: toNumber(row.tickets_attainment_pct),
    netRevenueUsd: toNumber(row.net_revenue_usd),
    revenuePlanUsd: toNumber(row.revenue_plan_usd),
    revenueGapUsd: toNumber(row.revenue_gap_usd),
    revenueAttainmentPct: toNumber(row.revenue_attainment_pct),
    capacityUtilizationPct: toNumber(row.capacity_utilization_pct),
    recent7dPaidSeats: toNumber(row.recent_7d_paid_seats),
    recent7dRevenueUsd: toNumber(row.recent_7d_revenue_usd),
  };
}

export async function getGameById(gameId: string): Promise<GameSummary | null> {
  const rows = await query<GameRow>(`${GAME_SELECT_SQL} WHERE g.game_id = $1`, [gameId]);
  const row = rows[0];
  return row ? mapGameRow(row) : null;
}

export async function getGames(): Promise<GamesResponse> {
  const [freshness, rows] = await Promise.all([
    requireFreshness(),
    query<GameRow>(`${GAME_SELECT_SQL} ORDER BY g.game_date ASC, g.game_id ASC`),
  ]);

  const upcomingGames: GameSummary[] = [];
  const finalGamesAsc: GameSummary[] = [];

  for (const row of rows) {
    const mapped = mapGameRow(row);
    if (mapped.status === "scheduled") {
      upcomingGames.push(mapped);
    } else {
      finalGamesAsc.push(mapped);
    }
  }

  return {
    freshness,
    upcomingGames,
    finalGames: finalGamesAsc.reverse(),
  };
}

interface RepRow {
  rep_id: string;
  name: string;
  team: RepTeam;
  total_assigned_fans: number | string;
  callable_fans: number | string;
}

function mapRepRow(row: RepRow): RepSummary {
  return {
    repId: row.rep_id,
    name: row.name,
    team: row.team,
    totalAssignedFans: toNumber(row.total_assigned_fans),
    callableFans: toNumber(row.callable_fans),
  };
}

export async function getReps(): Promise<RepsResponse> {
  const rows = await query<RepRow>(
    `SELECT
       r.rep_id,
       r.name,
       r.team,
       COUNT(f.fan_id)::int AS total_assigned_fans,
       COUNT(f.fan_id) FILTER (WHERE f360.is_callable)::int AS callable_fans
     FROM core.dim_rep r
     LEFT JOIN core.dim_fan f ON f.assigned_rep_id = r.rep_id
     LEFT JOIN mart.fan_360 f360 ON f360.fan_id = f.fan_id
     GROUP BY r.rep_id, r.name, r.team
     ORDER BY r.team ASC, r.name ASC`,
  );

  return { reps: rows.map(mapRepRow) };
}

export async function getRepById(repId: string): Promise<RepSummary | null> {
  const rows = await query<RepRow>(
    `SELECT
       r.rep_id,
       r.name,
       r.team,
       COUNT(f.fan_id)::int AS total_assigned_fans,
       COUNT(f.fan_id) FILTER (WHERE f360.is_callable)::int AS callable_fans
     FROM core.dim_rep r
     LEFT JOIN core.dim_fan f ON f.assigned_rep_id = r.rep_id
     LEFT JOIN mart.fan_360 f360 ON f360.fan_id = f.fan_id
     WHERE r.rep_id = $1
     GROUP BY r.rep_id, r.name, r.team`,
    [repId],
  );
  const row = rows[0];
  return row ? mapRepRow(row) : null;
}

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
    getRecentOutcomesForFan(fanId, 25),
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

export type PacingSortKey = "date" | "gap" | "attainment";

export interface PacingQueryParams {
  sort: PacingSortKey;
  includeFinal: boolean;
}

interface GameSectionPacingDbRow {
  game_id: string;
  section: "Club" | "Lower Bowl" | "Upper Bowl";
  paid_seats_sold: number | string;
  comp_seats_issued: number | string;
  total_net_seats: number | string;
  net_revenue_usd: number | string;
  avg_paid_price_usd: number | string | null;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export async function getPacing(params: PacingQueryParams): Promise<PacingResponse> {
  const { sort, includeFinal } = params;

  const [freshness, gameRows, sectionRows] = await Promise.all([
    requireFreshness(),
    query<GameRow>(`${GAME_SELECT_SQL} ORDER BY g.game_date ASC, g.game_id ASC`),
    query<GameSectionPacingDbRow>(
      `SELECT
         game_id,
         section,
         paid_seats_sold,
         comp_seats_issued,
         total_net_seats,
         net_revenue_usd,
         avg_paid_price_usd
       FROM mart.game_section_pacing
       ORDER BY
         game_id ASC,
         CASE section
           WHEN 'Club' THEN 1
           WHEN 'Lower Bowl' THEN 2
           WHEN 'Upper Bowl' THEN 3
           ELSE 4
         END ASC`,
    ),
  ]);

  const sectionsByGame = new Map<string, GameSectionPacingRow[]>();
  for (const row of sectionRows) {
    const list = sectionsByGame.get(row.game_id) ?? [];
    list.push({
      section: row.section,
      paidSeatsSold: toNumber(row.paid_seats_sold),
      compSeatsIssued: toNumber(row.comp_seats_issued),
      totalNetSeats: toNumber(row.total_net_seats),
      netRevenueUsd: toNumber(row.net_revenue_usd),
      avgPaidPriceUsd: toNullableNumber(row.avg_paid_price_usd),
    });
    sectionsByGame.set(row.game_id, list);
  }

  const allGames = gameRows.map(mapGameRow);
  const scheduledGames = allGames.filter((g) => g.status === "scheduled");

  let totalPaidSeatsSold = 0;
  let totalCompSeatsIssued = 0;
  let totalTicketsPlan = 0;
  let totalTicketsGap = 0;
  let totalNetRevenueUsd = 0;
  let totalRevenuePlanUsd = 0;
  let totalRevenueGapUsd = 0;
  let gamesUnder55PctCount = 0;
  let recent7dRevenueUsd = 0;

  for (const g of scheduledGames) {
    totalPaidSeatsSold += g.paidSeatsSold;
    totalCompSeatsIssued += g.compSeatsIssued;
    totalTicketsPlan += g.ticketsPlan;
    totalTicketsGap += g.ticketsGap;
    totalNetRevenueUsd += g.netRevenueUsd;
    totalRevenuePlanUsd += g.revenuePlanUsd;
    totalRevenueGapUsd += g.revenueGapUsd;
    if (g.revenueAttainmentPct < 55) {
      gamesUnder55PctCount += 1;
    }
    recent7dRevenueUsd += g.recent7dRevenueUsd;
  }

  const roundedNetRevenue = round2(totalNetRevenueUsd);
  const roundedRevenuePlan = round2(totalRevenuePlanUsd);
  const roundedRevenueGap = round2(totalRevenueGapUsd);
  const overallRevenueAttainmentPct =
    roundedRevenuePlan > 0 ? round2((roundedNetRevenue * 100) / roundedRevenuePlan) : 0;

  const targetGames = includeFinal ? allGames : scheduledGames;
  const games: PacingGameRow[] = targetGames.map((g) => ({
    ...g,
    sections: sectionsByGame.get(g.gameId) ?? [],
  }));

  games.sort((a, b) => {
    if (sort === "gap") {
      if (b.revenueGapUsd !== a.revenueGapUsd) return b.revenueGapUsd - a.revenueGapUsd;
    } else if (sort === "attainment") {
      if (a.revenueAttainmentPct !== b.revenueAttainmentPct) {
        return a.revenueAttainmentPct - b.revenueAttainmentPct;
      }
    }
    if (a.gameDate !== b.gameDate) return a.gameDate < b.gameDate ? -1 : 1;
    return a.gameId < b.gameId ? -1 : a.gameId > b.gameId ? 1 : 0;
  });

  return {
    freshness,
    summary: {
      remainingGamesCount: scheduledGames.length,
      totalPaidSeatsSold,
      totalCompSeatsIssued,
      totalTicketsPlan,
      totalTicketsGap,
      totalNetRevenueUsd: roundedNetRevenue,
      totalRevenuePlanUsd: roundedRevenuePlan,
      totalRevenueGapUsd: roundedRevenueGap,
      overallRevenueAttainmentPct,
      gamesUnder55PctCount,
      recent7dRevenueUsd: round2(recent7dRevenueUsd),
    },
    games,
  };
}

interface CallOutcomeDbRow {
  outcome_id: string;
  fan_id: string;
  game_id: string;
  rep_id: string | null;
  rep_name: string | null;
  status: CallOutcomeStatus;
  notes: string | null;
  snooze_until: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

function mapCallOutcomeRow(row: CallOutcomeDbRow): CallOutcomeRecord {
  return {
    outcomeId: row.outcome_id,
    fanId: row.fan_id,
    gameId: row.game_id,
    repId: row.rep_id,
    repName: row.rep_name,
    status: row.status,
    notes: row.notes,
    snoozeUntil: row.snooze_until,
    createdAt: toIsoString(row.created_at) ?? "",
    updatedAt: toIsoString(row.updated_at) ?? "",
  };
}

function isUndefinedTableError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    err.code === "42P01"
  );
}

async function getLatestOutcomesForGame(
  gameId: string,
  fanIds: readonly string[],
): Promise<Map<string, CallOutcomeRecord>> {
  const result = new Map<string, CallOutcomeRecord>();
  if (fanIds.length === 0) return result;

  try {
    const rows = await query<CallOutcomeDbRow>(
      `SELECT DISTINCT ON (o.fan_id)
         o.outcome_id,
         o.fan_id,
         o.game_id,
         o.rep_id,
         r.name AS rep_name,
         o.status,
         o.notes,
         TO_CHAR(o.snooze_until, 'YYYY-MM-DD') AS snooze_until,
         o.created_at,
         o.updated_at
       FROM app.call_outcomes o
       LEFT JOIN core.dim_rep r ON r.rep_id = o.rep_id
       WHERE o.game_id = $1
         AND o.fan_id = ANY($2::uuid[])
       ORDER BY o.fan_id ASC, o.created_at DESC, o.outcome_id DESC`,
      [gameId, fanIds],
    );

    for (const row of rows) {
      result.set(row.fan_id, mapCallOutcomeRow(row));
    }
  } catch (err) {
    if (!isUndefinedTableError(err)) throw err;
  }

  return result;
}

async function getRecentOutcomesForFan(
  fanId: string,
  limit: number,
): Promise<CallOutcomeRecord[]> {
  try {
    const rows = await query<CallOutcomeDbRow>(
      `SELECT
         o.outcome_id,
         o.fan_id,
         o.game_id,
         o.rep_id,
         r.name AS rep_name,
         o.status,
         o.notes,
         TO_CHAR(o.snooze_until, 'YYYY-MM-DD') AS snooze_until,
         o.created_at,
         o.updated_at
       FROM app.call_outcomes o
       LEFT JOIN core.dim_rep r ON r.rep_id = o.rep_id
       WHERE o.fan_id = $1::uuid
       ORDER BY o.created_at DESC, o.outcome_id DESC
       LIMIT $2`,
      [fanId, limit],
    );
    return rows.map(mapCallOutcomeRow);
  } catch (err) {
    if (isUndefinedTableError(err)) return [];
    throw err;
  }
}

export interface ListCallOutcomesParams {
  fanId: string | null;
  gameId: string | null;
}

export async function listCallOutcomes(
  params: ListCallOutcomesParams,
): Promise<CallOutcomesResponse> {
  const { fanId, gameId } = params;
  const rows = await query<CallOutcomeDbRow>(
    `SELECT
       o.outcome_id,
       o.fan_id,
       o.game_id,
       o.rep_id,
       r.name AS rep_name,
       o.status,
       o.notes,
       TO_CHAR(o.snooze_until, 'YYYY-MM-DD') AS snooze_until,
       o.created_at,
       o.updated_at
     FROM app.call_outcomes o
     LEFT JOIN core.dim_rep r ON r.rep_id = o.rep_id
     WHERE ($1::uuid IS NULL OR o.fan_id = $1::uuid)
       AND ($2::text IS NULL OR o.game_id = $2)
     ORDER BY o.created_at DESC, o.outcome_id DESC
     LIMIT 100`,
    [fanId, gameId],
  );

  return { outcomes: rows.map(mapCallOutcomeRow) };
}

interface InsertedCallOutcomeRow {
  outcome_id: string;
  fan_id: string;
  game_id: string;
  rep_id: string | null;
  status: CallOutcomeStatus;
  notes: string | null;
  snooze_until: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

export async function createCallOutcome(
  input: ValidatedCallOutcomeInput,
): Promise<{ outcome: CallOutcomeRecord }> {
  const outcomeId = randomUUID();

  const [insertedRows, repNameRows] = await Promise.all([
    query<InsertedCallOutcomeRow>(
      `INSERT INTO app.call_outcomes (
         outcome_id,
         fan_id,
         game_id,
         rep_id,
         status,
         notes,
         snooze_until,
         created_at,
         updated_at
       )
       VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7::date, NOW(), NOW())
       RETURNING
         outcome_id,
         fan_id,
         game_id,
         rep_id,
         status,
         notes,
         TO_CHAR(snooze_until, 'YYYY-MM-DD') AS snooze_until,
         created_at,
         updated_at`,
      [
        outcomeId,
        input.fanId,
        input.gameId,
        input.repId,
        input.status,
        input.notes,
        input.snoozeUntil,
      ],
    ),
    input.repId
      ? query<{ name: string }>(
          `SELECT name FROM core.dim_rep WHERE rep_id = $1`,
          [input.repId],
        )
      : Promise.resolve([]),
  ]);

  const inserted = insertedRows[0];
  if (!inserted) {
    throw new ApiRouteError(500, "INTERNAL_ERROR", "Failed to create call outcome.");
  }

  const repName = repNameRows[0]?.name ?? null;
  return {
    outcome: mapCallOutcomeRow({
      ...inserted,
      rep_name: repName,
    }),
  };
}
