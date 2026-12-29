"use client";

import { Suspense } from "react";
import { AlertCircle, RefreshCw } from "lucide-react";
import { Header } from "@/components/Header";
import { GameSelector } from "@/components/GameSelector";
import { ManagerFanBasePanel } from "@/components/ManagerFanBasePanel";
import { CallListTable } from "@/components/CallListTable";
import { FanDetailDrawer } from "@/components/FanDetailDrawer";
import {
  CALL_LIST_PAGE_LIMIT,
  useCallListWorkspace,
} from "@/components/useCallListWorkspace";

function CallListWorkspace() {
  const ws = useCallListWorkspace();

  return (
    <div className="min-h-screen bg-[#f8fafc] text-slate-900">
      <Header
        reps={ws.reps}
        repsLoading={ws.bootstrapLoading}
        selectedRepId={ws.selectedRepId}
        onSelectRep={ws.handleSelectRep}
        freshness={ws.freshness}
      />

      <GameSelector
        games={ws.upcomingGames}
        selectedGameId={ws.selectedGameId}
        onSelectGame={ws.handleSelectGame}
        loading={ws.bootstrapLoading}
      />

      <main className="mx-auto max-w-[1440px] px-4 py-5 sm:px-6">
        {ws.bootstrapError ? (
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
                <p className="mt-0.5 text-xs text-rose-800">
                  {ws.bootstrapError}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={ws.retryBootstrap}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3.5 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </button>
          </div>
        ) : (
          <>
            {ws.repHydrated && ws.selectedRepId === "ALL" && (
              <ManagerFanBasePanel
                data={ws.insights}
                loading={ws.insightsLoading}
                error={ws.insightsError}
                onRetry={ws.retryInsights}
                onSelectFan={ws.setSelectedFanId}
              />
            )}
            <CallListTable
              data={ws.callList}
              selectedGame={ws.selectedGame}
              loading={ws.bootstrapLoading || ws.callListLoading}
              error={ws.callListError}
              onRetry={ws.retryCallList}
              activeChip={ws.activeChip}
              onChipChange={ws.handleChipChange}
              search={ws.searchInput}
              onSearchChange={ws.setSearchInput}
              onSelectFan={ws.setSelectedFanId}
              selectedFanId={ws.selectedFanId}
              pageOffset={ws.pageOffset}
              pageLimit={CALL_LIST_PAGE_LIMIT}
              onPageChange={ws.setPageOffset}
              activeRepId={ws.selectedRepId}
              onOutcomeLogged={ws.handleOutcomeLogged}
              calledMap={ws.calledMap}
              onToggleCalled={ws.handleToggleCalled}
              hideCalled={ws.hideCalled}
              onToggleHideCalled={ws.toggleHideCalled}
              onClearCalled={ws.handleClearCalled}
            />
          </>
        )}
      </main>

      <FanDetailDrawer
        fanId={ws.selectedFanId}
        gameId={ws.selectedGameId}
        onClose={ws.handleCloseDrawer}
        activeRepId={ws.selectedRepId}
        asOfDate={ws.freshness?.asOfDate ?? null}
        onOutcomeLogged={ws.handleOutcomeLogged}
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
