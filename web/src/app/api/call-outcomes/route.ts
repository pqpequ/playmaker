import { NextRequest, NextResponse } from "next/server";
import { UUID_REGEX, validateCallOutcomeInput } from "@/lib/call-outcomes";
import {
  ApiRouteError,
  createCallOutcome,
  getFreshness,
  listCallOutcomes,
  toApiError,
} from "@/lib/queries";
import type {
  ApiErrorResponse,
  CallOutcomeRecord,
  CallOutcomesResponse,
} from "@/types/api";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

export async function GET(
  request: NextRequest,
): Promise<NextResponse<CallOutcomesResponse | ApiErrorResponse>> {
  try {
    const params = request.nextUrl.searchParams;
    const fanIdRaw = params.get("fanId")?.trim() ?? "";
    const gameIdRaw = params.get("gameId")?.trim() ?? "";

    const fanId = fanIdRaw === "" ? null : fanIdRaw;
    const gameId = gameIdRaw === "" ? null : gameIdRaw;

    if (!fanId && !gameId) {
      throw new ApiRouteError(
        400,
        "INVALID_PARAMETER",
        "At least one of fanId or gameId must be provided.",
      );
    }

    if (fanId && !UUID_REGEX.test(fanId)) {
      throw new ApiRouteError(
        400,
        "INVALID_PARAMETER",
        "fanId must be a valid UUID.",
      );
    }

    const data = await listCallOutcomes({ fanId, gameId });
    return NextResponse.json(data, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const { status, body } = toApiError(err);
    return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
  }
}

export async function POST(
  request: NextRequest,
): Promise<NextResponse<{ outcome: CallOutcomeRecord } | ApiErrorResponse>> {
  try {
    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      throw new ApiRouteError(
        400,
        "INVALID_JSON",
        "Request body must be valid JSON.",
      );
    }

    const freshness = await getFreshness();
    const asOfDate = freshness?.asOfDate ?? new Date().toISOString().slice(0, 10);

    const validation = validateCallOutcomeInput(rawBody, asOfDate);
    if (!validation.ok) {
      throw new ApiRouteError(400, "INVALID_PARAMETER", validation.message);
    }

    const data = await createCallOutcome(validation.value);
    return NextResponse.json(data, { status: 201, headers: NO_STORE_HEADERS });
  } catch (err) {
    const { status, body } = toApiError(err);
    return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
  }
}
