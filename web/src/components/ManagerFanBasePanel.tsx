"use client";

import { useState } from "react";
import {
  AlertCircle,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Layers,
  MousePointerClick,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  UserPlus,
  Users,
} from "lucide-react";
import type {
  InsightsResponse,
  LeadershipFanPreview,
  RepTeam,
} from "@/types/api";
import {
  formatCompactUsd,
  formatDateTimeEt,
  formatUsd,
  getStageBadgeClass,
} from "@/components/format";

type DrilldownTab = "whitespace" | "unassigned" | "coverage" | null;

const TEAM_ORDER: readonly RepTeam[] = [
  "Season & Premium",
  "Group Sales",
  "Inside Sales",
];

interface ManagerFanBasePanelProps {
  data: InsightsResponse | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onSelectFan: (fanId: string) => void;
}

export function ManagerFanBasePanel({
  data,
  loading,
  error,
  onRetry,
  onSelectFan,
}: ManagerFanBasePanelProps) {
  const [expanded, setExpanded] = useState(true);
  const [activeTab, setActiveTab] = useState<DrilldownTab>(null);

  const toggleTab = (tab: Exclude<DrilldownTab, null>) => {
    setActiveTab((prev) => (prev === tab ? null : tab));
  };

  const summary = data?.fanBaseSummary ?? null;
  const whitespace = data?.whitespaceBuyers ?? null;
  const unassigned = data?.unassignedPool ?? null;
  const recovery = data?.recoverySignals ?? null;

  const sortedTeams = data
    ? [...data.teamCoverage].sort(
        (a, b) => TEAM_ORDER.indexOf(a.team) - TEAM_ORDER.indexOf(b.team)
      )
    : [];

  return (
    <section
      aria-label="Manager fan base and coverage overview"
      className="mb-4 rounded-xl border border-slate-200 bg-white shadow-xs"
    >
      {/* Panel Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div
            className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#0b2545] text-sky-300"
            aria-hidden="true"
          >
            <Layers className="h-3.5 w-3.5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-bold tracking-tight text-slate-900">
                Fan Base &amp; Coverage Overview
              </h2>
              {summary && (
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700 ring-1 ring-inset ring-slate-200 tabular-nums">
                  {summary.totalCanonicalFans.toLocaleString()} fans
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500">
              Manager snapshot across all 3 systems (CRM, Ticketing, Email)
            </p>
          </div>
        </div>

        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500/40"
        >
          {expanded ? (
            <>
              <span>Collapse</span>
              <ChevronUp className="h-3.5 w-3.5" />
            </>
          ) : (
            <>
              <span>Expand</span>
              <ChevronDown className="h-3.5 w-3.5" />
            </>
          )}
        </button>
      </div>

      {/* Collapsible Content */}
      {expanded && (
        <div className="p-4">
          {loading && !data ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div
                  key={i}
                  className="h-36 animate-pulse rounded-xl border border-slate-200 bg-slate-50 p-3.5"
                >
                  <div className="h-3.5 w-32 rounded bg-slate-200" />
                  <div className="mt-3 h-7 w-24 rounded bg-slate-200" />
                  <div className="mt-3 h-3 w-full rounded bg-slate-200" />
                  <div className="mt-2 h-3 w-3/4 rounded bg-slate-200" />
                </div>
              ))}
            </div>
          ) : error && !data ? (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950"
            >
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
                <span>
                  Fan-base overview temporarily unavailable ({error}). Call list
                  below remains active.
                </span>
              </div>
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-white px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-50"
              >
                <RefreshCw className="h-3 w-3" />
                Retry
              </button>
            </div>
          ) : data && summary && whitespace && unassigned && recovery ? (
            <div className="space-y-3.5">
              {/* 4 KPI Cards */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {/* Card 1: Whitespace Buyers (Not in CRM) */}
                <div className="flex flex-col justify-between rounded-xl border border-sky-200/80 bg-sky-50/40 p-3.5">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-sky-900">
                        Whitespace Buyers
                      </span>
                      <Sparkles
                        className="h-3.5 w-3.5 text-sky-600"
                        aria-hidden="true"
                      />
                    </div>
                    <div className="mt-1.5 flex items-baseline gap-2 tabular-nums">
                      <span className="text-2xl font-bold tracking-tight text-slate-900">
                        {whitespace.totalBuyers.toLocaleString()}
                      </span>
                      <span
                        title={formatUsd(whitespace.totalNetRevenueUsd, true)}
                        className="rounded-full bg-sky-100 px-2 py-0.5 text-xs font-bold text-sky-900"
                      >
                        {formatCompactUsd(whitespace.totalNetRevenueUsd)} net
                      </span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-slate-700 tabular-nums">
                      <span>
                        <strong className="font-semibold text-slate-900">
                          {whitespace.repeatBuyersCount.toLocaleString()}
                        </strong>{" "}
                        repeat (2+ games)
                      </span>
                      <span className="text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <span>
                        <strong className="font-semibold text-slate-900">
                          {whitespace.highSpend500Count.toLocaleString()}
                        </strong>{" "}
                        ≥$500
                      </span>
                    </div>
                  </div>
                  <p className="mt-2.5 border-t border-sky-200/60 pt-2 text-[11px] text-slate-600">
                    Ticket buyers with no CRM record or phone (
                    <span className="font-medium text-slate-700 tabular-nums">
                      {formatUsd(whitespace.totalNetRevenueUsd)}
                    </span>
                    ).
                  </p>
                </div>

                {/* Card 2: Unassigned CRM Pool */}
                <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/50 p-3.5">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                        Unassigned CRM Pool
                      </span>
                      <UserPlus
                        className="h-3.5 w-3.5 text-slate-500"
                        aria-hidden="true"
                      />
                    </div>
                    <div className="mt-1.5 flex items-baseline gap-1.5 tabular-nums">
                      <span className="text-2xl font-bold tracking-tight text-slate-900">
                        {unassigned.callableCount.toLocaleString()}
                      </span>
                      <span className="text-xs font-medium text-slate-500">
                        callable of {unassigned.totalContacts.toLocaleString()}
                      </span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-slate-700 tabular-nums">
                      <span>
                        <strong className="font-semibold text-slate-900">
                          {unassigned.highSpend500Count.toLocaleString()}
                        </strong>{" "}
                        ≥$500 spend
                      </span>
                      <span className="text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-semibold text-emerald-700">
                        {unassigned.hotClickers7dCount.toLocaleString()} hot 7d
                        clickers
                      </span>
                    </div>
                  </div>
                  <p className="mt-2.5 border-t border-slate-200/70 pt-2 text-[11px] text-slate-600 tabular-nums">
                    <strong className="font-semibold text-slate-800">
                      {formatUsd(unassigned.totalNetRevenueUsd)}
                    </strong>{" "}
                    lifetime spend outside rep books.
                  </p>
                </div>

                {/* Card 3: Fan Base & Compliance */}
                <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/50 p-3.5">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                        Fan Base &amp; Compliance
                      </span>
                      <ShieldCheck
                        className="h-3.5 w-3.5 text-slate-500"
                        aria-hidden="true"
                      />
                    </div>
                    <div className="mt-1.5 flex items-baseline gap-1.5 tabular-nums">
                      <span className="text-2xl font-bold tracking-tight text-slate-900">
                        {summary.inCrmCount.toLocaleString()}
                      </span>
                      <span className="text-xs font-medium text-slate-500">
                        in CRM ({summary.assignedCallableCount.toLocaleString()}{" "}
                        assigned)
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-slate-600 tabular-nums">
                      <strong className="font-semibold text-slate-800">
                        {summary.emailOnlyLeadsCount.toLocaleString()}
                      </strong>{" "}
                      email-only leads (no CRM or orders)
                    </div>
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-1 border-t border-slate-200/70 pt-2 tabular-nums">
                    <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700 ring-1 ring-inset ring-rose-600/20">
                      {summary.doNotCallCount.toLocaleString()} DNC
                    </span>
                    <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800 ring-1 ring-inset ring-amber-600/20">
                      {summary.crmMissingPhoneCount.toLocaleString()} no phone
                    </span>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600 ring-1 ring-inset ring-slate-300/70">
                      {summary.emailUnsubscribedCount.toLocaleString()} unsub
                    </span>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600 ring-1 ring-inset ring-slate-300/70">
                      {summary.emailBouncedCount.toLocaleString()} bounced
                    </span>
                  </div>
                </div>

                {/* Card 4: Win-Back & Book Health */}
                <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/50 p-3.5">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                        Win-Back &amp; Book Health
                      </span>
                      <RotateCcw
                        className="h-3.5 w-3.5 text-slate-500"
                        aria-hidden="true"
                      />
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-baseline gap-x-2 text-xs text-slate-700 tabular-nums">
                      <span>
                        <strong className="text-base font-bold text-slate-900">
                          {recovery.lapsedCallableCount.toLocaleString()}
                        </strong>{" "}
                        lapsed ({recovery.lapsedHighSpend500Count.toLocaleString()}{" "}
                        ≥$500)
                      </span>
                      <span className="text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <span>
                        <strong className="font-semibold text-amber-800">
                          {recovery.refundedUpcomingFansCount.toLocaleString()}
                        </strong>{" "}
                        refund recovery
                      </span>
                    </div>
                  </div>

                  {/* Compact 3-team breakdown */}
                  <div className="mt-2.5 space-y-1 border-t border-slate-200/70 pt-2 text-[11px] tabular-nums">
                    {sortedTeams.map((t) => (
                      <div
                        key={t.team}
                        className="flex items-center justify-between gap-2"
                      >
                        <span className="truncate font-medium text-slate-700">
                          {t.team}
                        </span>
                        <span className="shrink-0 text-slate-500">
                          <strong className="font-semibold text-slate-800">
                            {t.callableFans.toLocaleString()}
                          </strong>{" "}
                          call ·{" "}
                          <span
                            className={
                              t.overdueTouch60dCount > 0
                                ? "font-semibold text-amber-800"
                                : "text-slate-500"
                            }
                          >
                            {t.overdueTouch60dCount.toLocaleString()} &gt;60d
                          </span>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Compact Drill-Down Toggle Buttons */}
              <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  aria-expanded={activeTab === "whitespace"}
                  onClick={() => toggleTab("whitespace")}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition focus:outline-none focus:ring-2 focus:ring-sky-500/40 ${
                    activeTab === "whitespace"
                      ? "border-[#0b2545] bg-[#0b2545] text-white"
                      : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>
                    Inspect Top Whitespace Buyers (
                    {whitespace.topWhitespaceBuyers.length})
                  </span>
                </button>

                <button
                  type="button"
                  aria-expanded={activeTab === "unassigned"}
                  onClick={() => toggleTab("unassigned")}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition focus:outline-none focus:ring-2 focus:ring-sky-500/40 ${
                    activeTab === "unassigned"
                      ? "border-[#0b2545] bg-[#0b2545] text-white"
                      : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                  }`}
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>
                    Inspect Top Unassigned Fans (
                    {unassigned.topUnassignedFans.length})
                  </span>
                </button>

                <button
                  type="button"
                  aria-expanded={activeTab === "coverage"}
                  onClick={() => toggleTab("coverage")}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition focus:outline-none focus:ring-2 focus:ring-sky-500/40 ${
                    activeTab === "coverage"
                      ? "border-[#0b2545] bg-[#0b2545] text-white"
                      : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                  }`}
                >
                  <Users className="h-3.5 w-3.5" />
                  <span>Team &amp; Rep Coverage ({data.repWorkloads.length})</span>
                </button>
              </div>

              {/* Inline Drill-Down Table */}
              {activeTab === "whitespace" && (
                <LeadershipFanTable
                  title="Top Whitespace Buyers (Not in CRM — Highest Lifetime Spend)"
                  fans={whitespace.topWhitespaceBuyers}
                  showPhoneAndStage={false}
                  onSelectFan={onSelectFan}
                />
              )}

              {activeTab === "unassigned" && (
                <LeadershipFanTable
                  title="Top Unassigned CRM Fans (Callable — Highest Recent Intent & Spend)"
                  fans={unassigned.topUnassignedFans}
                  showPhoneAndStage={true}
                  onSelectFan={onSelectFan}
                />
              )}

              {activeTab === "coverage" && (
                <RepCoverageTable workloads={data.repWorkloads} />
              )}
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}

function LeadershipFanTable({
  title,
  fans,
  showPhoneAndStage,
  onSelectFan,
}: {
  title: string;
  fans: LeadershipFanPreview[];
  showPhoneAndStage: boolean;
  onSelectFan: (fanId: string) => void;
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-slate-200">
      <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50/80 px-3.5 py-2">
        <span className="text-xs font-semibold text-slate-800">{title}</span>
        <span className="text-[11px] text-slate-500">
          Click any fan to inspect full profile
        </span>
      </div>

      {fans.length === 0 ? (
        <div className="px-4 py-6 text-center text-xs text-slate-500">
          No fans found in this segment.
        </div>
      ) : (
        <div className="max-h-72 overflow-x-auto overflow-y-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              <tr className="border-b border-slate-200">
                <th className="px-3.5 py-2">Fan</th>
                {showPhoneAndStage && <th className="px-3 py-2">Stage &amp; Phone</th>}
                <th className="px-3 py-2">Recent Email Intent</th>
                <th className="px-3 py-2 text-right">Games</th>
                <th className="px-3 py-2 text-right">Net Spend</th>
                <th className="px-3.5 py-2 text-right">Last Purchase</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {fans.map((fan) => {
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
                    <td className="px-3.5 py-2.5">
                      <div className="font-semibold text-slate-900 group-hover:text-[#0b2545]">
                        {displayName}
                      </div>
                      {fan.fullName && (
                        <div className="text-[11px] text-slate-500">
                          {fan.email}
                        </div>
                      )}
                    </td>

                    {showPhoneAndStage && (
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {fan.crmStage && (
                            <span
                              className={`rounded-full px-2 py-0.25 text-[10px] font-medium ${getStageBadgeClass(fan.crmStage)}`}
                            >
                              {fan.crmStage}
                            </span>
                          )}
                          {fan.phoneDisplay && (
                            <span className="text-[11px] font-medium text-slate-700 tabular-nums">
                              {fan.phoneDisplay}
                            </span>
                          )}
                        </div>
                      </td>
                    )}

                    <td className="px-3 py-2.5">
                      {fan.emailClicks7d > 0 || fan.emailClicks30d > 0 ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.25 text-[10px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20 tabular-nums">
                            <MousePointerClick className="h-2.5 w-2.5" />
                            {fan.emailClicks7d > 0
                              ? `${fan.emailClicks7d} click (7d)`
                              : `${fan.emailClicks30d} click (30d)`}
                          </span>
                          {fan.lastClickedCampaignName && (
                            <span className="max-w-[200px] truncate text-[11px] text-slate-600">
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

                    <td className="px-3 py-2.5 text-right font-medium text-slate-700 tabular-nums">
                      {fan.gamesPurchasedCount}
                    </td>

                    <td className="px-3 py-2.5 text-right font-semibold text-slate-900 tabular-nums">
                      {formatUsd(fan.lifetimeNetRevenueUsd)}
                    </td>

                    <td className="px-3.5 py-2.5 text-right text-[11px] text-slate-500 tabular-nums">
                      <div className="inline-flex items-center gap-1.5">
                        <span>{formatDateTimeEt(fan.lastPurchaseAt)}</span>
                        <ChevronRight className="h-3.5 w-3.5 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-slate-600" />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function RepCoverageTable({
  workloads,
}: {
  workloads: InsightsResponse["repWorkloads"];
}) {
  const sorted = [...workloads].sort((a, b) => {
    const teamDiff = TEAM_ORDER.indexOf(a.team) - TEAM_ORDER.indexOf(b.team);
    if (teamDiff !== 0) return teamDiff;
    return a.name.localeCompare(b.name);
  });

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200">
      <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50/80 px-3.5 py-2">
        <span className="text-xs font-semibold text-slate-800">
          Sales Rep Book Coverage &amp; Cadence Health
        </span>
        <span className="text-[11px] text-slate-500 tabular-nums">
          {sorted.length} active reps
        </span>
      </div>
      <div className="max-h-72 overflow-x-auto overflow-y-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="sticky top-0 bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            <tr className="border-b border-slate-200">
              <th className="px-3.5 py-2">Rep</th>
              <th className="px-3 py-2">Team</th>
              <th className="px-3 py-2 text-right">Callable Book</th>
              <th className="px-3 py-2 text-right">Overdue (&gt;60d)</th>
              <th className="px-3 py-2 text-right">Hot Clickers (7d)</th>
              <th className="px-3.5 py-2 text-right">Hot Clickers (30d)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white tabular-nums">
            {sorted.map((rep) => (
              <tr key={rep.repId} className="hover:bg-slate-50/70">
                <td className="px-3.5 py-2 font-semibold text-slate-900">
                  {rep.name}{" "}
                  <span className="font-normal text-slate-400">
                    ({rep.repId})
                  </span>
                </td>
                <td className="px-3 py-2 text-slate-600">{rep.team}</td>
                <td className="px-3 py-2 text-right font-semibold text-slate-900">
                  {rep.callableFans.toLocaleString()}
                </td>
                <td className="px-3 py-2 text-right">
                  <span
                    className={
                      rep.overdueTouch60dCount > 0
                        ? "font-semibold text-amber-800"
                        : "text-slate-500"
                    }
                  >
                    {rep.overdueTouch60dCount.toLocaleString()}
                  </span>
                </td>
                <td className="px-3 py-2 text-right">
                  <span
                    className={
                      rep.hotClickers7dCount > 0
                        ? "font-semibold text-emerald-700"
                        : "text-slate-500"
                    }
                  >
                    {rep.hotClickers7dCount.toLocaleString()}
                  </span>
                </td>
                <td className="px-3.5 py-2 text-right font-medium text-slate-700">
                  {rep.hotClickers30dCount.toLocaleString()}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
