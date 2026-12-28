"use client";

import { useMemo } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  Info,
  PhoneCall,
  TrendingUp,
  Users,
} from "lucide-react";
import type { DataFreshness, RepSummary, RepTeam } from "@/types/api";
import { formatLongDate, formatTimestampEt } from "@/components/format";

const TEAM_ORDER: readonly RepTeam[] = [
  "Season & Premium",
  "Group Sales",
  "Inside Sales",
];

interface HeaderProps {
  reps?: RepSummary[];
  repsLoading?: boolean;
  selectedRepId?: string;
  onSelectRep?: (repId: string) => void;
  freshness: DataFreshness | null;
}

export function Header({
  reps = [],
  repsLoading = false,
  selectedRepId = "ALL",
  onSelectRep,
  freshness,
}: HeaderProps) {
  const pathname = usePathname();
  const showRepSelector = typeof onSelectRep === "function";

  const repsByTeam = useMemo(() => {
    const grouped: Record<RepTeam, RepSummary[]> = {
      "Season & Premium": [],
      "Group Sales": [],
      "Inside Sales": [],
    };
    for (const rep of reps) {
      grouped[rep.team].push(rep);
    }
    for (const team of TEAM_ORDER) {
      grouped[team].sort((a, b) => a.name.localeCompare(b.name));
    }
    return grouped;
  }, [reps]);

  const isCallList = pathname === "/";
  const isPacing = pathname === "/pacing" || pathname.startsWith("/pacing/");
  const isInsights =
    pathname === "/insights" || pathname.startsWith("/insights/");

  const navLinkClass = (active: boolean) =>
    active
      ? "inline-flex items-center gap-1.5 rounded-md bg-white/15 px-3 py-1.5 text-xs font-semibold text-white ring-1 ring-white/20 transition"
      : "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:bg-white/10 hover:text-white focus:outline-none focus:ring-2 focus:ring-sky-400/50";

  return (
    <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#0b2545] text-white shadow-sm">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
        {/* Brand + Navigation */}
        <div className="flex flex-wrap items-center gap-4 sm:gap-6">
          <Link
            href="/"
            className="flex items-center gap-2.5 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400/60"
          >
            <div
              className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-500/20 text-sky-300 ring-1 ring-sky-400/30"
              aria-hidden="true"
            >
              <PhoneCall className="h-4 w-4" />
            </div>
            <div className="leading-tight">
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold tracking-tight text-white">
                  Playmaker
                </span>
                <span className="text-slate-500" aria-hidden="true">
                  ·
                </span>
                <span className="text-xs font-medium text-sky-200/90">
                  Bayport Breakers
                </span>
              </div>
              <p className="hidden text-[11px] text-slate-400 sm:block">
                Ticket Sales Intelligence
              </p>
            </div>
          </Link>

          <nav aria-label="Primary" className="flex items-center gap-1">
            <Link
              href="/"
              aria-current={isCallList ? "page" : undefined}
              className={navLinkClass(isCallList)}
            >
              <PhoneCall
                className={`h-3.5 w-3.5 ${isCallList ? "text-sky-300" : "text-slate-400"}`}
              />
              <span>Call List</span>
            </Link>

            <Link
              href="/pacing"
              aria-current={isPacing ? "page" : undefined}
              className={navLinkClass(isPacing)}
            >
              <TrendingUp
                className={`h-3.5 w-3.5 ${isPacing ? "text-sky-300" : "text-slate-400"}`}
              />
              <span>Game Pacing</span>
            </Link>

            <Link
              href="/insights"
              aria-current={isInsights ? "page" : undefined}
              className={navLinkClass(isInsights)}
            >
              <BarChart3
                className={`h-3.5 w-3.5 ${isInsights ? "text-sky-300" : "text-slate-400"}`}
              />
              <span>Director Insights</span>
            </Link>
          </nav>
        </div>

        {/* Rep Selector (optional) + Freshness Badge */}
        <div className="flex flex-wrap items-center gap-3">
          {showRepSelector && (
            <div className="relative flex items-center">
              <label htmlFor="rep-selector" className="sr-only">
                Select Sales Rep or Manager View
              </label>
              <Users
                className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-sky-300"
                aria-hidden="true"
              />
              <select
                id="rep-selector"
                value={selectedRepId}
                disabled={repsLoading && reps.length === 0}
                onChange={(e) => onSelectRep(e.target.value)}
                className="h-9 min-w-[220px] appearance-none rounded-lg border border-slate-700 bg-slate-900/75 py-1.5 pl-8 pr-8 text-xs font-medium text-white transition hover:border-sky-400/60 focus:border-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-400/40 disabled:opacity-60 sm:min-w-[250px] sm:text-sm"
              >
                <option value="ALL" className="bg-slate-900 text-white">
                  All Reps (Manager View)
                </option>
                {TEAM_ORDER.map((team) => {
                  const teamReps = repsByTeam[team];
                  if (teamReps.length === 0) return null;
                  return (
                    <optgroup
                      key={team}
                      label={team}
                      className="bg-slate-900 text-slate-300"
                    >
                      {teamReps.map((rep) => (
                        <option
                          key={rep.repId}
                          value={rep.repId}
                          className="bg-slate-900 text-white"
                        >
                          {rep.name} ({rep.callableFans} callable)
                        </option>
                      ))}
                    </optgroup>
                  );
                })}
              </select>
              <ChevronDown
                className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-slate-400"
                aria-hidden="true"
              />
            </div>
          )}

          <FreshnessBadge freshness={freshness} />
        </div>
      </div>
    </header>
  );
}

function FreshnessBadge({ freshness }: { freshness: DataFreshness | null }) {
  if (!freshness) {
    return (
      <div
        className="flex h-9 items-center gap-2 rounded-lg border border-slate-700/80 bg-slate-900/50 px-3 text-xs text-slate-400"
        aria-label="Loading data freshness"
      >
        <span className="h-2 w-2 animate-pulse rounded-full bg-slate-500" />
        <span>Checking data freshness…</span>
      </div>
    );
  }

  const isStale = freshness.isStale;
  const pillClasses = isStale
    ? "border-amber-400/40 bg-amber-500/15 text-amber-100 hover:bg-amber-500/20"
    : "border-emerald-400/30 bg-emerald-500/10 text-emerald-100 hover:bg-emerald-500/15";

  return (
    <div className="group relative">
      <button
        type="button"
        className={`flex h-9 items-center gap-2 rounded-lg border px-3 text-xs font-medium transition focus:outline-none focus:ring-2 focus:ring-sky-400/50 ${pillClasses}`}
        aria-label={`Data through ${formatLongDate(freshness.dataThroughDate)}, updated ${formatTimestampEt(freshness.lastSuccessAt)}`}
      >
        {isStale ? (
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-300" />
        ) : (
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-300" />
        )}
        <span className="tabular-nums whitespace-nowrap">
          Data through {formatLongDate(freshness.dataThroughDate)}
          <span className="hidden text-white/50 xl:inline"> · </span>
          <span className="hidden text-white/80 xl:inline">
            Updated {formatTimestampEt(freshness.lastSuccessAt)}
          </span>
        </span>
        {isStale && (
          <span className="rounded bg-amber-400/25 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-200">
            Stale
          </span>
        )}
        <Info className="h-3 w-3 shrink-0 opacity-70" aria-hidden="true" />
      </button>

      {/* Hover / Focus Tooltip */}
      <div
        role="tooltip"
        className="pointer-events-none invisible absolute right-0 top-full z-50 mt-2 w-80 rounded-xl border border-slate-200 bg-white p-3.5 text-left text-xs text-slate-700 opacity-0 shadow-lg transition-all duration-150 group-focus-within:pointer-events-auto group-focus-within:visible group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:visible group-hover:opacity-100"
      >
        <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-2">
          <span className="font-semibold text-slate-900">
            Nightly Data Pipeline Status
          </span>
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
              isStale
                ? "bg-amber-50 text-amber-800 ring-1 ring-amber-500/30"
                : "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-500/30"
            }`}
          >
            {isStale ? "Stale" : "Current"}
          </span>
        </div>

        <dl className="space-y-1.5 tabular-nums">
          <div className="flex justify-between gap-2">
            <dt className="text-slate-500">Activity through</dt>
            <dd className="font-medium text-slate-900">
              {formatLongDate(freshness.dataThroughDate)}
            </dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-slate-500">As-of reference</dt>
            <dd className="font-medium text-slate-900">
              {formatLongDate(freshness.asOfDate)}
            </dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-slate-500">Last successful load</dt>
            <dd className="font-medium text-slate-900">
              {formatTimestampEt(freshness.lastSuccessAt)}
            </dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-slate-500">Restatements applied</dt>
            <dd className="font-medium text-slate-900">
              {freshness.correctionsApplied}
            </dd>
          </div>
        </dl>

        {freshness.correctionsSummary && (
          <div className="mt-2.5 rounded-lg border border-sky-100 bg-sky-50/70 p-2 text-[11px] leading-relaxed text-slate-700">
            <span className="font-semibold text-sky-900">Restatement note: </span>
            {freshness.correctionsSummary}
          </div>
        )}
      </div>
    </div>
  );
}
