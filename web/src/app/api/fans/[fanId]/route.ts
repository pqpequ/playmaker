import { NextRequest, NextResponse } from "next/server";
import { ApiRouteError, getFanDetail, toApiError } from "@/lib/queries";
import type { ApiErrorResponse, FanDetailResponse } from "@/types/api";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ fanId: string }> },
): Promise<NextResponse<FanDetailResponse | ApiErrorResponse>> {
  try {
    const { fanId } = await context.params;
    const trimmedFanId = fanId?.trim() ?? "";

    if (!UUID_REGEX.test(trimmedFanId)) {
      throw new ApiRouteError(
        400,
        "INVALID_PARAMETER",
        "fanId must be a valid UUID.",
      );
    }

    const gameId = request.nextUrl.searchParams.get("gameId")?.trim() || null;
    const data = await getFanDetail(trimmedFanId, gameId);

    return NextResponse.json(data, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const { status, body } = toApiError(err);
    return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
  }
}
