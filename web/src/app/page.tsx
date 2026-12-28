"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AlertCircle, RefreshCw } from "lucide-react";
import type {
  ApiErrorResponse,
  CallListResponse,
  CallOutcomeRecord,
  DataFreshness,
  FilterChip,
  GameSummary,
  GamesResponse,
  InsightsResponse,
  RepSummary,
  RepsResponse,
} from "@/types/api";
import { Header } from "@/components/Header";
import { GameSelector } from "@/components/GameSelector";
import { ManagerFanBasePanel } from "@/components/ManagerFanBasePanel";
import { CallListTable } from "@/components/CallListTable";
import { FanDetailDrawer } from "@/components/FanDetailDrawer";
import {
  clearSessionCalled,
  markSessionCalled,
  syncSessionCalled,
  toggleSessionCalled,
  type SessionCalledState,
} from "@/components/sessionCallTracker";

const REP_STORAGE_KEY = "playmaker.selectedRepId";
const PAGE_LIMIT = 50;

const VALID_CHIPS: ReadonlySet<string> = new Set<FilterChip>([
  "all",
  "hot_clickers",
  "partial_gaps",
  "group_accounts",
  "refund_recovery",
  "overdue_touch",
]);

function parseFilterChip(raw: string | null): FilterChip {
  if (raw && VALID_CHIPS.has(raw)) {
    return raw as FilterChip;
  }
  return "all";
}

async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal, cache: "no-store" });
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as Partial<ApiErrorResponse>;
      if (body.error?.message) {
        message = body.error.message;
      }
    } catch {
      // Ignore non-JSON error responses
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

function CallListWorkspace() {
  const searchParams = useSearchParams();

  // Bootstrap state: games + reps + freshness
  const [upcomingGames, setUpcomingGames] = useState<GameSummary[]>([]);
  const [reps, setReps] = useState<RepSummary[]>([]);
  const [freshness, setFreshness] = useState<DataFreshness | null>(null);
  const [bootstrapLoading, setBootstrapLoading] = useState(true);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);
  const [bootstrapNonce, setBootstrapNonce] = useState(0);

  // Selection & filter state
  const [selectedGameId, setSelectedGameId] = useState<string | null>(() =>
    searchParams.get("gameId")
  );
  const [selectedRepId, setSelectedRepId] = useState<string>(() => {
    const fromUrl = searchParams.get("repId") ?? searchParams.get("rep");
    return fromUrl || "ALL";
  });
  const [repHydrated, setRepHydrated] = useState(false);

  const [activeChip, setActiveChip] = useState<FilterChip>(() =>
    parseFilterChip(searchParams.get("chip"))
  );
  const [searchInput, setSearchInput] = useState<string>(
    () => searchParams.get("search") ?? ""
  );
  const [debouncedSearch, setDebouncedSearch] = useState<string>(
    () => searchParams.get("search") ?? ""
  );
  const [pageOffset, setPageOffset] = useState(0);

  // Call list query state
  const [callList, setCallList] = useState<CallListResponse | null>(null);
  const [callListLoading, setCallListLoading] = useState(true);
  const [callListError, setCallListError] = useState<string | null>(null);
  const [callListNonce, setCallListNonce] = useState(0);

  // Manager fan-base overview state (cached once loaded in session)
  const [insights, setInsights] = useState<InsightsResponse | null>(null);
  const [insightsLoading, setInsightsLoading] = useState(false);
  const [insightsError, setInsightsError] = useState<string | null>(null);
  const [insightsNonce, setInsightsNonce] = useState(0);

  // Fan Detail Drawer state
  const [selectedFanId, setSelectedFanId] = useState<string | null>(null);

  // Frontend-only session call checklist (auto-resets when data refreshes)
  const [sessionCalled, setSessionCalled] = useState<SessionCalledState | null>(
    null
  );
  const [hideCalled, setHideCalled] = useState(false);

  const urlInitializedRef = useRef(false);

  // Restore repId from localStorage if not explicitly provided in URL
  useEffect(() => {
    const fromUrl = searchParams.get("repId") ?? searchParams.get("rep");
    if (fromUrl) {
      try {
        window.localStorage.setItem(REP_STORAGE_KEY, fromUrl);
      } catch {
        // Storage unavailable
      }
      setSelectedRepId(fromUrl);
    } else {
      try {
        const saved = window.localStorage.getItem(REP_STORAGE_KEY);
        if (saved) {
          setSelectedRepId(saved);
        }
      } catch {
        // Storage unavailable
      }
    }
    setRepHydrated(true);
    // Run once on initial mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Debounce search input (instant when cleared, 250ms while typing)
  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === "") {
      setDebouncedSearch("");
      setPageOffset(0);
      return;
    }
    const timer = setTimeout(() => {
      setDebouncedSearch(trimmed);
      setPageOffset(0);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Fetch games & reps on mount (or retry)
  useEffect(() => {
    const controller = new AbortController();
    setBootstrapLoading(true);
    setBootstrapError(null);

    Promise.all([
      fetchJson<GamesResponse>("/api/games", controller.signal),
      fetchJson<RepsResponse>("/api/reps", controller.signal),
    ])
      .then(([gamesRes, repsRes]) => {
        setUpcomingGames(gamesRes.upcomingGames);
        setReps(repsRes.reps);
        setFreshness(gamesRes.freshness);

        // Validate or default selectedGameId to earliest upcoming game
        setSelectedGameId((prev) => {
          const allGameIds = new Set([
            ...gamesRes.upcomingGames.map((g) => g.gameId),
            ...gamesRes.finalGames.map((g) => g.gameId),
          ]);
          if (prev && allGameIds.has(prev)) return prev;
          return gamesRes.upcomingGames[0]?.gameId ?? null;
        });

        // Validate selectedRepId against known reps
        setSelectedRepId((prev) => {
          if (prev === "ALL") return "ALL";
          const exists = repsRes.reps.some((r) => r.repId === prev);
          if (exists) return prev;
          try {
            window.localStorage.setItem(REP_STORAGE_KEY, "ALL");
          } catch {
            // ignore
          }
          return "ALL";
        });

        setBootstrapLoading(false);
        urlInitializedRef.current = true;
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setBootstrapError(
          err instanceof Error
            ? err.message
            : "Unable to load schedule and sales rep data."
        );
        setBootstrapLoading(false);
        setCallListLoading(false);
      });

    return () => controller.abort();
  }, [bootstrapNonce]);

  // Sync active filters & selection into URL query string without navigation reload
  useEffect(() => {
    if (!urlInitializedRef.current || !repHydrated) return;

    const params = new URLSearchParams();
    if (selectedGameId) params.set("gameId", selectedGameId);
    if (selectedRepId) params.set("repId", selectedRepId);
    if (activeChip !== "all") params.set("chip", activeChip);
    if (debouncedSearch) params.set("search", debouncedSearch);

    const qs = params.toString();
    const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    window.history.replaceState(null, "", nextUrl);
  }, [selectedGameId, selectedRepId, activeChip, debouncedSearch, repHydrated]);

  // Fetch ranked call list whenever active game/rep/filters/pagination change
  useEffect(() => {
    if (!selectedGameId || !repHydrated) return;

    const controller = new AbortController();
    setCallListLoading(true);
    setCallListError(null);

    const params = new URLSearchParams({
      gameId: selectedGameId,
      repId: selectedRepId,
      chip: activeChip,
      limit: String(PAGE_LIMIT),
      offset: String(pageOffset),
    });
    if (debouncedSearch) {
      params.set("search", debouncedSearch);
    }

    fetchJson<CallListResponse>(
      `/api/call-list?${params.toString()}`,
      controller.signal
    )
      .then((res) => {
        setCallList(res);
        setFreshness(res.freshness);
        setCallListLoading(false);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setCallListError(
          err instanceof Error
            ? err.message
            : "Unable to load ranked call list."
        );
        setCallListLoading(false);
      });

    return () => controller.abort();
  }, [
    selectedGameId,
    selectedRepId,
    activeChip,
    debouncedSearch,
    pageOffset,
    repHydrated,
    callListNonce,
  ]);

  // Fetch manager fan-base overview when in All Reps (Manager View), cached for session
  useEffect(() => {
    if (!repHydrated || selectedRepId !== "ALL" || insights !== null) return;

    const controller = new AbortController();
    setInsightsLoading(true);
    setInsightsError(null);

    fetchJson<InsightsResponse>("/api/insights", controller.signal)
      .then((res) => {
        setInsights(res);
        setInsightsLoading(false);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setInsightsError(
          err instanceof Error
            ? err.message
            : "Unable to load fan-base overview."
        );
        setInsightsLoading(false);
      });

    return () => controller.abort();
  }, [repHydrated, selectedRepId, insights, insightsNonce]);

  // Sync sessionStorage call checklist whenever dataset freshness changes
  const freshnessDataThrough = freshness?.dataThroughDate ?? null;
  const freshnessLastSuccess = freshness?.lastSuccessAt ?? null;
  useEffect(() => {
    if (!freshnessDataThrough || !freshnessLastSuccess) return;
    setSessionCalled(
      syncSessionCalled(freshnessDataThrough, freshnessLastSuccess)
    );
  }, [freshnessDataThrough, freshnessLastSuccess]);

  const handleSelectRep = useCallback((repId: string) => {
    setSelectedRepId(repId);
    setPageOffset(0);
    try {
      window.localStorage.setItem(REP_STORAGE_KEY, repId);
    } catch {
      // Storage unavailable
    }
  }, []);

  const handleSelectGame = useCallback((gameId: string) => {
    setSelectedGameId(gameId);
    setPageOffset(0);
  }, []);

  const handleChipChange = useCallback((chip: FilterChip) => {
    setActiveChip(chip);
    setPageOffset(0);
  }, []);

  const handleCloseDrawer = useCallback(() => {
    setSelectedFanId(null);
  }, []);

  const handleOutcomeLogged = useCallback((outcome: CallOutcomeRecord) => {
    setCallList((prev) => {
      if (!prev || prev.game.gameId !== outcome.gameId) return prev;
      return {
        ...prev,
        items: prev.items.map((item) =>
          item.fanId === outcome.fanId
            ? { ...item, latestOutcome: outcome }
            : item
        ),
      };
    });
    setSessionCalled((prev) =>
      prev ? markSessionCalled(prev, outcome.gameId, outcome.fanId) : prev
    );
  }, []);

  const handleToggleCalled = useCallback(
    (fanId: string) => {
      if (!selectedGameId) return;
      setSessionCalled((prev) => {
        const base =
          prev ??
          (freshness
            ? syncSessionCalled(
                freshness.dataThroughDate,
                freshness.lastSuccessAt
              )
            : null);
        if (!base) return prev;
        return toggleSessionCalled(base, selectedGameId, fanId);
      });
    },
    [selectedGameId, freshness]
  );

  const handleClearCalled = useCallback(() => {
    if (!freshness) return;
    setSessionCalled(
      clearSessionCalled(freshness.dataThroughDate, freshness.lastSuccessAt)
    );
    setHideCalled(false);
  }, [freshness]);

  const selectedGame = useMemo(
    () => upcomingGames.find((g) => g.gameId === selectedGameId) ?? null,
    [upcomingGames, selectedGameId]
  );

  return (
    <div className="min-h-screen bg-[#f8fafc] text-slate-900">
      <Header
        reps={reps}
        repsLoading={bootstrapLoading}
        selectedRepId={selectedRepId}
        onSelectRep={handleSelectRep}
        freshness={freshness}
      />

      <GameSelector
        games={upcomingGames}
        selectedGameId={selectedGameId}
        onSelectGame={handleSelectGame}
        loading={bootstrapLoading}
      />

      <main className="mx-auto max-w-[1440px] px-4 py-5 sm:px-6">
        {bootstrapError ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-900"
          >
            <div className="flex items-start gap-3">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
              <div>
                <p className="font-semibold">
                  Unable to connect to Playmaker data services
                </p>
                <p className="mt-0.5 text-xs text-rose-800">{bootstrapError}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setBootstrapNonce((n) => n + 1)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3.5 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </button>
          </div>
        ) : (
          <>
            {repHydrated && selectedRepId === "ALL" && (
              <ManagerFanBasePanel
                data={insights}
                loading={insightsLoading}
                error={insightsError}
                onRetry={() => setInsightsNonce((n) => n + 1)}
                onSelectFan={setSelectedFanId}
              />
            )}
            <CallListTable
              data={callList}
              selectedGame={selectedGame}
              loading={bootstrapLoading || callListLoading}
              error={callListError}
              onRetry={() => setCallListNonce((n) => n + 1)}
              activeChip={activeChip}
              onChipChange={handleChipChange}
              search={searchInput}
              onSearchChange={setSearchInput}
              onSelectFan={setSelectedFanId}
              selectedFanId={selectedFanId}
              pageOffset={pageOffset}
              pageLimit={PAGE_LIMIT}
              onPageChange={setPageOffset}
              activeRepId={selectedRepId}
              onOutcomeLogged={handleOutcomeLogged}
              calledMap={sessionCalled?.called ?? {}}
              onToggleCalled={handleToggleCalled}
              hideCalled={hideCalled}
              onToggleHideCalled={() => setHideCalled((v) => !v)}
              onClearCalled={handleClearCalled}
            />
          </>
        )}
      </main>

      <FanDetailDrawer
        fanId={selectedFanId}
        gameId={selectedGameId}
        onClose={handleCloseDrawer}
        activeRepId={selectedRepId}
        asOfDate={freshness?.asOfDate ?? null}
        onOutcomeLogged={handleOutcomeLogged}
      />
    </div>
  );
}

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#f8fafc]">
          <div className="h-[60px] bg-[#0b2545]" />
          <div className="mx-auto max-w-[1440px] space-y-4 px-4 py-6 sm:px-6">
            <div className="h-24 animate-pulse rounded-xl bg-white ring-1 ring-slate-200" />
            <div className="h-96 animate-pulse rounded-xl bg-white ring-1 ring-slate-200" />
          </div>
        </div>
      }
    >
      <CallListWorkspace />
    </Suspense>
  );
}
