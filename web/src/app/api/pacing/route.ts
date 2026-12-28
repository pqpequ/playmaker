import { NextRequest, NextResponse } from "next/server";
import {
  ApiRouteError,
  getPacing,
  toApiError,
  type PacingSortKey,
} from "@/lib/queries";
import type { ApiErrorResponse, PacingResponse } from "@/types/api";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;
const VALID_SORTS = new Set<PacingSortKey>(["date", "gap", "attainment"]);

export async function GET(
  request: NextRequest,
): Promise<NextResponse<PacingResponse | ApiErrorResponse>> {
  try {
    const params = request.nextUrl.searchParams;

    const sortRaw = params.get("sort")?.trim() ?? "";
    const sortValue = sortRaw === "" ? "date" : sortRaw;
    if (!VALID_SORTS.has(sortValue as PacingSortKey)) {
      throw new ApiRouteError(
        400,
        "INVALID_PARAMETER",
        "sort must be one of: date, gap, attainment.",
      );
    }

    const includeFinalRaw = params.get("includeFinal")?.trim().toLowerCase() ?? "";
    let includeFinal = false;
    if (includeFinalRaw === "true") {
      includeFinal = true;
    } else if (includeFinalRaw === "" || includeFinalRaw === "false") {
      includeFinal = false;
    } else {
      throw new ApiRouteError(
        400,
        "INVALID_PARAMETER",
        "includeFinal must be true or false.",
      );
    }

    const data = await getPacing({
      sort: sortValue as PacingSortKey,
      includeFinal,
    });

    return NextResponse.json(data, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const { status, body } = toApiError(err);
    return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
  }
}
