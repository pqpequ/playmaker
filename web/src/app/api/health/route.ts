import { NextResponse } from "next/server";
import { getHealth } from "@/lib/queries";
import type { HealthResponse } from "@/types/api";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

export async function GET(): Promise<NextResponse<HealthResponse>> {
  const { statusCode, body } = await getHealth();
  return NextResponse.json(body, {
    status: statusCode,
    headers: NO_STORE_HEADERS,
  });
}
