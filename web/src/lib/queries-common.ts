import { pingDb, query } from "@/lib/db";
import type {
  ApiErrorResponse,
  DataFreshness,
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

export function toIsoString(val: Date | string | null): string | null {
  if (val === null || val === undefined) return null;
  if (val instanceof Date) return val.toISOString();
  const parsed = new Date(val);
  return Number.isNaN(parsed.getTime()) ? String(val) : parsed.toISOString();
}

export function toNumber(val: string | number | null | undefined): number {
  if (val === null || val === undefined) return 0;
  const n = typeof val === "number" ? val : Number(val);
  return Number.isFinite(n) ? n : 0;
}

export function toNullableNumber(val: string | number | null | undefined): number | null {
  if (val === null || val === undefined) return null;
  const n = typeof val === "number" ? val : Number(val);
  return Number.isFinite(n) ? n : null;
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function isUndefinedTableError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    err.code === "42P01"
  );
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

export async function requireFreshness(): Promise<DataFreshness> {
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

export interface GameRow {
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

export const GAME_SELECT_SQL = `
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

export function mapGameRow(row: GameRow): GameSummary {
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

export interface RepRow {
  rep_id: string;
  name: string;
  team: RepTeam;
  total_assigned_fans: number | string;
  callable_fans: number | string;
}

export function mapRepRow(row: RepRow): RepSummary {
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
