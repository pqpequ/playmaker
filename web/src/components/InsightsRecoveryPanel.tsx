"use client";

import { useMemo } from "react";
import Link from "next/link";
import { Mail, RotateCcw } from "lucide-react";
import type { InsightsResponse } from "@/types/api";

interface InsightsRecoveryPanelProps {
  recoverySignals: InsightsResponse["recoverySignals"];
}

export function InsightsRecoveryPanel({
  recoverySignals,
}: InsightsRecoveryPanelProps) {
  const maxCampaignClicks = useMemo(() => {
    if (recoverySignals.recentCampaignClicks.length === 0) return 1;
    return Math.max(
      1,
      ...recoverySignals.recentCampaignClicks.map((c) => c.clicks)
    );
  }, [recoverySignals.recentCampaignClicks]);

  return (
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
              {recoverySignals.lapsedCallableCount.toLocaleString()}
            </div>
            <div className="mt-1 text-xs text-slate-600">
              <strong className="font-semibold text-slate-900">
                {recoverySignals.lapsedHighSpend500Count.toLocaleString()}
              </strong>{" "}
              with ≥$500 prior spend
            </div>
          </div>

          <div className="rounded-xl border border-amber-200/80 bg-amber-50/50 p-3.5 tabular-nums">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-amber-900">
              Upcoming Refund Recovery
            </div>
            <div className="mt-1 text-2xl font-bold text-amber-900">
              {recoverySignals.refundedUpcomingFansCount.toLocaleString()}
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
          <span className="text-[11px] text-slate-500">Clicks &amp; Opens</span>
        </div>

        {recoverySignals.recentCampaignClicks.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-500">
            No recent campaign engagement recorded.
          </p>
        ) : (
          <ul className="space-y-3">
            {recoverySignals.recentCampaignClicks.map((camp) => {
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
  );
}
