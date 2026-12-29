"use client";

import {
  CheckCircle2,
  EyeOff,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import type { CallListChipCounts, FilterChip } from "@/types/api";
import { formatShortDate } from "@/components/format";

const FILTER_CHIPS: ReadonlyArray<{ key: FilterChip; label: string }> = [
  { key: "all", label: "All" },
  { key: "hot_clickers", label: "Hot Email Clickers" },
  { key: "partial_gaps", label: "Partial Plan Gaps" },
  { key: "group_accounts", label: "Group Accounts" },
  { key: "refund_recovery", label: "Refund Recovery" },
  { key: "overdue_touch", label: "Overdue Touch" },
];

interface CallListToolbarProps {
  activeChip: FilterChip;
  onChipChange: (chip: FilterChip) => void;
  chipCounts: CallListChipCounts | null;
  search: string;
  onSearchChange: (value: string) => void;
  showSessionTracker: boolean;
  calledCountForGame: number;
  totalCalledInSession: number;
  dataThroughDate: string | null;
  hideCalled: boolean;
  hiddenOnPageCount: number;
  onToggleHideCalled?: () => void;
  onClearCalled?: () => void;
}

export function CallListToolbar({
  activeChip,
  onChipChange,
  chipCounts,
  search,
  onSearchChange,
  showSessionTracker,
  calledCountForGame,
  totalCalledInSession,
  dataThroughDate,
  hideCalled,
  hiddenOnPageCount,
  onToggleHideCalled,
  onClearCalled,
}: CallListToolbarProps) {
  return (
    <div className="space-y-3">
      {/* Filter Chips + Search */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div
          role="tablist"
          aria-label="Filter call list"
          className="flex flex-wrap items-center gap-1.5"
        >
          {FILTER_CHIPS.map((chip) => {
            const isActive = activeChip === chip.key;
            const count = chipCounts?.[chip.key];
            const isEmpty = count === 0 && !isActive;

            return (
              <button
                key={chip.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => onChipChange(chip.key)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition focus:outline-none focus:ring-2 focus:ring-sky-500/40 ${
                  isActive
                    ? "border-[#0b2545] bg-[#0b2545] text-white shadow-xs"
                    : isEmpty
                      ? "border-slate-200 bg-white text-slate-400 hover:border-slate-300 hover:text-slate-600"
                      : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                }`}
              >
                <span>{chip.label}</span>
                {count !== undefined && (
                  <span
                    className={`rounded-full px-1.5 py-0.25 text-[11px] font-semibold tabular-nums ${
                      isActive
                        ? "bg-white/20 text-white"
                        : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {count.toLocaleString()}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="relative w-full lg:w-72">
          <label htmlFor="call-list-search" className="sr-only">
            Search fans by name, company, or email
          </label>
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            id="call-list-search"
            type="search"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search name, company, email…"
            className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-8 text-sm text-slate-900 placeholder:text-slate-400 transition focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/30"
          />
          {search.length > 0 && (
            <button
              type="button"
              onClick={() => onSearchChange("")}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Session Call Tracker Bar */}
      {showSessionTracker && (
        <div
          aria-label="Session call tracker"
          className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-slate-200/90 bg-white px-3.5 py-2 text-xs shadow-2xs"
        >
          <div className="flex flex-wrap items-center gap-2">
            <CheckCircle2
              className={`h-4 w-4 shrink-0 ${
                calledCountForGame > 0 ? "text-emerald-600" : "text-slate-400"
              }`}
              aria-hidden="true"
            />
            <span className="font-semibold text-slate-900 tabular-nums">
              {calledCountForGame.toLocaleString()} called in session
            </span>
            <span
              className="hidden text-slate-300 sm:inline"
              aria-hidden="true"
            >
              ·
            </span>
            <span className="text-[11px] text-slate-500">
              Resets on data refresh
              {dataThroughDate
                ? ` (data through ${formatShortDate(dataThroughDate)})`
                : ""}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {onToggleHideCalled && (
              <button
                type="button"
                aria-pressed={hideCalled}
                onClick={onToggleHideCalled}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition focus:outline-none focus:ring-2 focus:ring-sky-500/40 ${
                  hideCalled
                    ? "border-[#0b2545] bg-[#0b2545] text-white"
                    : "border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 hover:bg-slate-100"
                }`}
              >
                <EyeOff className="h-3 w-3" />
                <span>
                  Hide called
                  {hideCalled && hiddenOnPageCount > 0
                    ? ` (${hiddenOnPageCount})`
                    : ""}
                </span>
              </button>
            )}

            {onClearCalled &&
              (calledCountForGame > 0 || totalCalledInSession > 0) && (
                <button
                  type="button"
                  onClick={onClearCalled}
                  title="Clear all checked calls in this session"
                  className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500/40"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Reset</span>
                </button>
              )}
          </div>
        </div>
      )}
    </div>
  );
}
