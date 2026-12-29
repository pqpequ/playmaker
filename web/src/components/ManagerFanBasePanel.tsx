"use client";

import { useState } from "react";
import {
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Layers,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  UserPlus,
  Users,
} from "lucide-react";
import type { InsightsResponse, RepTeam } from "@/types/api";
import { formatCompactUsd, formatUsd } from "@/components/format";
import {
  ManagerFanBaseDrilldown,
  type ManagerDrilldownTab,
} from "@/components/ManagerFanBaseDrilldown";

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
  const [activeTab, setActiveTab] = useState<ManagerDrilldownTab>(null);

  const toggleTab = (tab: Exclude<ManagerDrilldownTab, null>) => {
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
                        lapsed (
                        {recovery.lapsedHighSpend500Count.toLocaleString()}{" "}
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
                  <span>
                    Team &amp; Rep Coverage ({data.repWorkloads.length})
                  </span>
                </button>
              </div>

              {activeTab && (
                <ManagerFanBaseDrilldown
                  activeTab={activeTab}
                  data={data}
                  onSelectFan={onSelectFan}
                />
              )}
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}
