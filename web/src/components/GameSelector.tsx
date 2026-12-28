"use client";

import { useEffect, useRef } from "react";
import { Calendar, CalendarClock, ChevronLeft, ChevronRight } from "lucide-react";
import type { GameSummary } from "@/types/api";
import {
  formatCompactGap,
  formatDaysUntil,
  formatLongDate,
  formatShortDate,
  getAttainmentBadgeClass,
} from "@/components/format";

interface GameSelectorProps {
  games: GameSummary[];
  selectedGameId: string | null;
  onSelectGame: (gameId: string) => void;
  loading: boolean;
}

export function GameSelector({
  games,
  selectedGameId,
  onSelectGame,
  loading,
}: GameSelectorProps) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const selectedButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (selectedButtonRef.current) {
      selectedButtonRef.current.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
        inline: "nearest",
      });
    }
  }, [selectedGameId, games.length]);

  const scrollByAmount = (delta: number) => {
    scrollerRef.current?.scrollBy({ left: delta, behavior: "smooth" });
  };

  return (
    <section
      aria-label="Upcoming home games"
      className="border-b border-slate-200 bg-white"
    >
      <div className="mx-auto max-w-[1440px] px-4 py-3 sm:px-6">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
            <Calendar className="h-3.5 w-3.5 text-sky-600" aria-hidden="true" />
            <span>
              Upcoming Home Games
              {!loading && games.length > 0 && (
                <span className="ml-1.5 font-normal text-slate-400 tabular-nums">
                  ({games.length})
                </span>
              )}
            </span>
          </div>

          {!loading && games.length > 4 && (
            <div className="hidden items-center gap-1 sm:flex">
              <button
                type="button"
                onClick={() => scrollByAmount(-420)}
                aria-label="Scroll games left"
                className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500/40"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => scrollByAmount(420)}
                aria-label="Scroll games right"
                className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500/40"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>

        {loading && games.length === 0 ? (
          <div className="flex gap-2.5 overflow-hidden pb-1">
            {Array.from({ length: 7 }).map((_, i) => (
              <div
                key={i}
                className="h-[88px] min-w-[186px] shrink-0 animate-pulse rounded-xl border border-slate-200 bg-slate-50 p-3"
              >
                <div className="flex justify-between">
                  <div className="h-3.5 w-20 rounded bg-slate-200" />
                  <div className="h-4 w-11 rounded-full bg-slate-200" />
                </div>
                <div className="mt-2.5 h-4 w-32 rounded bg-slate-200" />
                <div className="mt-2.5 flex justify-between">
                  <div className="h-3 w-14 rounded bg-slate-200" />
                  <div className="h-3 w-12 rounded bg-slate-200" />
                </div>
              </div>
            ))}
          </div>
        ) : games.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-200 px-4 py-4 text-center text-xs text-slate-500">
            No upcoming scheduled home games found.
          </div>
        ) : (
          <div
            ref={scrollerRef}
            className="flex gap-2.5 overflow-x-auto pb-1.5 pt-0.5"
          >
            {games.map((game) => {
              const isSelected = game.gameId === selectedGameId;
              const attainmentClass = getAttainmentBadgeClass(
                game.revenueAttainmentPct
              );
              const rescheduledTitle = game.originalGameDate
                ? `Rescheduled from ${formatLongDate(game.originalGameDate)}`
                : "Rescheduled game";

              return (
                <button
                  key={game.gameId}
                  ref={isSelected ? selectedButtonRef : null}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => onSelectGame(game.gameId)}
                  className={`group relative flex min-w-[192px] max-w-[216px] shrink-0 flex-col justify-between rounded-xl border p-3 text-left transition focus:outline-none focus:ring-2 focus:ring-sky-500/50 ${
                    isSelected
                      ? "border-[#0b2545] bg-sky-50/60 shadow-xs ring-1 ring-[#0b2545]"
                      : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/80"
                  }`}
                >
                  {/* Top row: Date/Day + Attainment % */}
                  <div className="flex w-full items-center justify-between gap-2">
                    <span
                      className={`text-xs font-semibold tabular-nums ${
                        isSelected ? "text-[#0b2545]" : "text-slate-700"
                      }`}
                    >
                      {game.dayName}, {formatShortDate(game.gameDate)}
                    </span>
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${attainmentClass}`}
                    >
                      {Math.round(game.revenueAttainmentPct)}%
                    </span>
                  </div>

                  {/* Middle row: Opponent */}
                  <div className="mt-1.5 truncate text-sm font-semibold text-slate-900">
                    vs. {game.opponent}
                  </div>

                  {/* Bottom row: Revenue Gap + Rescheduled / Days Out */}
                  <div className="mt-2 flex w-full items-center justify-between gap-1.5 text-xs tabular-nums">
                    <span
                      className={`font-semibold ${
                        game.revenueGapUsd > 0
                          ? "text-slate-700"
                          : "text-emerald-700"
                      }`}
                      title={`Revenue gap vs. plan: ${formatCompactGap(game.revenueGapUsd)}`}
                    >
                      {formatCompactGap(game.revenueGapUsd)}
                    </span>

                    {game.wasRescheduled ? (
                      <span
                        title={rescheduledTitle}
                        className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900 ring-1 ring-inset ring-amber-500/30"
                      >
                        <CalendarClock className="h-3 w-3 shrink-0 text-amber-700" />
                        Rescheduled
                      </span>
                    ) : (
                      <span className="text-[11px] text-slate-500">
                        {game.gameId} · {formatDaysUntil(game.daysUntilGame)}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
