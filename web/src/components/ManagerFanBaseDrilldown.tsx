"use client";

import { ChevronRight, MousePointerClick } from "lucide-react";
import type {
  InsightsResponse,
  LeadershipFanPreview,
  RepTeam,
} from "@/types/api";
import {
  formatDateTimeEt,
  formatUsd,
  getStageBadgeClass,
} from "@/components/format";

export type ManagerDrilldownTab = "whitespace" | "unassigned" | "coverage" | null;

const TEAM_ORDER: readonly RepTeam[] = [
  "Season & Premium",
  "Group Sales",
  "Inside Sales",
];

interface ManagerFanBaseDrilldownProps {
  activeTab: Exclude<ManagerDrilldownTab, null>;
  data: InsightsResponse;
  onSelectFan: (fanId: string) => void;
}

export function ManagerFanBaseDrilldown({
  activeTab,
  data,
  onSelectFan,
}: ManagerFanBaseDrilldownProps) {
  if (activeTab === "whitespace") {
    return (
      <LeadershipFanTable
        title="Top Whitespace Buyers (Not in CRM — Highest Lifetime Spend)"
        fans={data.whitespaceBuyers.topWhitespaceBuyers}
        showPhoneAndStage={false}
        onSelectFan={onSelectFan}
      />
    );
  }

  if (activeTab === "unassigned") {
    return (
      <LeadershipFanTable
        title="Top Unassigned CRM Fans (Callable — Highest Recent Intent & Spend)"
        fans={data.unassignedPool.topUnassignedFans}
        showPhoneAndStage={true}
        onSelectFan={onSelectFan}
      />
    );
  }

  return <RepCoverageTable workloads={data.repWorkloads} />;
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
                {showPhoneAndStage && (
                  <th className="px-3 py-2">Stage &amp; Phone</th>
                )}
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
