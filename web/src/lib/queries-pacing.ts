import { query } from "@/lib/db";
import {
  GAME_SELECT_SQL,
  mapGameRow,
  requireFreshness,
  round2,
  toNullableNumber,
  toNumber,
  type GameRow,
} from "@/lib/queries-common";
import type {
  GameSectionPacingRow,
  PacingGameRow,
  PacingResponse,
} from "@/types/api";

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
