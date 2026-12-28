import { NextRequest, NextResponse } from "next/server";
import { ApiRouteError, getCallList, toApiError } from "@/lib/queries";
import type {
  ApiErrorResponse,
  CallListResponse,
  FilterChip,
  RepTeam,
} from "@/types/api";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

const VALID_TEAMS = new Set<RepTeam>([
  "Season & Premium",
  "Group Sales",
  "Inside Sales",
]);

const VALID_CHIPS = new Set<FilterChip>([
  "all",
  "hot_clickers",
  "partial_gaps",
  "group_accounts",
  "refund_recovery",
  "overdue_touch",
]);

function parseStrictInt(raw: string | null, fallback: number, name: string): number {
  if (raw === null || raw.trim() === "") return fallback;
  if (!/^-?\d+$/.test(raw.trim())) {
    throw new ApiRouteError(
      400,
      "INVALID_PARAMETER",
      `${name} must be a valid integer.`,
    );
  }
  return Number.parseInt(raw.trim(), 10);
}

export async function GET(
  request: NextRequest,
): Promise<NextResponse<CallListResponse | ApiErrorResponse>> {
  try {
    const params = request.nextUrl.searchParams;

    const gameId = params.get("gameId")?.trim() ?? "";
    if (!gameId) {
      throw new ApiRouteError(
        400,
        "INVALID_PARAMETER",
        "gameId is required and must match a valid game.",
      );
    }

    const repIdRaw = params.get("repId")?.trim() ?? "";
    const repId = repIdRaw === "" ? "ALL" : repIdRaw;

    const teamRaw = params.get("team")?.trim() ?? "";
    let team: RepTeam | null = null;
    if (teamRaw !== "") {
      if (repId !== "ALL") {
        throw new ApiRouteError(
          400,
          "INVALID_PARAMETER",
          "team filter is only valid when repId is ALL.",
        );
      }
      if (!VALID_TEAMS.has(teamRaw as RepTeam)) {
        throw new ApiRouteError(
          400,
          "INVALID_PARAMETER",
          "team must be one of: Season & Premium, Group Sales, Inside Sales.",
        );
      }
      team = teamRaw as RepTeam;
    }

    const chipRaw = params.get("chip")?.trim() ?? "";
    const chipValue = chipRaw === "" ? "all" : chipRaw;
    if (!VALID_CHIPS.has(chipValue as FilterChip)) {
      throw new ApiRouteError(
        400,
        "INVALID_PARAMETER",
        "chip must be one of: all, hot_clickers, partial_gaps, group_accounts, refund_recovery, overdue_touch.",
      );
    }
    const chip = chipValue as FilterChip;

    const search = params.get("search")?.trim() ?? "";

    const limit = parseStrictInt(params.get("limit"), 50, "limit");
    if (limit < 1 || limit > 200) {
      throw new ApiRouteError(
        400,
        "INVALID_PARAMETER",
        "limit must be an integer between 1 and 200.",
      );
    }

    const offset = parseStrictInt(params.get("offset"), 0, "offset");
    if (offset < 0) {
      throw new ApiRouteError(
        400,
        "INVALID_PARAMETER",
        "offset must be an integer greater than or equal to 0.",
      );
    }

    const data = await getCallList({
      gameId,
      repId,
      team,
      chip,
      search,
      limit,
      offset,
    });

    return NextResponse.json(data, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const { status, body } = toApiError(err);
    return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
  }
}
