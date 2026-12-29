"use client";

import { useMemo, useState } from "react";
import {
  ChevronRight,
  Download,
  MousePointerClick,
  Search,
  Sparkles,
  UserPlus,
  X,
} from "lucide-react";
import type { InsightsResponse, LeadershipFanPreview } from "@/types/api";
import {
  formatCompactUsd,
  formatDateTimeEt,
  formatStageLabel,
  formatUsd,
  getStageBadgeClass,
} from "@/components/format";

type CoverageTab = "whitespace" | "unassigned";
type FanSortKey = "spend" | "clicks" | "games";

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

interface InsightsCoverageExplorerProps {
  whitespaceBuyers: InsightsResponse["whitespaceBuyers"];
  unassignedPool: InsightsResponse["unassignedPool"];
  onSelectFan: (fanId: string) => void;
}

export function InsightsCoverageExplorer({
  whitespaceBuyers,
  unassignedPool,
  onSelectFan,
}: InsightsCoverageExplorerProps) {
  const [activeTab, setActiveTab] = useState<CoverageTab>("whitespace");
  const [fanFilter, setFanFilter] = useState("");
  const [fanSort, setFanSort] = useState<FanSortKey>("spend");

  const displayedFans = useMemo(() => {
    const source =
      activeTab === "whitespace"
        ? whitespaceBuyers.topWhitespaceBuyers
        : unassignedPool.topUnassignedFans;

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
  }, [whitespaceBuyers, unassignedPool, activeTab, fanFilter, fanSort]);

  const handleExportCsv = () => {
    if (displayedFans.length === 0) return;
    const filename =
      activeTab === "whitespace"
        ? "playmaker-whitespace-buyers.csv"
        : "playmaker-unassigned-crm-pool.csv";
    downloadFansCsv(filename, displayedFans);
  };

  return (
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
              {formatCompactUsd(whitespaceBuyers.totalNetRevenueUsd)} outside
              CRM
            </span>
            <span
              className={`rounded-full px-1.5 py-0.25 text-[11px] tabular-nums ${
                activeTab === "whitespace"
                  ? "bg-white/20 text-white"
                  : "bg-slate-100 text-slate-600"
              }`}
            >
              {whitespaceBuyers.totalBuyers.toLocaleString()}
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
              {unassignedPool.callableCount.toLocaleString()} callable
            </span>
            <span
              className={`rounded-full px-1.5 py-0.25 text-[11px] tabular-nums ${
                activeTab === "unassigned"
                  ? "bg-white/20 text-white"
                  : "bg-slate-100 text-slate-600"
              }`}
            >
              {unassignedPool.totalContacts.toLocaleString()}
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
            <strong className="text-slate-900">{displayedFans.length}</strong>{" "}
            uncaptured ticket buyers outside CRM · Total segment:{" "}
            <strong className="text-slate-900">
              {formatUsd(whitespaceBuyers.totalNetRevenueUsd, true)}
            </strong>{" "}
            ({whitespaceBuyers.highSpend500Count.toLocaleString()} spent ≥$500)
          </span>
        ) : (
          <span>
            Showing top{" "}
            <strong className="text-slate-900">{displayedFans.length}</strong>{" "}
            unassigned callable CRM contacts · Total segment:{" "}
            <strong className="text-slate-900">
              {formatUsd(unassignedPool.totalNetRevenueUsd)}
            </strong>{" "}
            ({unassignedPool.highSpend500Count.toLocaleString()} spent ≥$500 ·{" "}
            {unassignedPool.hotClickers30dCount} 30d clickers)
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
                    onClick={() => onSelectFan(fan.fanId)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onSelectFan(fan.fanId);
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
                      {fan.emailClicks7d > 0 || fan.emailClicks30d > 0 ? (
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
                        <span>{formatDateTimeEt(fan.lastPurchaseAt)}</span>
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
  );
}
