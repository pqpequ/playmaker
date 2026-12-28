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
  CrmStage,
  DataFreshness,
  FanDetailResponse,
  FanEmailEventRow,
  FanHoldingRow,
  FilterChip,
  GameSummary,
  GamesResponse,
  HealthResponse,
  RepSummary,
  RepTeam,
  RepsResponse,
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
  const pageItems = filtered.slice(offset, offset + limit).map(toCallListItem);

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

  const [holdingRows, emailRows, targetGame, freshness] = await Promise.all([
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
  };
}
