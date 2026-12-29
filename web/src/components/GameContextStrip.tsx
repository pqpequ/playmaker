"use client";

import { CalendarClock } from "lucide-react";
import type { GameSummary } from "@/types/api";
import {
  formatDaysUntil,
  formatLongDate,
  formatPuckDrop,
  formatShortDate,
  formatUsd,
  getAttainmentBadgeClass,
} from "@/components/format";

interface GameContextStripProps {
  game: GameSummary;
  callableTotal: number | null;
  scopeLabel: string | null;
}

export function GameContextStrip({
  game,
  callableTotal,
  scopeLabel,
}: GameContextStripProps) {
  const attainmentClass = getAttainmentBadgeClass(game.revenueAttainmentPct);

  return (
    <section
      aria-label="Selected game summary"
      className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
    >
      <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
        {/* Game Identity */}
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg font-bold tracking-tight text-slate-900">
              vs. {game.opponent}
            </h1>
            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600 tabular-nums">
              {game.gameId}
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${attainmentClass}`}
            >
              {game.revenueAttainmentPct.toFixed(1)}% of rev plan
            </span>
            {game.wasRescheduled && (
              <span
                title={
                  game.originalGameDate
                    ? `Originally scheduled for ${formatLongDate(game.originalGameDate)}`
                    : "Rescheduled game"
                }
                className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900 ring-1 ring-inset ring-amber-500/30"
              >
                <CalendarClock className="h-3.5 w-3.5 text-amber-700" />
                Rescheduled
                {game.originalGameDate
                  ? ` from ${formatShortDate(game.originalGameDate)}`
                  : ""}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-600 tabular-nums">
            {game.dayName}, {formatLongDate(game.gameDate)} ·{" "}
            {formatPuckDrop(game.puckDropLocal)} ET ·{" "}
            <span className="font-semibold text-slate-800">
              {formatDaysUntil(game.daysUntilGame)}
            </span>
            {game.daysUntilGame > 1 && " until puck drop"}
          </p>
        </div>

        {/* 4 Tabular KPI Blocks */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:gap-6">
          <div className="border-l-2 border-slate-200 pl-3">
            <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
              Paid Seats vs. Plan
            </div>
            <div className="mt-0.5 text-sm font-bold text-slate-900 tabular-nums">
              {game.paidSeatsSold.toLocaleString()}{" "}
              <span className="font-normal text-slate-400">
                / {game.ticketsPlan.toLocaleString()}
              </span>
            </div>
            <div className="text-[11px] text-slate-500 tabular-nums">
              {game.compSeatsIssued.toLocaleString()} comp seats issued
            </div>
          </div>

          <div className="border-l-2 border-slate-200 pl-3">
            <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
              Revenue vs. Plan
            </div>
            <div className="mt-0.5 text-sm font-bold text-slate-900 tabular-nums">
              {formatUsd(game.netRevenueUsd)}{" "}
              <span className="font-normal text-slate-400">
                / {formatUsd(game.revenuePlanUsd)}
              </span>
            </div>
            <div className="text-[11px] text-slate-500 tabular-nums">
              {game.capacityUtilizationPct.toFixed(1)}% arena capacity
            </div>
          </div>

          <div className="border-l-2 border-slate-200 pl-3">
            <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
              Revenue Gap
            </div>
            <div
              className={`mt-0.5 text-sm font-bold tabular-nums ${
                game.revenueGapUsd > 0 ? "text-rose-700" : "text-emerald-700"
              }`}
            >
              {game.revenueGapUsd > 0
                ? `-${formatUsd(game.revenueGapUsd)}`
                : `+${formatUsd(Math.abs(game.revenueGapUsd))}`}
            </div>
            <div className="text-[11px] text-slate-500 tabular-nums">
              +{game.recent7dPaidSeats.toLocaleString()} seats (7d)
            </div>
          </div>

          <div className="border-l-2 border-sky-500/70 pl-3">
            <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
              Callable Queue
            </div>
            <div className="mt-0.5 text-sm font-bold text-slate-900 tabular-nums">
              {callableTotal !== null ? callableTotal.toLocaleString() : "—"}{" "}
              <span className="text-xs font-normal text-slate-500">fans</span>
            </div>
            <div className="truncate text-[11px] text-slate-500">
              {scopeLabel ?? "Loading scope…"}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
