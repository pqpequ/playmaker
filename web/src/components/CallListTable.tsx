"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Award,
  Building2,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  EyeOff,
  FilterX,
  Loader2,
  MailWarning,
  Phone,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import type {
  ApiErrorResponse,
  CallListItem,
  CallListMode,
  CallListResponse,
  CallOutcomeRecord,
  CallOutcomeStatus,
  CreateCallOutcomeRequest,
  FilterChip,
  GameSummary,
  ScoreBreakdown,
} from "@/types/api";
import {
  CALL_OUTCOME_OPTIONS,
  computeSnoozeDate,
  formatDaysUntil,
  formatLongDate,
  formatOutcomeLabel,
  formatPuckDrop,
  formatRelativeDays,
  formatShortDate,
  formatStageLabel,
  formatTimestampEt,
  formatUsd,
  getAttainmentBadgeClass,
  getOutcomeBadgeClass,
  getScorePillClass,
  getStageBadgeClass,
} from "@/components/format";
import {
  countCalledForGame,
  makeSessionCallKey,
} from "@/components/sessionCallTracker";

const FILTER_CHIPS: ReadonlyArray<{ key: FilterChip; label: string }> = [
  { key: "all", label: "All" },
  { key: "hot_clickers", label: "Hot Email Clickers" },
  { key: "partial_gaps", label: "Partial Plan Gaps" },
  { key: "group_accounts", label: "Group Accounts" },
  { key: "refund_recovery", label: "Refund Recovery" },
  { key: "overdue_touch", label: "Overdue Touch" },
];

interface CallListTableProps {
  data: CallListResponse | null;
  selectedGame: GameSummary | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  activeChip: FilterChip;
  onChipChange: (chip: FilterChip) => void;
  search: string;
  onSearchChange: (value: string) => void;
  onSelectFan: (fanId: string) => void;
  selectedFanId: string | null;
  pageOffset: number;
  pageLimit: number;
  onPageChange: (nextOffset: number) => void;
  activeRepId?: string;
  onOutcomeLogged?: (outcome: CallOutcomeRecord) => void;
  calledMap?: Record<string, string>;
  onToggleCalled?: (fanId: string) => void;
  hideCalled?: boolean;
  onToggleHideCalled?: () => void;
  onClearCalled?: () => void;
}

export function CallListTable({
  data,
  selectedGame,
  loading,
  error,
  onRetry,
  activeChip,
  onChipChange,
  search,
  onSearchChange,
  onSelectFan,
  selectedFanId,
  pageOffset,
  pageLimit,
  onPageChange,
  activeRepId,
  onOutcomeLogged,
  calledMap = {},
  onToggleCalled,
  hideCalled = false,
  onToggleHideCalled,
  onClearCalled,
}: CallListTableProps) {
  const [copiedFanId, setCopiedFanId] = useState<string | null>(null);
  const [pinnedScoreFanId, setPinnedScoreFanId] = useState<string | null>(null);
  const [openOutcomeFanId, setOpenOutcomeFanId] = useState<string | null>(null);
  const [savingOutcomeFanId, setSavingOutcomeFanId] = useState<string | null>(
    null
  );
  const [outcomeError, setOutcomeError] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPinnedScoreFanId(null);
        setOpenOutcomeFanId(null);
      }
    };
    const handleDocClick = () => {
      setPinnedScoreFanId(null);
      setOpenOutcomeFanId(null);
    };
    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("click", handleDocClick);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("click", handleDocClick);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleCopyPhone = async (fanId: string, phone: string) => {
    try {
      await navigator.clipboard.writeText(phone);
      setCopiedFanId(fanId);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => {
        setCopiedFanId((prev) => (prev === fanId ? null : prev));
      }, 1800);
    } catch {
      // Clipboard API unavailable in non-secure context; ignore gracefully
    }
  };

  const game = data?.game ?? selectedGame;

  const handleQuickOutcome = async (
    item: CallListItem,
    status: CallOutcomeStatus
  ) => {
    if (!game) return;
    setSavingOutcomeFanId(item.fanId);
    setOutcomeError(null);

    const payload: CreateCallOutcomeRequest = {
      fanId: item.fanId,
      gameId: game.gameId,
      repId:
        activeRepId && activeRepId !== "ALL"
          ? activeRepId
          : item.assignedRepId,
      status,
      snoozeUntil:
        status === "snooze"
          ? computeSnoozeDate(data?.freshness.asOfDate, 7)
          : null,
    };

    try {
      const res = await fetch("/api/call-outcomes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        let message = `Unable to save outcome (${res.status}).`;
        try {
          const errBody = (await res.json()) as Partial<ApiErrorResponse>;
          if (errBody.error?.message) message = errBody.error.message;
        } catch {
          // ignore
        }
        throw new Error(message);
      }
      const raw = (await res.json()) as
        | CallOutcomeRecord
        | { outcome: CallOutcomeRecord };
      const saved: CallOutcomeRecord = "outcome" in raw ? raw.outcome : raw;
      onOutcomeLogged?.(saved);
      setOpenOutcomeFanId(null);
    } catch (err: unknown) {
      setOutcomeError(
        err instanceof Error ? err.message : "Failed to save call outcome."
      );
    } finally {
      setSavingOutcomeFanId((prev) => (prev === item.fanId ? null : prev));
    }
  };
  const items = data?.items ?? [];
  const activeGameId = game?.gameId ?? null;
  const calledCountForGame = countCalledForGame(calledMap, activeGameId);
  const totalCalledInSession = Object.keys(calledMap).length;
  const visibleItems =
    hideCalled && activeGameId
      ? items.filter(
          (item) => !(makeSessionCallKey(activeGameId, item.fanId) in calledMap)
        )
      : items;
  const hiddenOnPageCount = items.length - visibleItems.length;

  const total = data?.total ?? 0;
  const isManagerView = data?.rep === null;
  const showStart = total === 0 ? 0 : pageOffset + 1;
  const showEnd = Math.min(pageOffset + items.length, total);
  const currentPage = Math.floor(pageOffset / pageLimit) + 1;
  const totalPages = Math.max(1, Math.ceil(total / pageLimit));
  const hasPrev = pageOffset > 0;
  const hasNext = pageOffset + pageLimit < total;

  return (
    <div className="space-y-4">
      {/* Selected Game Context Strip */}
      {game ? (
        <GameContextStrip
          game={game}
          callableTotal={data?.chipCounts.all ?? null}
          scopeLabel={
            data ? (data.rep ? `${data.rep.name} · ${data.rep.team}` : "All Assigned Reps") : null
          }
        />
      ) : loading ? (
        <div className="h-[104px] animate-pulse rounded-xl border border-slate-200 bg-white p-4" />
      ) : null}

      {/* STH Add-On / Upgrade Mode Banner */}
      {data?.mode === "sth_addon" && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-xl border border-sky-200 bg-sky-50/90 px-4 py-3 text-sky-950"
        >
          <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-sky-600/15 text-sky-700">
            <Award className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0 text-sm">
            <p className="font-semibold text-sky-950">
              STH Add-On / Upgrade Mode Active
            </p>
            <p className="mt-0.5 text-xs leading-relaxed text-sky-900/85">
              Your Season Ticket Holders already hold seats for this game. Ranked
              by Club upgrade headroom, guest seat add-on potential, and recent
              email engagement.
            </p>
          </div>
        </div>
      )}

      {/* Filter Chips + Search Toolbar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div
          role="tablist"
          aria-label="Filter call list"
          className="flex flex-wrap items-center gap-1.5"
        >
          {FILTER_CHIPS.map((chip) => {
            const isActive = activeChip === chip.key;
            const count = data?.chipCounts[chip.key];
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

        {/* Search Input */}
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
      {onToggleCalled && (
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
            <span className="hidden text-slate-300 sm:inline" aria-hidden="true">
              ·
            </span>
            <span className="text-[11px] text-slate-500">
              Resets on data refresh
              {data?.freshness.dataThroughDate
                ? ` (data through ${formatShortDate(data.freshness.dataThroughDate)})`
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

      {/* Error Banner */}
      {(error || outcomeError) && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900"
        >
          <div className="flex items-center gap-2.5">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
            <span>{error ?? outcomeError}</span>
          </div>
          {error ? (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setOutcomeError(null)}
              className="rounded-lg border border-rose-300 bg-white px-2.5 py-1 text-xs font-semibold text-rose-800 hover:bg-rose-50"
            >
              Dismiss
            </button>
          )}
        </div>
      )}

      {/* Ranked Call Sheet Table Card */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="overflow-x-auto lg:overflow-visible">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <th scope="col" className="w-11 py-3 pl-3.5 pr-1 text-center">
                  <span className="sr-only">Called in session</span>
                  <Check className="mx-auto h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                </th>
                <th scope="col" className="w-20 py-3 pl-2 pr-2">
                  Score
                </th>
                <th scope="col" className="min-w-[230px] px-3 py-3">
                  Fan &amp; Context
                </th>
                <th scope="col" className="min-w-[185px] px-3 py-3">
                  Phone
                </th>
                <th scope="col" className="min-w-[250px] px-3 py-3">
                  Why Call Now
                </th>
                <th scope="col" className="min-w-[130px] px-3 py-3">
                  Outcome
                </th>
                <th
                  scope="col"
                  className="min-w-[170px] py-3 pl-3 pr-4 text-right"
                >
                  Spend &amp; Activity
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                Array.from({ length: 10 }).map((_, i) => (
                  <tr key={i} className="animate-pulse">
                    <td className="py-3.5 pl-3.5 pr-1">
                      <div className="mx-auto h-5 w-5 rounded-full bg-slate-200" />
                    </td>
                    <td className="py-3.5 pl-2 pr-2">
                      <div className="h-7 w-12 rounded-full bg-slate-200" />
                    </td>
                    <td className="px-3 py-3.5">
                      <div className="h-4 w-36 rounded bg-slate-200" />
                      <div className="mt-1.5 flex gap-1.5">
                        <div className="h-4 w-24 rounded-full bg-slate-100" />
                        <div className="h-4 w-16 rounded-full bg-slate-100" />
                      </div>
                    </td>
                    <td className="px-3 py-3.5">
                      <div className="h-4 w-32 rounded bg-slate-200" />
                    </td>
                    <td className="px-3 py-3.5">
                      <div className="h-4 w-60 rounded bg-slate-200" />
                    </td>
                    <td className="px-3 py-3.5">
                      <div className="h-6 w-20 rounded-full bg-slate-100" />
                    </td>
                    <td className="py-3.5 pl-3 pr-4">
                      <div className="ml-auto h-4 w-24 rounded bg-slate-200" />
                      <div className="ml-auto mt-1.5 h-3 w-20 rounded bg-slate-100" />
                    </td>
                  </tr>
                ))
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-14 text-center">
                    <div className="mx-auto flex max-w-sm flex-col items-center">
                      <div className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                        <FilterX className="h-5 w-5" />
                      </div>
                      <p className="mt-3 text-sm font-semibold text-slate-900">
                        No matching fans in this view
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-slate-500">
                        {search.trim() || activeChip !== "all"
                          ? "Try clearing your active filter chip or search query to see all eligible fans for this game."
                          : "No callable fans matched this game and rep book."}
                      </p>
                      {(search.trim() || activeChip !== "all") && (
                        <button
                          type="button"
                          onClick={() => {
                            onChipChange("all");
                            onSearchChange("");
                          }}
                          className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#0b2545] px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-800"
                        >
                          Reset filters
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : visibleItems.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-14 text-center">
                    <div className="mx-auto flex max-w-sm flex-col items-center">
                      <div className="flex h-11 w-11 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
                        <CheckCircle2 className="h-5 w-5" />
                      </div>
                      <p className="mt-3 text-sm font-semibold text-slate-900">
                        All {items.length} fans on this page are marked called
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-slate-500">
                        Advance to the next page to keep dialing, or turn off
                        &ldquo;Hide called&rdquo; to review checked fans.
                      </p>
                      {onToggleHideCalled && (
                        <button
                          type="button"
                          onClick={onToggleHideCalled}
                          className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#0b2545] px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-800"
                        >
                          Show called fans
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                visibleItems.map((item, idx) => {
                  const isSelected = item.fanId === selectedFanId;
                  const openUpward =
                    visibleItems.length > 4 && idx >= visibleItems.length - 3;
                  const calledAt = activeGameId
                    ? (calledMap[makeSessionCallKey(activeGameId, item.fanId)] ??
                      null)
                    : null;

                  return (
                    <CallListRow
                      key={item.fanId}
                      item={item}
                      isSelected={isSelected}
                      isManagerView={isManagerView}
                      openUpward={openUpward}
                      calledAt={calledAt}
                      onToggleCalled={
                        onToggleCalled
                          ? () => onToggleCalled(item.fanId)
                          : undefined
                      }
                      isPinned={pinnedScoreFanId === item.fanId}
                      onTogglePin={() => {
                        setOpenOutcomeFanId(null);
                        setPinnedScoreFanId((prev) =>
                          prev === item.fanId ? null : item.fanId
                        );
                      }}
                      isOutcomeOpen={openOutcomeFanId === item.fanId}
                      isSavingOutcome={savingOutcomeFanId === item.fanId}
                      onToggleOutcome={() => {
                        setPinnedScoreFanId(null);
                        setOpenOutcomeFanId((prev) =>
                          prev === item.fanId ? null : item.fanId
                        );
                      }}
                      onLogOutcome={(status) => handleQuickOutcome(item, status)}
                      isCopied={copiedFanId === item.fanId}
                      onCopyPhone={handleCopyPhone}
                      onSelectFan={onSelectFan}
                    />
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        {!loading && total > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/60 px-4 py-3 text-xs text-slate-600">
            <div className="tabular-nums">
              Showing{" "}
              <span className="font-semibold text-slate-900">
                {showStart.toLocaleString()}–{showEnd.toLocaleString()}
              </span>{" "}
              of{" "}
              <span className="font-semibold text-slate-900">
                {total.toLocaleString()}
              </span>{" "}
              callable {total === 1 ? "fan" : "fans"}
            </div>

            <div className="flex items-center gap-2">
              <span className="tabular-nums text-slate-500">
                Page {currentPage} of {totalPages}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={!hasPrev}
                  onClick={() => onPageChange(Math.max(0, pageOffset - pageLimit))}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Previous
                </button>
                <button
                  type="button"
                  disabled={!hasNext}
                  onClick={() => onPageChange(pageOffset + pageLimit)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  Next
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function GameContextStrip({
  game,
  callableTotal,
  scopeLabel,
}: {
  game: GameSummary;
  callableTotal: number | null;
  scopeLabel: string | null;
}) {
  const attainmentClass = getAttainmentBadgeClass(game.revenueAttainmentPct);

  return (
    <section
      aria-label="Selected game summary"
      className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
    >
      <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
        {/* Game Identity */}
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg font-bold tracking-tight text-slate-900">
              vs. {game.opponent}
            </h1>
            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600 tabular-nums">
              {game.gameId}
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${attainmentClass}`}
            >
              {game.revenueAttainmentPct.toFixed(1)}% of rev plan
            </span>
            {game.wasRescheduled && (
              <span
                title={
                  game.originalGameDate
                    ? `Originally scheduled for ${formatLongDate(game.originalGameDate)}`
                    : "Rescheduled game"
                }
                className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900 ring-1 ring-inset ring-amber-500/30"
              >
                <CalendarClock className="h-3.5 w-3.5 text-amber-700" />
                Rescheduled
                {game.originalGameDate
                  ? ` from ${formatShortDate(game.originalGameDate)}`
                  : ""}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-600 tabular-nums">
            {game.dayName}, {formatLongDate(game.gameDate)} ·{" "}
            {formatPuckDrop(game.puckDropLocal)} ET ·{" "}
            <span className="font-semibold text-slate-800">
              {formatDaysUntil(game.daysUntilGame)}
            </span>
            {game.daysUntilGame > 1 && " until puck drop"}
          </p>
        </div>

        {/* 4 Tabular KPI Blocks */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:gap-6">
          <div className="border-l-2 border-slate-200 pl-3">
            <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
              Paid Seats vs. Plan
            </div>
            <div className="mt-0.5 text-sm font-bold text-slate-900 tabular-nums">
              {game.paidSeatsSold.toLocaleString()}{" "}
              <span className="font-normal text-slate-400">
                / {game.ticketsPlan.toLocaleString()}
              </span>
            </div>
            <div className="text-[11px] text-slate-500 tabular-nums">
              {game.compSeatsIssued.toLocaleString()} comp seats issued
            </div>
          </div>

          <div className="border-l-2 border-slate-200 pl-3">
            <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
              Revenue vs. Plan
            </div>
            <div className="mt-0.5 text-sm font-bold text-slate-900 tabular-nums">
              {formatUsd(game.netRevenueUsd)}{" "}
              <span className="font-normal text-slate-400">
                / {formatUsd(game.revenuePlanUsd)}
              </span>
            </div>
            <div className="text-[11px] text-slate-500 tabular-nums">
              {game.capacityUtilizationPct.toFixed(1)}% arena capacity
            </div>
          </div>

          <div className="border-l-2 border-slate-200 pl-3">
            <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
              Revenue Gap
            </div>
            <div
              className={`mt-0.5 text-sm font-bold tabular-nums ${
                game.revenueGapUsd > 0 ? "text-rose-700" : "text-emerald-700"
              }`}
            >
              {game.revenueGapUsd > 0
                ? `-${formatUsd(game.revenueGapUsd)}`
                : `+${formatUsd(Math.abs(game.revenueGapUsd))}`}
            </div>
            <div className="text-[11px] text-slate-500 tabular-nums">
              +{game.recent7dPaidSeats.toLocaleString()} seats (7d)
            </div>
          </div>

          <div className="border-l-2 border-sky-500/70 pl-3">
            <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
              Callable Queue
            </div>
            <div className="mt-0.5 text-sm font-bold text-slate-900 tabular-nums">
              {callableTotal !== null ? callableTotal.toLocaleString() : "—"}{" "}
              <span className="text-xs font-normal text-slate-500">fans</span>
            </div>
            <div className="truncate text-[11px] text-slate-500">
              {scopeLabel ?? "Loading scope…"}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

interface CallListRowProps {
  item: CallListItem;
  isSelected: boolean;
  isManagerView: boolean;
  openUpward: boolean;
  calledAt: string | null;
  onToggleCalled?: () => void;
  isPinned: boolean;
  onTogglePin: () => void;
  isOutcomeOpen: boolean;
  isSavingOutcome: boolean;
  onToggleOutcome: () => void;
  onLogOutcome: (status: CallOutcomeStatus) => void;
  isCopied: boolean;
  onCopyPhone: (fanId: string, phone: string) => void;
  onSelectFan: (fanId: string) => void;
}

function CallListRow({
  item,
  isSelected,
  isManagerView,
  openUpward,
  calledAt,
  onToggleCalled,
  isPinned,
  onTogglePin,
  isOutcomeOpen,
  isSavingOutcome,
  onToggleOutcome,
  onLogOutcome,
  isCopied,
  onCopyPhone,
  onSelectFan,
}: CallListRowProps) {
  const displayName = item.fullName?.trim() || item.email;
  const phoneToDial = item.phoneE164 ?? item.phoneDisplay;
  const phoneLabel = item.phoneDisplay ?? item.phoneE164;
  const reasonParts = item.reason.split(" · ");
  const isCalled = calledAt !== null;

  return (
    <tr
      onClick={() => onSelectFan(item.fanId)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelectFan(item.fanId);
        }
      }}
      tabIndex={0}
      role="button"
      aria-label={`Open details for ${displayName}, score ${item.score}${isCalled ? ", marked called in session" : ""}`}
      className={`group cursor-pointer transition-colors focus:bg-sky-50/70 focus:outline-none ${
        isSelected
          ? "bg-sky-50/80"
          : isCalled
            ? "bg-slate-50/70 opacity-65 hover:bg-slate-100/70 hover:opacity-90"
            : "hover:bg-slate-50/90"
      }`}
    >
      {/* Column 0: Session Called Check Button */}
      <td
        className="py-3.5 pl-3.5 pr-1 text-center align-top"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          role="checkbox"
          aria-checked={isCalled}
          aria-label={
            isCalled
              ? `Unmark ${displayName} as called in session`
              : `Mark ${displayName} as called in session`
          }
          title={
            isCalled
              ? `Marked called (${formatTimestampEt(calledAt)}) — click to undo`
              : "Mark as called in this session"
          }
          onClick={(e) => {
            e.stopPropagation();
            onToggleCalled?.();
          }}
          className={`mt-0.5 inline-flex h-6 w-6 items-center justify-center rounded-full border transition focus:outline-none focus:ring-2 focus:ring-emerald-500/40 ${
            isCalled
              ? "border-emerald-600 bg-emerald-600 text-white shadow-2xs hover:bg-emerald-700"
              : "border-slate-300 bg-white text-transparent hover:border-emerald-500 hover:bg-emerald-50/70 hover:text-emerald-600"
          }`}
        >
          <Check className="h-3.5 w-3.5 stroke-[2.5]" />
        </button>
      </td>

      {/* Column 1: Score Pill + 5-Bar Breakdown Popover */}
      <td className="relative py-3.5 pl-2 pr-2 align-top">
        <div
          className="group/score relative inline-block"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onTogglePin();
            }}
            aria-expanded={isPinned}
            aria-label={`Priority score ${item.score} out of 100. Inspect breakdown`}
            className={`inline-flex min-w-[46px] items-center justify-center rounded-full px-2.5 py-1 text-xs font-bold tabular-nums transition focus:outline-none focus:ring-2 focus:ring-sky-500/50 ${getScorePillClass(item.score)}`}
          >
            {item.score}
          </button>

          <ScoreBreakdownPopover
            breakdown={item.scoreBreakdown}
            mode={item.mode}
            reason={item.reason}
            isPinned={isPinned}
            openUpward={openUpward}
          />
        </div>
      </td>

      {/* Column 2: Fan & Context */}
      <td className="px-3 py-3.5 align-top">
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={`font-semibold ${
              isCalled
                ? "text-slate-500 line-through decoration-slate-400"
                : "text-slate-900 group-hover:text-[#0b2545]"
            }`}
          >
            {displayName}
          </span>
          {item.holdsTargetGame && (
            <span
              title="Already holds seats for this game — Guest Add-On / Upgrade"
              className="rounded-full bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700 ring-1 ring-inset ring-sky-600/20"
            >
              Add-On
            </span>
          )}
        </div>

        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
          {item.company && (
            <span className="inline-flex items-center gap-1 font-medium text-slate-700">
              <Building2 className="h-3 w-3 shrink-0 text-slate-400" />
              {item.company}
            </span>
          )}

          {item.crmStage && (
            <span
              title={
                item.crmStage === "Single Game Buyer" && item.gamesPurchasedCount >= 2
                  ? `CRM stage: Single Game Buyer (à-la-carte buyer across ${item.gamesPurchasedCount} games)`
                  : `CRM stage: ${item.crmStage}`
              }
              className={`rounded-full px-2 py-0.25 text-[11px] font-medium ${getStageBadgeClass(item.crmStage)}`}
            >
              {formatStageLabel(item.crmStage, item.gamesPurchasedCount)}
            </span>
          )}

          {item.recentlyTouchedDays !== null && (
            <span
              title="Recently touched in CRM — soft cooldown applied (-5 pts)"
              className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.25 text-[11px] font-semibold text-amber-800 ring-1 ring-inset ring-amber-600/25 tabular-nums"
            >
              <Clock className="h-3 w-3 shrink-0 text-amber-600" />
              Touched{" "}
              {item.recentlyTouchedDays === 0
                ? "today"
                : `${item.recentlyTouchedDays}d ago`}
            </span>
          )}

          {item.emailUnsubscribed && (
            <span
              title="Unsubscribed from marketing email — phone outreach OK"
              className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-1.5 py-0.25 text-[10px] font-medium text-slate-600 ring-1 ring-inset ring-slate-300/70"
            >
              <MailWarning className="h-2.5 w-2.5 text-slate-500" />
              Email Unsub
            </span>
          )}

          {!item.emailUnsubscribed && item.emailBounced && (
            <span
              title="Recent email bounce — phone outreach OK"
              className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-1.5 py-0.25 text-[10px] font-medium text-slate-600 ring-1 ring-inset ring-slate-300/70"
            >
              Email Bounced
            </span>
          )}
        </div>

        {isManagerView && item.assignedRepName && (
          <div className="mt-1 text-[11px] text-slate-500">
            Rep: <span className="font-medium text-slate-600">{item.assignedRepName}</span>
          </div>
        )}
      </td>

      {/* Column 3: Phone (Click-to-Dial + 1-Click Copy) */}
      <td
        className="px-3 py-3.5 align-top"
        onClick={(e) => e.stopPropagation()}
      >
        {phoneToDial && phoneLabel ? (
          <div className="flex items-center gap-1.5">
            <a
              href={`tel:${phoneToDial}`}
              className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 text-sm font-medium text-[#0b2545] tabular-nums transition hover:bg-sky-50 hover:text-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-500/40"
              title={`Call ${displayName}`}
            >
              <Phone className="h-3.5 w-3.5 shrink-0 text-sky-600" />
              <span>{phoneLabel}</span>
            </a>
            <button
              type="button"
              onClick={() => onCopyPhone(item.fanId, phoneLabel)}
              aria-label={`Copy phone number ${phoneLabel}`}
              title={isCopied ? "Copied!" : "Copy phone number"}
              className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-1 text-[11px] font-medium transition focus:outline-none focus:ring-2 focus:ring-sky-500/40 ${
                isCopied
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : "border-slate-200 bg-white text-slate-500 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-800"
              }`}
            >
              {isCopied ? (
                <>
                  <Check className="h-3 w-3" />
                  <span>Copied</span>
                </>
              ) : (
                <Copy className="h-3 w-3" />
              )}
            </button>
          </div>
        ) : (
          <span className="text-xs text-slate-400">No phone</span>
        )}
      </td>

      {/* Column 4: Why Call Now */}
      <td className="px-3 py-3.5 align-top">
        <p className="text-sm leading-snug text-slate-800">
          {reasonParts.map((part, index) => (
            <span key={index}>
              {index > 0 && (
                <span className="mx-1.5 text-slate-300" aria-hidden="true">
                  ·
                </span>
              )}
              <span className={index === 0 ? "font-semibold text-slate-900" : "text-slate-700"}>
                {part}
              </span>
            </span>
          ))}
        </p>
      </td>

      {/* Column 5: Quick Call Outcome */}
      <td
        className="relative px-3 py-3.5 align-top"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative inline-block">
          <button
            type="button"
            disabled={isSavingOutcome}
            aria-expanded={isOutcomeOpen}
            aria-label={
              item.latestOutcome
                ? `Call outcome: ${formatOutcomeLabel(item.latestOutcome.status)}. Click to update`
                : `Log call outcome for ${displayName}`
            }
            onClick={(e) => {
              e.stopPropagation();
              onToggleOutcome();
            }}
            title={
              item.latestOutcome?.notes
                ? `Note: ${item.latestOutcome.notes}`
                : item.latestOutcome?.snoozeUntil
                  ? `Snoozed until ${formatShortDate(item.latestOutcome.snoozeUntil)}`
                  : "Log call disposition"
            }
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition focus:outline-none focus:ring-2 focus:ring-sky-500/40 disabled:opacity-60 ${
              item.latestOutcome
                ? getOutcomeBadgeClass(item.latestOutcome.status)
                : "border border-dashed border-slate-300 bg-white text-slate-500 hover:border-slate-400 hover:bg-slate-50 hover:text-slate-800"
            }`}
          >
            {isSavingOutcome ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : item.latestOutcome ? (
              <>
                <span>{formatOutcomeLabel(item.latestOutcome.status)}</span>
                <ChevronDown className="h-3 w-3 opacity-70" />
              </>
            ) : (
              <>
                <Plus className="h-3 w-3" />
                <span>Log</span>
              </>
            )}
          </button>

          {item.latestOutcome?.status === "snooze" &&
            item.latestOutcome.snoozeUntil && (
              <div className="mt-0.5 text-[10px] text-amber-800 tabular-nums">
                until {formatShortDate(item.latestOutcome.snoozeUntil)}
              </div>
            )}

          {isOutcomeOpen && (
            <div
              role="menu"
              aria-label="Select call outcome"
              className={`absolute right-0 z-40 w-44 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl ${
                openUpward ? "bottom-full mb-1.5" : "top-full mt-1.5"
              }`}
            >
              <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Log Disposition
              </div>
              {CALL_OUTCOME_OPTIONS.map((opt) => {
                const isCurrent = item.latestOutcome?.status === opt.status;
                return (
                  <button
                    key={opt.status}
                    type="button"
                    role="menuitem"
                    disabled={isSavingOutcome}
                    onClick={(e) => {
                      e.stopPropagation();
                      onLogOutcome(opt.status);
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition hover:bg-slate-100 ${
                      isCurrent
                        ? "bg-sky-50 font-semibold text-[#0b2545]"
                        : "text-slate-700"
                    }`}
                  >
                    <span>{opt.label}</span>
                    {isCurrent && <Check className="h-3.5 w-3.5 text-sky-600" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </td>

      {/* Column 6: Spend & Activity */}
      <td className="py-3.5 pl-3 pr-4 text-right align-top">
        <div className="flex items-center justify-end gap-2">
          <div>
            <div className="text-sm font-semibold text-slate-900 tabular-nums">
              {formatUsd(item.lifetimeNetRevenueUsd)}
              <span className="ml-1.5 text-xs font-normal text-slate-500">
                · {item.gamesPurchasedCount}{" "}
                {item.gamesPurchasedCount === 1 ? "game" : "games"}
              </span>
            </div>
            <div className="mt-0.5 text-xs text-slate-500 tabular-nums">
              Last CRM: {formatRelativeDays(item.daysSinceLastCrmActivity)}
            </div>
          </div>
          <ChevronRight
            className="h-4 w-4 shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-slate-500"
            aria-hidden="true"
          />
        </div>
      </td>
    </tr>
  );
}

function ScoreBreakdownPopover({
  breakdown,
  mode,
  reason,
  isPinned,
  openUpward,
}: {
  breakdown: ScoreBreakdown;
  mode: CallListMode;
  reason: string;
  isPinned: boolean;
  openUpward: boolean;
}) {
  const fitLabel = mode === "sth_addon" ? "STH Scale" : "Game Fit";
  const rows: ReadonlyArray<{
    label: string;
    value: number;
    max: number;
    isCadence?: boolean;
  }> = [
    { label: "Intent", value: breakdown.intent, max: 30 },
    { label: "Value", value: breakdown.value, max: 25 },
    { label: fitLabel, value: breakdown.fit, max: 20 },
    { label: "Momentum", value: breakdown.momentum, max: 15 },
    { label: "Cadence", value: breakdown.cadence, max: 10, isCadence: true },
  ];

  const visibilityClasses = isPinned
    ? "pointer-events-auto visible opacity-100"
    : "pointer-events-none invisible opacity-0 group-hover/score:pointer-events-auto group-hover/score:visible group-hover/score:opacity-100 group-focus-within/score:pointer-events-auto group-focus-within/score:visible group-focus-within/score:opacity-100";

  const positionClasses = openUpward
    ? "bottom-full mb-2 left-0"
    : "top-full mt-2 left-0";

  return (
    <div
      role="dialog"
      aria-label="Priority score breakdown"
      className={`absolute z-40 w-72 rounded-xl border border-slate-200 bg-white p-3.5 text-left shadow-xl transition-opacity duration-150 ${positionClasses} ${visibilityClasses}`}
    >
      <div className="mb-2.5 flex items-center justify-between border-b border-slate-100 pb-2">
        <span className="text-xs font-semibold text-slate-900">
          Priority Breakdown
        </span>
        <span className="text-xs font-bold text-[#0b2545] tabular-nums">
          {breakdown.total} / 100
        </span>
      </div>

      <div className="space-y-2">
        {rows.map((row) => {
          const isNegative = row.value < 0;
          const pct = isNegative
            ? Math.min(100, (Math.abs(row.value) / 5) * 100)
            : Math.min(100, Math.max(0, (row.value / row.max) * 100));

          return (
            <div key={row.label} className="space-y-1">
              <div className="flex items-center justify-between text-[11px] tabular-nums">
                <span className="font-medium text-slate-600">{row.label}</span>
                <span
                  className={
                    isNegative
                      ? "font-semibold text-amber-700"
                      : "font-semibold text-slate-900"
                  }
                >
                  {row.isCadence
                    ? `${row.value > 0 ? "+" : ""}${row.value} (-5..+10)`
                    : `${row.value} / ${row.max}`}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className={`h-full rounded-full transition-all ${
                    isNegative
                      ? "bg-amber-500"
                      : row.value > 0
                        ? "bg-sky-600"
                        : "bg-slate-200"
                  }`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>

      <p className="mt-2.5 border-t border-slate-100 pt-2 text-[11px] leading-relaxed text-slate-600">
        {reason}
      </p>
    </div>
  );
}
