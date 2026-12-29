"use client";

import { Fragment } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CalendarClock,
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import type {
  GameSectionPacingRow,
  PacingGameRow as PacingGameData,
} from "@/types/api";
import {
  formatDaysUntil,
  formatLongDate,
  formatPuckDrop,
  formatShortDate,
  formatUsd,
  getAttainmentBadgeClass,
} from "@/components/format";

const SECTION_ORDER: ReadonlyArray<GameSectionPacingRow["section"]> = [
  "Club",
  "Lower Bowl",
  "Upper Bowl",
];

function getProgressBarColor(pct: number): string {
  if (pct < 50) return "bg-rose-500";
  if (pct < 65) return "bg-amber-500";
  return "bg-emerald-500";
}

interface PacingGameRowProps {
  game: PacingGameData;
  isExpanded: boolean;
  onToggleExpand: () => void;
}

export function PacingGameRow({
  game,
  isExpanded,
  onToggleExpand,
}: PacingGameRowProps) {
  const isFinal = game.status === "final";
  const pct = game.revenueAttainmentPct;
  const barWidth = Math.min(100, Math.max(0, pct));

  const orderedSections = [...game.sections].sort(
    (a, b) =>
      SECTION_ORDER.indexOf(a.section) - SECTION_ORDER.indexOf(b.section)
  );

  return (
    <Fragment>
      <tr
        className={`transition-colors ${
          isFinal
            ? "bg-slate-50/60 text-slate-600 hover:bg-slate-100/60"
            : isExpanded
              ? "bg-sky-50/40"
              : "hover:bg-slate-50/90"
        }`}
      >
        {/* Expand chevron */}
        <td className="py-3.5 pl-3 pr-1 align-middle">
          <button
            type="button"
            onClick={onToggleExpand}
            aria-expanded={isExpanded}
            aria-label={`${isExpanded ? "Collapse" : "Expand"} section breakdown for ${game.gameId} vs. ${game.opponent}`}
            className="flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition hover:bg-slate-200/70 hover:text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-500/40"
          >
            {isExpanded ? (
              <ChevronDown className="h-4 w-4 text-[#0b2545]" />
            ) : (
              <ChevronRight className="h-4 w-4" />
            )}
          </button>
        </td>

        {/* Date & Puck Drop */}
        <td className="px-3 py-3.5 align-middle tabular-nums">
          <div className="font-semibold text-slate-900">
            {game.dayName}, {formatShortDate(game.gameDate)}
          </div>
          <div className="text-[11px] text-slate-500">
            {formatPuckDrop(game.puckDropLocal)} ET · {game.gameId}
          </div>
        </td>

        {/* Opponent & Badges */}
        <td className="px-3 py-3.5 align-middle">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-slate-900">
              vs. {game.opponent}
            </span>
            {isFinal && (
              <span className="rounded-full bg-slate-200/80 px-2 py-0.25 text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                Final
              </span>
            )}
            {game.wasRescheduled && (
              <span
                title={
                  game.originalGameDate
                    ? `Rescheduled from ${formatLongDate(game.originalGameDate)}`
                    : "Rescheduled game"
                }
                className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.25 text-[11px] font-semibold text-amber-900 ring-1 ring-inset ring-amber-500/30"
              >
                <CalendarClock className="h-3 w-3 shrink-0 text-amber-700" />
                Rescheduled
                {game.originalGameDate
                  ? ` from ${formatShortDate(game.originalGameDate)}`
                  : ""}
              </span>
            )}
          </div>
        </td>

        {/* Days Out */}
        <td className="px-3 py-3.5 align-middle text-xs tabular-nums">
          <span
            className={`font-medium ${
              !isFinal && game.daysUntilGame <= 14
                ? "font-semibold text-amber-800"
                : "text-slate-600"
            }`}
          >
            {formatDaysUntil(game.daysUntilGame)}
          </span>
        </td>

        {/* Paid Seats vs. Plan + Comp note */}
        <td className="px-3 py-3.5 text-right align-middle tabular-nums">
          <div className="font-semibold text-slate-900">
            {game.paidSeatsSold.toLocaleString()}
            <span className="font-normal text-slate-400">
              {" "}
              / {game.ticketsPlan.toLocaleString()}
            </span>
          </div>
          <div className="text-[11px] text-slate-500">
            {game.compSeatsIssued.toLocaleString()} comp ·{" "}
            {game.capacityUtilizationPct.toFixed(0)}% cap
          </div>
        </td>

        {/* Revenue vs. Plan + Progress Bar */}
        <td className="px-3 py-3.5 align-middle tabular-nums">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-900">
              {formatUsd(game.netRevenueUsd)}
              <span className="font-normal text-slate-400">
                {" "}
                / {formatUsd(game.revenuePlanUsd)}
              </span>
            </span>
            <span
              className={`rounded-full px-1.5 py-0.25 text-[11px] font-semibold ${getAttainmentBadgeClass(pct)}`}
            >
              {pct.toFixed(1)}%
            </span>
          </div>
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className={`h-full rounded-full transition-all ${getProgressBarColor(pct)}`}
              style={{ width: `${barWidth}%` }}
            />
          </div>
        </td>

        {/* Revenue Gap */}
        <td className="px-3 py-3.5 text-right align-middle tabular-nums">
          <span
            className={`font-semibold ${
              game.revenueGapUsd > 0 ? "text-rose-700" : "text-emerald-700"
            }`}
          >
            {game.revenueGapUsd > 0
              ? `-${formatUsd(game.revenueGapUsd)}`
              : `+${formatUsd(Math.abs(game.revenueGapUsd))}`}
          </span>
        </td>

        {/* 7d Velocity */}
        <td className="px-3 py-3.5 text-right align-middle tabular-nums">
          <div className="text-xs font-semibold text-slate-800">
            +{game.recent7dPaidSeats.toLocaleString()} seats
          </div>
          <div className="text-[11px] text-slate-500">
            +{formatUsd(game.recent7dRevenueUsd)}
          </div>
        </td>

        {/* 1-Click Open Call List */}
        <td className="py-3.5 pl-3 pr-4 text-right align-middle">
          {isFinal ? (
            <span className="text-xs text-slate-400">Completed</span>
          ) : (
            <Link
              href={`/?gameId=${encodeURIComponent(game.gameId)}`}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#0b2545] transition hover:border-[#0b2545] hover:bg-[#0b2545] hover:text-white focus:outline-none focus:ring-2 focus:ring-sky-500/40"
            >
              <span>Open Call List</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          )}
        </td>
      </tr>

      {/* Expanded Inline Section Breakdown */}
      {isExpanded && (
        <tr className="bg-slate-50/90">
          <td colSpan={9} className="border-t border-slate-200/70 px-6 py-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
                Section Inventory &amp; Yield Breakdown — {game.gameId} vs.{" "}
                {game.opponent} ({formatShortDate(game.gameDate)})
              </span>
              <span className="text-xs text-slate-500 tabular-nums">
                Arena capacity: {game.capacity.toLocaleString()} · Tickets
                attainment: {game.ticketsAttainmentPct.toFixed(1)}%
              </span>
            </div>

            {orderedSections.length === 0 ? (
              <p className="text-xs text-slate-500">
                No section-level sales recorded yet for this game.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                {orderedSections.map((sec) => (
                  <div
                    key={sec.section}
                    className="rounded-xl border border-slate-200 bg-white p-3.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-900">
                        {sec.section}
                      </span>
                      <span className="text-xs font-semibold text-sky-700 tabular-nums">
                        {sec.avgPaidPriceUsd !== null
                          ? `${formatUsd(sec.avgPaidPriceUsd, true)} avg`
                          : "— avg"}
                      </span>
                    </div>
                    <div className="mt-2 grid grid-cols-3 gap-2 border-t border-slate-100 pt-2 text-xs tabular-nums">
                      <div>
                        <div className="text-[10px] uppercase tracking-wide text-slate-400">
                          Paid
                        </div>
                        <div className="font-semibold text-slate-900">
                          {sec.paidSeatsSold.toLocaleString()}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase tracking-wide text-slate-400">
                          Comp
                        </div>
                        <div className="font-medium text-slate-600">
                          {sec.compSeatsIssued.toLocaleString()}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-[10px] uppercase tracking-wide text-slate-400">
                          Net Rev
                        </div>
                        <div className="font-semibold text-slate-900">
                          {formatUsd(sec.netRevenueUsd)}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </td>
        </tr>
      )}
    </Fragment>
  );
}
