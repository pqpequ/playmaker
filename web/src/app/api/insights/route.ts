import { NextResponse } from "next/server";
import { getInsights, toApiError } from "@/lib/queries";
import type { ApiErrorResponse, InsightsResponse } from "@/types/api";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

export async function GET(): Promise<NextResponse<InsightsResponse | ApiErrorResponse>> {
  try {
    const data = await getInsights();
    return NextResponse.json(data, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    const { status, body } = toApiError(err);
    return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
  }
}
