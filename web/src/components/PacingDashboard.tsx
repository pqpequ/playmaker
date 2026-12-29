"use client";

import { useEffect, useState } from "react";
import { AlertCircle, RefreshCw, TrendingUp } from "lucide-react";
import type { ApiErrorResponse, PacingResponse } from "@/types/api";
import { Header } from "@/components/Header";
import { PacingGameRow } from "@/components/PacingGameRow";
import {
  formatCompactUsd,
  formatUsd,
  getAttainmentBadgeClass,
} from "@/components/format";

type PacingSort = "date" | "gap" | "attainment";

const SORT_OPTIONS: ReadonlyArray<{ key: PacingSort; label: string }> = [
  { key: "date", label: "Chronological" },
  { key: "gap", label: "Largest Revenue Gap" },
  { key: "attainment", label: "Lowest Attainment %" },
];

function getProgressBarColor(pct: number): string {
  if (pct < 50) return "bg-rose-500";
  if (pct < 65) return "bg-amber-500";
  return "bg-emerald-500";
}

export function PacingDashboard() {
  const [sort, setSort] = useState<PacingSort>("date");
  const [includeFinal, setIncludeFinal] = useState(false);
  const [data, setData] = useState<PacingResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [expandedGames, setExpandedGames] = useState<ReadonlySet<string>>(
    () => new Set()
  );

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    const params = new URLSearchParams({
      sort,
      includeFinal: String(includeFinal),
    });

    fetch(`/api/pacing?${params.toString()}`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (res) => {
        if (!res.ok) {
          let message = `Unable to load game pacing (${res.status}).`;
          try {
            const body = (await res.json()) as Partial<ApiErrorResponse>;
            if (body.error?.message) message = body.error.message;
          } catch {
            // ignore non-JSON error body
          }
          throw new Error(message);
        }
        return (await res.json()) as PacingResponse;
      })
      .then((payload) => {
        setData(payload);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(
          err instanceof Error ? err.message : "Unable to load pacing data."
        );
        setLoading(false);
      });

    return () => controller.abort();
  }, [sort, includeFinal, reloadNonce]);

  const toggleExpand = (gameId: string) => {
    setExpandedGames((prev) => {
      const next = new Set(prev);
      if (next.has(gameId)) {
        next.delete(gameId);
      } else {
        next.add(gameId);
      }
      return next;
    });
  };

  const summary = data?.summary ?? null;
  const games = data?.games ?? [];

  return (
    <div className="min-h-screen bg-[#f8fafc] text-slate-900">
      <Header freshness={data?.freshness ?? null} />

      <main className="mx-auto max-w-[1440px] space-y-5 px-4 py-5 sm:px-6">
        {/* Page Heading */}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <TrendingUp className="h-5 w-5 text-sky-600" aria-hidden="true" />
              <h1 className="text-xl font-bold tracking-tight text-slate-900">
                Manager Game Pacing
              </h1>
            </div>
            <p className="mt-1 text-xs text-slate-600 sm:text-sm">
              Track remaining home games against ticket &amp; revenue plan, 7-day
              sales velocity, and section-level yield.
            </p>
          </div>
          {summary && (
            <div className="text-xs text-slate-500 tabular-nums">
              Showing{" "}
              <span className="font-semibold text-slate-800">
                {games.length}
              </span>{" "}
              {includeFinal ? "total home games" : "remaining scheduled games"}
            </div>
          )}
        </div>

        {/* 5 Summary KPI Cards */}
        {loading && !summary ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {Array.from({ length: 5 }).map((_, i) => (
              <div
                key={i}
                className="h-28 animate-pulse rounded-xl border border-slate-200 bg-white p-4"
              >
                <div className="h-3 w-28 rounded bg-slate-200" />
                <div className="mt-3 h-7 w-24 rounded bg-slate-200" />
                <div className="mt-3 h-3 w-36 rounded bg-slate-100" />
              </div>
            ))}
          </div>
        ) : summary ? (
          <section
            aria-label="Season pacing summary"
            className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5"
          >
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Remaining Revenue Gap
              </div>
              <div
                className={`mt-1.5 text-2xl font-bold tracking-tight tabular-nums ${
                  summary.totalRevenueGapUsd > 0
                    ? "text-rose-700"
                    : "text-emerald-700"
                }`}
              >
                {summary.totalRevenueGapUsd > 0
                  ? `-${formatCompactUsd(summary.totalRevenueGapUsd)}`
                  : `+${formatCompactUsd(Math.abs(summary.totalRevenueGapUsd))}`}
              </div>
              <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
                {formatUsd(summary.totalNetRevenueUsd)} of{" "}
                {formatUsd(summary.totalRevenuePlanUsd)} plan
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Paid Seats vs. Plan
              </div>
              <div className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
                {summary.totalPaidSeatsSold.toLocaleString()}
                <span className="ml-1 text-sm font-normal text-slate-400">
                  / {summary.totalTicketsPlan.toLocaleString()}
                </span>
              </div>
              <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
                {summary.totalCompSeatsIssued.toLocaleString()} comp seats ·{" "}
                {summary.totalTicketsGap.toLocaleString()} gap
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Overall Attainment
              </div>
              <div className="mt-1.5 flex items-baseline gap-2 tabular-nums">
                <span className="text-2xl font-bold tracking-tight text-slate-900">
                  {summary.overallRevenueAttainmentPct.toFixed(1)}%
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${getAttainmentBadgeClass(summary.overallRevenueAttainmentPct)}`}
                >
                  Rev Plan
                </span>
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className={`h-full rounded-full ${getProgressBarColor(summary.overallRevenueAttainmentPct)}`}
                  style={{
                    width: `${Math.min(100, Math.max(0, summary.overallRevenueAttainmentPct))}%`,
                  }}
                />
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Games Under 55%
              </div>
              <div className="mt-1.5 flex items-baseline gap-2 tabular-nums">
                <span
                  className={`text-2xl font-bold tracking-tight ${
                    summary.gamesUnder55PctCount > 0
                      ? "text-amber-700"
                      : "text-emerald-700"
                  }`}
                >
                  {summary.gamesUnder55PctCount}
                </span>
                <span className="text-xs font-medium text-slate-500">
                  of {summary.remainingGamesCount} remaining
                </span>
              </div>
              <p className="mt-1.5 text-xs text-slate-500">
                Priority games needing sales push
              </p>
            </div>

            <div className="rounded-xl border border-sky-200/80 bg-sky-50/40 p-4 shadow-xs">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-sky-900">
                Last 7d Sales Velocity
              </div>
              <div className="mt-1.5 text-2xl font-bold tracking-tight text-[#0b2545] tabular-nums">
                +{formatUsd(summary.recent7dRevenueUsd)}
              </div>
              <p className="mt-1.5 text-xs text-slate-600">
                Net revenue booked across remaining games
              </p>
            </div>
          </section>
        ) : null}

        {/* Toolbar: Sort Pills + Include Final Games Toggle */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div
            role="group"
            aria-label="Sort games by"
            className="flex flex-wrap items-center gap-1.5"
          >
            <span className="mr-1 text-xs font-medium text-slate-500">
              Sort by:
            </span>
            {SORT_OPTIONS.map((opt) => {
              const active = sort === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSort(opt.key)}
                  className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition focus:outline-none focus:ring-2 focus:ring-sky-500/40 ${
                    active
                      ? "border-[#0b2545] bg-[#0b2545] text-white shadow-xs"
                      : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <label className="inline-flex cursor-pointer select-none items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50">
            <input
              type="checkbox"
              checked={includeFinal}
              onChange={(e) => setIncludeFinal(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 text-[#0b2545] focus:ring-sky-500"
            />
            <span>Include 20 Final Games</span>
          </label>
        </div>

        {/* Error Alert */}
        {error && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900"
          >
            <div className="flex items-center gap-2.5">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => setReloadNonce((n) => n + 1)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </button>
          </div>
        )}

        {/* Pacing Table */}
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th scope="col" className="w-10 py-3 pl-3 pr-1">
                    <span className="sr-only">Expand sections</span>
                  </th>
                  <th scope="col" className="min-w-[125px] px-3 py-3">
                    Date
                  </th>
                  <th scope="col" className="min-w-[220px] px-3 py-3">
                    Opponent
                  </th>
                  <th scope="col" className="min-w-[95px] px-3 py-3">
                    Timing
                  </th>
                  <th
                    scope="col"
                    className="min-w-[145px] px-3 py-3 text-right"
                  >
                    Paid Seats
                  </th>
                  <th scope="col" className="min-w-[220px] px-3 py-3">
                    Revenue vs. Plan
                  </th>
                  <th
                    scope="col"
                    className="min-w-[120px] px-3 py-3 text-right"
                  >
                    Rev Gap
                  </th>
                  <th
                    scope="col"
                    className="min-w-[125px] px-3 py-3 text-right"
                  >
                    7d Velocity
                  </th>
                  <th
                    scope="col"
                    className="min-w-[145px] py-3 pl-3 pr-4 text-right"
                  >
                    Action
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading && games.length === 0 ? (
                  Array.from({ length: 10 }).map((_, i) => (
                    <tr key={i} className="animate-pulse">
                      <td className="py-3.5 pl-3 pr-1">
                        <div className="h-4 w-4 rounded bg-slate-200" />
                      </td>
                      <td className="px-3 py-3.5">
                        <div className="h-4 w-20 rounded bg-slate-200" />
                        <div className="mt-1 h-3 w-14 rounded bg-slate-100" />
                      </td>
                      <td className="px-3 py-3.5">
                        <div className="h-4 w-36 rounded bg-slate-200" />
                      </td>
                      <td className="px-3 py-3.5">
                        <div className="h-4 w-16 rounded bg-slate-200" />
                      </td>
                      <td className="px-3 py-3.5">
                        <div className="ml-auto h-4 w-24 rounded bg-slate-200" />
                      </td>
                      <td className="px-3 py-3.5">
                        <div className="h-4 w-44 rounded bg-slate-200" />
                        <div className="mt-1.5 h-1.5 w-full rounded-full bg-slate-100" />
                      </td>
                      <td className="px-3 py-3.5">
                        <div className="ml-auto h-4 w-20 rounded bg-slate-200" />
                      </td>
                      <td className="px-3 py-3.5">
                        <div className="ml-auto h-4 w-16 rounded bg-slate-200" />
                      </td>
                      <td className="py-3.5 pl-3 pr-4">
                        <div className="ml-auto h-7 w-28 rounded-lg bg-slate-200" />
                      </td>
                    </tr>
                  ))
                ) : games.length === 0 ? (
                  <tr>
                    <td
                      colSpan={9}
                      className="px-6 py-12 text-center text-sm text-slate-500"
                    >
                      No home games available to display.
                    </td>
                  </tr>
                ) : (
                  games.map((game) => (
                    <PacingGameRow
                      key={game.gameId}
                      game={game}
                      isExpanded={expandedGames.has(game.gameId)}
                      onToggleExpand={() => toggleExpand(game.gameId)}
                    />
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </main>
    </div>
  );
}
