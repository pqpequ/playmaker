"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  BarChart3,
  CalendarClock,
  Flame,
  RefreshCw,
} from "lucide-react";
import type { ApiErrorResponse, InsightsResponse } from "@/types/api";
import { Header } from "@/components/Header";
import { FanDetailDrawer } from "@/components/FanDetailDrawer";
import { InsightsCoverageExplorer } from "@/components/InsightsCoverageExplorer";
import { InsightsRepWorkloads } from "@/components/InsightsRepWorkloads";
import { InsightsRecoveryPanel } from "@/components/InsightsRecoveryPanel";
import {
  formatCompactGap,
  formatCompactUsd,
  formatDaysUntil,
  formatLongDate,
  formatShortDate,
  getAttainmentBadgeClass,
} from "@/components/format";

export function InsightsDashboard() {
  const [data, setData] = useState<InsightsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [selectedFanId, setSelectedFanId] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    fetch("/api/insights", { signal: controller.signal, cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) {
          let message = `Unable to load director insights (${res.status}).`;
          try {
            const body = (await res.json()) as Partial<ApiErrorResponse>;
            if (body.error?.message) message = body.error.message;
          } catch {
            // ignore
          }
          throw new Error(message);
        }
        return (await res.json()) as InsightsResponse;
      })
      .then((payload) => {
        setData(payload);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load director insights."
        );
        setLoading(false);
      });

    return () => controller.abort();
  }, [reloadNonce]);

  return (
    <div className="min-h-screen bg-[#f8fafc] text-slate-900">
      <Header freshness={data?.freshness ?? null} />

      <main className="mx-auto max-w-[1440px] space-y-5 px-4 py-5 sm:px-6">
        {/* Page Heading */}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <BarChart3 className="h-5 w-5 text-sky-600" aria-hidden="true" />
              <h1 className="text-xl font-bold tracking-tight text-slate-900">
                Sales Director Monday-Morning Insights
              </h1>
            </div>
            <p className="mt-1 text-xs text-slate-600 sm:text-sm">
              Urgent 30-day revenue gaps, uncaptured whitespace buyers,
              unassigned CRM territory coverage, and 20-rep book health.
            </p>
          </div>
          <Link
            href="/pacing"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#0b2545] shadow-xs transition hover:border-[#0b2545] hover:bg-slate-50"
          >
            <span>Full 21-Game Pacing</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {/* Error Banner */}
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

        {loading && !data ? (
          <div className="animate-pulse space-y-5">
            <div className="h-44 rounded-xl border border-slate-200 bg-white p-4" />
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
              {Array.from({ length: 5 }).map((_, i) => (
                <div
                  key={i}
                  className="h-24 rounded-xl border border-slate-200 bg-white"
                />
              ))}
            </div>
            <div className="h-80 rounded-xl border border-slate-200 bg-white" />
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
              <div className="h-72 rounded-xl border border-slate-200 bg-white xl:col-span-7" />
              <div className="h-72 rounded-xl border border-slate-200 bg-white xl:col-span-5" />
            </div>
          </div>
        ) : data ? (
          <>
            {/* 1. Top Urgent Games (Next 30 Days) */}
            <section
              aria-label="Top urgent games in the next 30 days"
              className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Flame
                    className="h-4 w-4 text-rose-600"
                    aria-hidden="true"
                  />
                  <h2 className="text-sm font-bold text-slate-900">
                    Top Urgent Games (Next 30 Days)
                  </h2>
                  <span className="text-xs text-slate-500">
                    Ranked by remaining revenue gap
                  </span>
                </div>
                <Link
                  href="/pacing"
                  className="text-xs font-semibold text-sky-700 hover:text-sky-900"
                >
                  View all 21 games →
                </Link>
              </div>

              {data.urgentGames.length === 0 ? (
                <p className="rounded-lg border border-dashed border-slate-200 py-5 text-center text-xs text-slate-500">
                  No scheduled games within the next 30 days.
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                  {data.urgentGames.map((game) => (
                    <div
                      key={game.gameId}
                      className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 transition hover:border-slate-300 hover:bg-white"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                          <span className="font-semibold text-slate-700">
                            {game.dayName}, {formatShortDate(game.gameDate)}
                          </span>
                          <span
                            className={`rounded-full px-1.5 py-0.25 text-[11px] font-semibold ${getAttainmentBadgeClass(game.revenueAttainmentPct)}`}
                          >
                            {Math.round(game.revenueAttainmentPct)}%
                          </span>
                        </div>
                        <div className="mt-1 truncate text-sm font-bold text-slate-900">
                          vs. {game.opponent}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 tabular-nums">
                          <span>
                            {game.gameId} · {formatDaysUntil(game.daysUntilGame)}
                          </span>
                          {game.wasRescheduled && (
                            <span
                              title={
                                game.originalGameDate
                                  ? `Rescheduled from ${formatLongDate(game.originalGameDate)}`
                                  : "Rescheduled"
                              }
                              className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-1.5 py-0.25 text-[10px] font-semibold text-amber-900"
                            >
                              <CalendarClock className="h-2.5 w-2.5" />
                              Rescheduled
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-200/70 pt-2.5">
                        <div className="tabular-nums">
                          <div className="text-sm font-bold text-rose-700">
                            {formatCompactGap(game.revenueGapUsd)}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            +{game.recent7dPaidSeats} seats (7d)
                          </div>
                        </div>

                        <Link
                          href={`/?gameId=${encodeURIComponent(game.gameId)}`}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#0b2545] px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-slate-800"
                        >
                          <span>Call List</span>
                          <ArrowRight className="h-3 w-3" />
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* 2. Fan Base & Coverage Summary Strip */}
            <section
              aria-label="Fan base coverage summary"
              className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5"
            >
              <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Total Canonical Fans
                </div>
                <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                  {data.fanBaseSummary.totalCanonicalFans.toLocaleString()}
                </div>
                <p className="mt-1 text-xs text-slate-500 tabular-nums">
                  {data.fanBaseSummary.inCrmCount.toLocaleString()} in CRM ·{" "}
                  {data.fanBaseSummary.emailOnlyLeadsCount.toLocaleString()}{" "}
                  email-only
                </p>
              </div>

              <div className="rounded-xl border border-sky-200 bg-sky-50/40 p-4 shadow-xs">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-sky-900">
                  Whitespace Buyers
                </div>
                <div className="mt-1 flex items-baseline gap-2 tabular-nums">
                  <span className="text-2xl font-bold text-slate-900">
                    {data.fanBaseSummary.whitespaceBuyersCount.toLocaleString()}
                  </span>
                  <span className="text-xs font-bold text-sky-800">
                    {formatCompactUsd(data.whitespaceBuyers.totalNetRevenueUsd)}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-600 tabular-nums">
                  {data.whitespaceBuyers.repeatBuyersCount.toLocaleString()}{" "}
                  repeat buyers outside CRM
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Unassigned Callable
                </div>
                <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                  {data.fanBaseSummary.unassignedCallableCount.toLocaleString()}
                </div>
                <p className="mt-1 text-xs text-slate-500 tabular-nums">
                  of {data.unassignedPool.totalContacts.toLocaleString()}{" "}
                  unassigned ·{" "}
                  <span className="font-semibold text-emerald-700">
                    {data.unassignedPool.hotClickers7dCount} hot 7d
                  </span>
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Do Not Call (DNC)
                </div>
                <div className="mt-1 text-2xl font-bold text-rose-700 tabular-nums">
                  {data.fanBaseSummary.doNotCallCount.toLocaleString()}
                </div>
                <p className="mt-1 text-xs text-slate-500 tabular-nums">
                  Strictly excluded ·{" "}
                  {data.fanBaseSummary.emailUnsubscribedCount.toLocaleString()}{" "}
                  email unsub
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  CRM Missing Phone
                </div>
                <div className="mt-1 text-2xl font-bold text-amber-800 tabular-nums">
                  {data.fanBaseSummary.crmMissingPhoneCount.toLocaleString()}
                </div>
                <p className="mt-1 text-xs text-slate-500 tabular-nums">
                  Enrichment targets ·{" "}
                  {data.fanBaseSummary.assignedCallableCount.toLocaleString()}{" "}
                  assigned callable
                </p>
              </div>
            </section>

            {/* 3. Full-Width Tabbed Coverage Gap Explorer */}
            <InsightsCoverageExplorer
              whitespaceBuyers={data.whitespaceBuyers}
              unassignedPool={data.unassignedPool}
              onSelectFan={setSelectedFanId}
            />

            {/* 4. Bottom Executive Grid: 20-Rep Workload Health + Recovery & Campaigns */}
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
              <InsightsRepWorkloads repWorkloads={data.repWorkloads} />
              <InsightsRecoveryPanel recoverySignals={data.recoverySignals} />
            </div>
          </>
        ) : null}
      </main>

      <FanDetailDrawer
        fanId={selectedFanId}
        gameId={null}
        onClose={() => setSelectedFanId(null)}
      />
    </div>
  );
}
