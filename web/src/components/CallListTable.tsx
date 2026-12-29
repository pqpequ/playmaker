"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Award,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FilterX,
  RefreshCw,
} from "lucide-react";
import type {
  CallListResponse,
  CallOutcomeRecord,
  FilterChip,
  GameSummary,
} from "@/types/api";
import {
  countCalledForGame,
  makeSessionCallKey,
} from "@/components/sessionCallTracker";
import { GameContextStrip } from "@/components/GameContextStrip";
import { CallListToolbar } from "@/components/CallListToolbar";
import { CallListRow } from "@/components/CallListRow";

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
      {game ? (
        <GameContextStrip
          game={game}
          callableTotal={data?.chipCounts.all ?? null}
          scopeLabel={
            data
              ? data.rep
                ? `${data.rep.name} · ${data.rep.team}`
                : "All Assigned Reps"
              : null
          }
        />
      ) : loading ? (
        <div className="h-[104px] animate-pulse rounded-xl border border-slate-200 bg-white p-4" />
      ) : null}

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

      <CallListToolbar
        activeChip={activeChip}
        onChipChange={onChipChange}
        chipCounts={data?.chipCounts ?? null}
        search={search}
        onSearchChange={onSearchChange}
        showSessionTracker={Boolean(onToggleCalled)}
        calledCountForGame={calledCountForGame}
        totalCalledInSession={totalCalledInSession}
        dataThroughDate={data?.freshness.dataThroughDate ?? null}
        hideCalled={hideCalled}
        hiddenOnPageCount={hiddenOnPageCount}
        onToggleHideCalled={onToggleHideCalled}
        onClearCalled={onClearCalled}
      />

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

      <div className="rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="overflow-x-auto lg:overflow-visible">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <th scope="col" className="w-11 py-3 pl-3.5 pr-1 text-center">
                  <span className="sr-only">Called in session</span>
                  <Check
                    className="mx-auto h-3.5 w-3.5 text-slate-400"
                    aria-hidden="true"
                  />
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
                      gameId={activeGameId}
                      activeRepId={activeRepId}
                      asOfDate={data?.freshness.asOfDate ?? null}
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
                      onToggleOutcome={() => {
                        setPinnedScoreFanId(null);
                        setOpenOutcomeFanId((prev) =>
                          prev === item.fanId ? null : item.fanId
                        );
                      }}
                      onCloseOutcome={() => setOpenOutcomeFanId(null)}
                      onOutcomeLogged={onOutcomeLogged}
                      onOutcomeError={setOutcomeError}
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
