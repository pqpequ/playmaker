"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  ArrowUpDown,
  BarChart3,
  CalendarClock,
  ChevronRight,
  Download,
  Flame,
  Mail,
  MousePointerClick,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import type {
  ApiErrorResponse,
  InsightsResponse,
  LeadershipFanPreview,
  RepTeam,
  RepWorkloadRow,
} from "@/types/api";
import { Header } from "@/components/Header";
import { FanDetailDrawer } from "@/components/FanDetailDrawer";
import {
  formatCompactGap,
  formatCompactUsd,
  formatDateTimeEt,
  formatDaysUntil,
  formatLongDate,
  formatShortDate,
  formatStageLabel,
  formatUsd,
  getAttainmentBadgeClass,
  getStageBadgeClass,
} from "@/components/format";

type CoverageTab = "whitespace" | "unassigned";
type FanSortKey = "spend" | "clicks" | "games";
type RepSortKey = "team" | "callable" | "overdue" | "clicks7d" | "clicks30d";

const TEAM_ORDER: readonly RepTeam[] = [
  "Inside Sales",
  "Group Sales",
  "Season & Premium",
];

function csvEscape(value: string | number | null | undefined): string {
  const str = value === null || value === undefined ? "" : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function downloadFansCsv(filename: string, fans: LeadershipFanPreview[]) {
  const headers = [
    "Fan ID",
    "Full Name",
    "Email",
    "Phone",
    "CRM Stage",
    "Lifetime Net Revenue USD",
    "Games Purchased",
    "Email Clicks 7d",
    "Email Clicks 30d",
    "Last Clicked Campaign",
    "Last Purchase At",
  ];
  const lines = [
    headers.map(csvEscape).join(","),
    ...fans.map((f) =>
      [
        f.fanId,
        f.fullName ?? "",
        f.email,
        f.phoneDisplay ?? "",
        f.crmStage ?? "",
        f.lifetimeNetRevenueUsd.toFixed(2),
        f.gamesPurchasedCount,
        f.emailClicks7d,
        f.emailClicks30d,
        f.lastClickedCampaignName ?? "",
        f.lastPurchaseAt ?? "",
      ]
        .map(csvEscape)
        .join(",")
    ),
  ];

  const blob = new Blob([lines.join("\r\n")], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function InsightsDashboard() {
  const [data, setData] = useState<InsightsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  // Coverage Gap Explorer state
  const [activeTab, setActiveTab] = useState<CoverageTab>("whitespace");
  const [fanFilter, setFanFilter] = useState("");
  const [fanSort, setFanSort] = useState<FanSortKey>("spend");

  // Rep Workload Health Table state
  const [teamFilter, setTeamFilter] = useState<RepTeam | "ALL">("ALL");
  const [repSort, setRepSort] = useState<RepSortKey>("overdue");

  // Fan Detail Drawer state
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

  // Filtered & sorted coverage gap fans
  const displayedFans = useMemo(() => {
    if (!data) return [];
    const source =
      activeTab === "whitespace"
        ? data.whitespaceBuyers.topWhitespaceBuyers
        : data.unassignedPool.topUnassignedFans;

    const q = fanFilter.trim().toLowerCase();
    const filtered = q
      ? source.filter(
          (f) =>
            (f.fullName?.toLowerCase().includes(q) ?? false) ||
            f.email.toLowerCase().includes(q) ||
            (f.phoneDisplay?.toLowerCase().includes(q) ?? false) ||
            (f.crmStage?.toLowerCase().includes(q) ?? false) ||
            (f.lastClickedCampaignName?.toLowerCase().includes(q) ?? false)
        )
      : source;

    return [...filtered].sort((a, b) => {
      if (fanSort === "clicks") {
        const diff7 = b.emailClicks7d - a.emailClicks7d;
        if (diff7 !== 0) return diff7;
        const diff30 = b.emailClicks30d - a.emailClicks30d;
        if (diff30 !== 0) return diff30;
        return b.lifetimeNetRevenueUsd - a.lifetimeNetRevenueUsd;
      }
      if (fanSort === "games") {
        const diff = b.gamesPurchasedCount - a.gamesPurchasedCount;
        if (diff !== 0) return diff;
        return b.lifetimeNetRevenueUsd - a.lifetimeNetRevenueUsd;
      }
      return b.lifetimeNetRevenueUsd - a.lifetimeNetRevenueUsd;
    });
  }, [data, activeTab, fanFilter, fanSort]);

  // Filtered & sorted rep workloads
  const displayedReps = useMemo(() => {
    if (!data) return [];
    const filtered =
      teamFilter === "ALL"
        ? data.repWorkloads
        : data.repWorkloads.filter((r) => r.team === teamFilter);

    return [...filtered].sort((a, b) => {
      switch (repSort) {
        case "callable":
          return b.callableFans - a.callableFans;
        case "overdue":
          return b.overdueTouch60dCount - a.overdueTouch60dCount;
        case "clicks7d":
          return b.hotClickers7dCount - a.hotClickers7dCount;
        case "clicks30d":
          return b.hotClickers30dCount - a.hotClickers30dCount;
        case "team":
        default: {
          const teamDiff =
            TEAM_ORDER.indexOf(a.team) - TEAM_ORDER.indexOf(b.team);
          if (teamDiff !== 0) return teamDiff;
          return a.name.localeCompare(b.name);
        }
      }
    });
  }, [data, teamFilter, repSort]);

  const maxCampaignClicks = useMemo(() => {
    if (!data || data.recoverySignals.recentCampaignClicks.length === 0) {
      return 1;
    }
    return Math.max(
      1,
      ...data.recoverySignals.recentCampaignClicks.map((c) => c.clicks)
    );
  }, [data]);

  const handleExportCsv = () => {
    if (displayedFans.length === 0) return;
    const filename =
      activeTab === "whitespace"
        ? "playmaker-whitespace-buyers.csv"
        : "playmaker-unassigned-crm-pool.csv";
    downloadFansCsv(filename, displayedFans);
  };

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
          <InsightsSkeleton />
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
            <section
              aria-label="Coverage gap explorer"
              className="rounded-xl border border-slate-200 bg-white shadow-xs"
            >
              {/* Tabs + Controls Header */}
              <div className="flex flex-col gap-3 border-b border-slate-200 p-4 lg:flex-row lg:items-center lg:justify-between">
                <div role="tablist" className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === "whitespace"}
                    onClick={() => {
                      setActiveTab("whitespace");
                      setFanFilter("");
                    }}
                    className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-semibold transition focus:outline-none focus:ring-2 focus:ring-sky-500/40 ${
                      activeTab === "whitespace"
                        ? "border-[#0b2545] bg-[#0b2545] text-white shadow-xs"
                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>
                      Whitespace Buyers —{" "}
                      {formatCompactUsd(
                        data.whitespaceBuyers.totalNetRevenueUsd
                      )}{" "}
                      outside CRM
                    </span>
                    <span
                      className={`rounded-full px-1.5 py-0.25 text-[11px] tabular-nums ${
                        activeTab === "whitespace"
                          ? "bg-white/20 text-white"
                          : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {data.whitespaceBuyers.totalBuyers.toLocaleString()}
                    </span>
                  </button>

                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === "unassigned"}
                    onClick={() => {
                      setActiveTab("unassigned");
                      setFanFilter("");
                    }}
                    className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-semibold transition focus:outline-none focus:ring-2 focus:ring-sky-500/40 ${
                      activeTab === "unassigned"
                        ? "border-[#0b2545] bg-[#0b2545] text-white shadow-xs"
                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    <span>
                      Unassigned CRM Pool —{" "}
                      {data.unassignedPool.callableCount.toLocaleString()}{" "}
                      callable
                    </span>
                    <span
                      className={`rounded-full px-1.5 py-0.25 text-[11px] tabular-nums ${
                        activeTab === "unassigned"
                          ? "bg-white/20 text-white"
                          : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {data.unassignedPool.totalContacts.toLocaleString()}
                    </span>
                  </button>
                </div>

                {/* Quick Filter + Sort + Export CSV */}
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 sm:w-60 sm:flex-initial">
                    <label htmlFor="insights-fan-filter" className="sr-only">
                      Filter displayed fans
                    </label>
                    <Search
                      className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                      aria-hidden="true"
                    />
                    <input
                      id="insights-fan-filter"
                      type="search"
                      value={fanFilter}
                      onChange={(e) => setFanFilter(e.target.value)}
                      placeholder="Filter preview list…"
                      className="h-8 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-7 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/30"
                    />
                    {fanFilter && (
                      <button
                        type="button"
                        onClick={() => setFanFilter("")}
                        aria-label="Clear filter"
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>

                  <select
                    aria-label="Sort preview list"
                    value={fanSort}
                    onChange={(e) => setFanSort(e.target.value as FanSortKey)}
                    className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/30"
                  >
                    <option value="spend">Sort: Highest Spend</option>
                    <option value="clicks">Sort: Recent Clicks</option>
                    <option value="games">Sort: Most Games</option>
                  </select>

                  <button
                    type="button"
                    onClick={handleExportCsv}
                    disabled={displayedFans.length === 0}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 transition hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <Download className="h-3.5 w-3.5 text-sky-600" />
                    <span>Export CSV ({displayedFans.length})</span>
                  </button>
                </div>
              </div>

              {/* Segment Context Sub-Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-2 text-xs text-slate-600 tabular-nums">
                {activeTab === "whitespace" ? (
                  <span>
                    Showing top{" "}
                    <strong className="text-slate-900">
                      {displayedFans.length}
                    </strong>{" "}
                    uncaptured ticket buyers outside CRM · Total segment:{" "}
                    <strong className="text-slate-900">
                      {formatUsd(data.whitespaceBuyers.totalNetRevenueUsd, true)}
                    </strong>{" "}
                    ({data.whitespaceBuyers.highSpend500Count.toLocaleString()}{" "}
                    spent ≥$500)
                  </span>
                ) : (
                  <span>
                    Showing top{" "}
                    <strong className="text-slate-900">
                      {displayedFans.length}
                    </strong>{" "}
                    unassigned callable CRM contacts · Total segment:{" "}
                    <strong className="text-slate-900">
                      {formatUsd(data.unassignedPool.totalNetRevenueUsd)}
                    </strong>{" "}
                    ({data.unassignedPool.highSpend500Count.toLocaleString()}{" "}
                    spent ≥$500 · {data.unassignedPool.hotClickers30dCount} 30d
                    clickers)
                  </span>
                )}
                <span className="text-[11px] text-slate-500">
                  Click any fan row to open full 360 profile
                </span>
              </div>

              {/* Coverage Table */}
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/50 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                      <th className="px-4 py-2.5">Fan</th>
                      {activeTab === "unassigned" && (
                        <th className="px-3 py-2.5">Stage &amp; Phone</th>
                      )}
                      <th className="px-3 py-2.5">Email Engagement</th>
                      <th className="px-3 py-2.5 text-right">Games</th>
                      <th className="px-3 py-2.5 text-right">Net Spend</th>
                      <th className="px-4 py-2.5 text-right">Last Purchase</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {displayedFans.length === 0 ? (
                      <tr>
                        <td
                          colSpan={activeTab === "unassigned" ? 6 : 5}
                          className="px-4 py-10 text-center text-xs text-slate-500"
                        >
                          No fans match your current filter.
                        </td>
                      </tr>
                    ) : (
                      displayedFans.map((fan) => {
                        const displayName = fan.fullName?.trim() || fan.email;
                        return (
                          <tr
                            key={fan.fanId}
                            tabIndex={0}
                            role="button"
                            onClick={() => setSelectedFanId(fan.fanId)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                setSelectedFanId(fan.fanId);
                              }
                            }}
                            className="group cursor-pointer transition-colors hover:bg-sky-50/60 focus:bg-sky-50/70 focus:outline-none"
                          >
                            <td className="px-4 py-3">
                              <div className="font-semibold text-slate-900 group-hover:text-[#0b2545]">
                                {displayName}
                              </div>
                              {fan.fullName && (
                                <div className="text-[11px] text-slate-500">
                                  {fan.email}
                                </div>
                              )}
                            </td>

                            {activeTab === "unassigned" && (
                              <td className="px-3 py-3">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {fan.crmStage && (
                                    <span
                                      className={`rounded-full px-2 py-0.25 text-[10px] font-medium ${getStageBadgeClass(fan.crmStage)}`}
                                    >
                                      {formatStageLabel(
                                        fan.crmStage,
                                        fan.gamesPurchasedCount
                                      )}
                                    </span>
                                  )}
                                  {fan.phoneDisplay && (
                                    <span className="font-medium text-slate-700 tabular-nums">
                                      {fan.phoneDisplay}
                                    </span>
                                  )}
                                </div>
                              </td>
                            )}

                            <td className="px-3 py-3">
                              {fan.emailClicks7d > 0 ||
                              fan.emailClicks30d > 0 ? (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.25 text-[10px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20 tabular-nums">
                                    <MousePointerClick className="h-2.5 w-2.5" />
                                    {fan.emailClicks7d > 0
                                      ? `${fan.emailClicks7d} click (7d)`
                                      : `${fan.emailClicks30d} click (30d)`}
                                  </span>
                                  {fan.lastClickedCampaignName && (
                                    <span className="max-w-[240px] truncate text-[11px] text-slate-600">
                                      {fan.lastClickedCampaignName}
                                    </span>
                                  )}
                                </div>
                              ) : (
                                <span className="text-[11px] text-slate-400">
                                  No recent clicks
                                </span>
                              )}
                            </td>

                            <td className="px-3 py-3 text-right font-medium text-slate-700 tabular-nums">
                              {fan.gamesPurchasedCount}
                            </td>

                            <td className="px-3 py-3 text-right font-semibold text-slate-900 tabular-nums">
                              {formatUsd(fan.lifetimeNetRevenueUsd)}
                            </td>

                            <td className="px-4 py-3 text-right text-[11px] text-slate-500 tabular-nums">
                              <div className="inline-flex items-center gap-1.5">
                                <span>
                                  {formatDateTimeEt(fan.lastPurchaseAt)}
                                </span>
                                <ChevronRight className="h-3.5 w-3.5 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-slate-600" />
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {/* 4. Bottom Executive Grid: 20-Rep Workload Health + Recovery & Campaigns */}
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
              {/* Left: 20-Rep Workload Health Table */}
              <section
                aria-label="Sales rep workload health"
                className="rounded-xl border border-slate-200 bg-white shadow-xs xl:col-span-7"
              >
                <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                      <Users className="h-4 w-4 text-sky-600" />
                      Sales Rep Workload Health
                      <span className="text-xs font-normal text-slate-500 tabular-nums">
                        ({displayedReps.length})
                      </span>
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Spot overdue touch backlogs and unworked hot clickers per
                      rep book.
                    </p>
                  </div>

                  {/* Team Filter Pills */}
                  <div className="flex flex-wrap items-center gap-1">
                    {(["ALL", ...TEAM_ORDER] as const).map((team) => {
                      const active = teamFilter === team;
                      return (
                        <button
                          key={team}
                          type="button"
                          onClick={() => setTeamFilter(team)}
                          className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                            active
                              ? "border-[#0b2545] bg-[#0b2545] text-white"
                              : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                          }`}
                        >
                          {team === "ALL" ? "All Teams" : team}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/70 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                        <th className="px-4 py-2.5">
                          <SortHeaderButton
                            label="Rep & Team"
                            active={repSort === "team"}
                            onClick={() => setRepSort("team")}
                          />
                        </th>
                        <th className="px-3 py-2.5 text-right">
                          <SortHeaderButton
                            label="Callable Book"
                            active={repSort === "callable"}
                            onClick={() => setRepSort("callable")}
                            align="right"
                          />
                        </th>
                        <th className="px-3 py-2.5 text-right">
                          <SortHeaderButton
                            label="Overdue >60d"
                            active={repSort === "overdue"}
                            onClick={() => setRepSort("overdue")}
                            align="right"
                          />
                        </th>
                        <th className="px-3 py-2.5 text-right">
                          <SortHeaderButton
                            label="Hot 7d"
                            active={repSort === "clicks7d"}
                            onClick={() => setRepSort("clicks7d")}
                            align="right"
                          />
                        </th>
                        <th className="px-4 py-2.5 text-right">
                          <SortHeaderButton
                            label="Hot 30d"
                            active={repSort === "clicks30d"}
                            onClick={() => setRepSort("clicks30d")}
                            align="right"
                          />
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 tabular-nums">
                      {displayedReps.map((rep: RepWorkloadRow) => {
                        const overduePct =
                          rep.callableFans > 0
                            ? Math.round(
                                (rep.overdueTouch60dCount / rep.callableFans) *
                                  100
                              )
                            : 0;
                        return (
                          <tr
                            key={rep.repId}
                            className="hover:bg-slate-50/80"
                          >
                            <td className="px-4 py-2.5">
                              <Link
                                href={`/?repId=${encodeURIComponent(rep.repId)}`}
                                className="font-semibold text-slate-900 hover:text-sky-700"
                              >
                                {rep.name}
                              </Link>
                              <div className="text-[11px] text-slate-500">
                                {rep.team} · {rep.repId}
                              </div>
                            </td>
                            <td className="px-3 py-2.5 text-right font-semibold text-slate-900">
                              {rep.callableFans.toLocaleString()}
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              <span
                                className={
                                  rep.overdueTouch60dCount > 0
                                    ? "font-semibold text-amber-800"
                                    : "text-slate-500"
                                }
                              >
                                {rep.overdueTouch60dCount.toLocaleString()}
                              </span>
                              <span className="ml-1 text-[10px] text-slate-400">
                                ({overduePct}%)
                              </span>
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              <span
                                className={
                                  rep.hotClickers7dCount > 0
                                    ? "rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20"
                                    : "text-slate-400"
                                }
                              >
                                {rep.hotClickers7dCount}
                              </span>
                            </td>
                            <td className="px-4 py-2.5 text-right font-medium text-slate-700">
                              {rep.hotClickers30dCount.toLocaleString()}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Right: Recovery Signals + Recent Campaign Clicks Leaderboard */}
              <div className="space-y-5 xl:col-span-5">
                {/* Recovery Signals Card */}
                <section
                  aria-label="Recovery signals"
                  className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                      <RotateCcw className="h-4 w-4 text-amber-600" />
                      Win-Back &amp; Recovery Queues
                    </h2>
                    <Link
                      href="/?chip=refund_recovery"
                      className="text-xs font-semibold text-sky-700 hover:text-sky-900"
                    >
                      Open Recovery Queue →
                    </Link>
                  </div>

                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 tabular-nums">
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        Lapsed Callable Buyers
                      </div>
                      <div className="mt-1 text-2xl font-bold text-slate-900">
                        {data.recoverySignals.lapsedCallableCount.toLocaleString()}
                      </div>
                      <div className="mt-1 text-xs text-slate-600">
                        <strong className="font-semibold text-slate-900">
                          {data.recoverySignals.lapsedHighSpend500Count.toLocaleString()}
                        </strong>{" "}
                        with ≥$500 prior spend
                      </div>
                    </div>

                    <div className="rounded-xl border border-amber-200/80 bg-amber-50/50 p-3.5 tabular-nums">
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-amber-900">
                        Upcoming Refund Recovery
                      </div>
                      <div className="mt-1 text-2xl font-bold text-amber-900">
                        {data.recoverySignals.refundedUpcomingFansCount.toLocaleString()}
                      </div>
                      <div className="mt-1 text-xs text-amber-900/80">
                        Refunded / exchanged upcoming seats
                      </div>
                    </div>
                  </div>
                </section>

                {/* Recent Campaign Clicks Leaderboard */}
                <section
                  aria-label="Recent campaign clicks leaderboard"
                  className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
                >
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                      <Mail className="h-4 w-4 text-sky-600" />
                      Recent Email Campaign Leaderboard
                    </h2>
                    <span className="text-[11px] text-slate-500">
                      Clicks &amp; Opens
                    </span>
                  </div>

                  {data.recoverySignals.recentCampaignClicks.length === 0 ? (
                    <p className="py-6 text-center text-xs text-slate-500">
                      No recent campaign engagement recorded.
                    </p>
                  ) : (
                    <ul className="space-y-3">
                      {data.recoverySignals.recentCampaignClicks.map((camp) => {
                        const widthPct = Math.max(
                          6,
                          Math.round((camp.clicks / maxCampaignClicks) * 100)
                        );
                        const ctr =
                          camp.opens > 0
                            ? ((camp.clicks / camp.opens) * 100).toFixed(1)
                            : null;

                        return (
                          <li key={camp.campaignId} className="space-y-1">
                            <div className="flex items-baseline justify-between gap-2 text-xs">
                              <div className="min-w-0">
                                <span className="truncate font-semibold text-slate-900">
                                  {camp.campaignName}
                                </span>
                                <span className="ml-1.5 text-[10px] font-medium text-slate-400">
                                  {camp.campaignId}
                                </span>
                              </div>
                              <div className="shrink-0 tabular-nums">
                                <span className="font-bold text-emerald-700">
                                  {camp.clicks.toLocaleString()} clicks
                                </span>
                                <span className="mx-1 text-slate-300">·</span>
                                <span className="text-slate-500">
                                  {camp.opens.toLocaleString()} opens
                                </span>
                                {ctr && (
                                  <span className="ml-1 text-[10px] text-slate-400">
                                    ({ctr}%)
                                  </span>
                                )}
                              </div>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                              <div
                                className="h-full rounded-full bg-sky-600"
                                style={{ width: `${widthPct}%` }}
                              />
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              </div>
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

function SortHeaderButton({
  label,
  active,
  onClick,
  align = "left",
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  align?: "left" | "right";
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1 uppercase tracking-wider transition hover:text-slate-900 ${
        align === "right" ? "ml-auto justify-end" : ""
      } ${active ? "text-[#0b2545]" : "text-slate-500"}`}
    >
      <span>{label}</span>
      <ArrowUpDown
        className={`h-3 w-3 ${active ? "text-sky-600" : "opacity-50"}`}
      />
    </button>
  );
}

function InsightsSkeleton() {
  return (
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
  );
}
