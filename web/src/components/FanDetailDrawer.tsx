"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, Building2, RefreshCw, X } from "lucide-react";
import type {
  ApiErrorResponse,
  CallOutcomeRecord,
  FanDetailResponse,
} from "@/types/api";
import { formatStageLabel, formatUsd } from "@/components/format";
import { FanSummaryCards } from "@/components/FanSummaryCards";
import { FanOutcomeSection } from "@/components/FanOutcomeSection";
import { FanHistorySections } from "@/components/FanHistorySections";

interface FanDetailDrawerProps {
  fanId: string | null;
  gameId: string | null;
  onClose: () => void;
  activeRepId?: string | null;
  asOfDate?: string | null;
  onOutcomeLogged?: (outcome: CallOutcomeRecord) => void;
}

export function FanDetailDrawer({
  fanId,
  gameId,
  onClose,
  activeRepId,
  asOfDate,
  onOutcomeLogged,
}: FanDetailDrawerProps) {
  const [data, setData] = useState<FanDetailResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<"phone" | "email" | null>(
    null
  );
  const [reloadNonce, setReloadNonce] = useState(0);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!fanId) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeBtnRef.current?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [fanId, onClose]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!fanId) {
      setData(null);
      setError(null);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setError(null);

    const params = new URLSearchParams();
    if (gameId) params.set("gameId", gameId);
    const qs = params.toString();
    const url = `/api/fans/${encodeURIComponent(fanId)}${qs ? `?${qs}` : ""}`;

    fetch(url, { signal: controller.signal, cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) {
          let message = `Unable to load fan profile (${res.status}).`;
          try {
            const errBody = (await res.json()) as Partial<ApiErrorResponse>;
            if (errBody.error?.message) message = errBody.error.message;
          } catch {
            // ignore JSON parse error
          }
          throw new Error(message);
        }
        return (await res.json()) as FanDetailResponse;
      })
      .then((payload) => {
        setData(payload);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(
          err instanceof Error ? err.message : "Failed to load fan details."
        );
        setLoading(false);
      });

    return () => controller.abort();
  }, [fanId, gameId, reloadNonce]);

  const handleCopy = useCallback(
    async (field: "phone" | "email", value: string) => {
      try {
        await navigator.clipboard.writeText(value);
        setCopiedField(field);
        if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
        copyTimerRef.current = setTimeout(() => {
          setCopiedField((prev) => (prev === field ? null : prev));
        }, 1800);
      } catch {
        // Clipboard unavailable
      }
    },
    []
  );

  if (!fanId) return null;

  const fan = data?.fan ?? null;
  const displayName = fan?.fullName?.trim() || fan?.email || "Fan Profile";

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="fan-drawer-title"
    >
      <div
        className="fixed inset-0 bg-slate-950/45 backdrop-blur-[1px] transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      <aside className="relative z-10 flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl">
        {/* Sticky Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 bg-[#0b2545] px-5 py-4 text-white">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id="fan-drawer-title"
                className="truncate text-lg font-bold tracking-tight text-white"
              >
                {loading && !fan ? "Loading fan profile…" : displayName}
              </h2>
              {fan?.crmStage && (
                <span
                  title={
                    fan.crmStage === "Single Game Buyer" &&
                    fan.gamesPurchasedCount >= 2
                      ? `CRM stage: Single Game Buyer (à-la-carte buyer across ${fan.gamesPurchasedCount} games)`
                      : `CRM stage: ${fan.crmStage}`
                  }
                  className="rounded-full bg-white/15 px-2.5 py-0.5 text-xs font-medium text-sky-100 ring-1 ring-white/20"
                >
                  {formatStageLabel(fan.crmStage, fan.gamesPurchasedCount)}
                </span>
              )}
            </div>
            {fan?.company && (
              <p className="mt-1 flex items-center gap-1.5 text-xs text-sky-200">
                <Building2 className="h-3.5 w-3.5 shrink-0" />
                <span>{fan.company}</span>
              </p>
            )}
          </div>

          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close fan detail drawer"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-300 transition hover:bg-white/10 hover:text-white focus:outline-none focus:ring-2 focus:ring-sky-400"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {loading && !fan ? (
            <div className="animate-pulse space-y-4">
              <div className="h-28 rounded-xl bg-slate-100" />
              <div className="h-44 rounded-xl bg-slate-100" />
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="h-20 rounded-xl bg-slate-100" />
                ))}
              </div>
              <div className="h-40 rounded-xl bg-slate-100" />
            </div>
          ) : error ? (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                <div>
                  <p className="font-semibold">Unable to load fan details</p>
                  <p className="mt-1 text-xs text-rose-800">{error}</p>
                  <button
                    type="button"
                    onClick={() => setReloadNonce((n) => n + 1)}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-50"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Retry
                  </button>
                </div>
              </div>
            </div>
          ) : fan ? (
            <>
              <FanSummaryCards
                fan={fan}
                targetGameContext={data?.targetGameContext ?? null}
                copiedField={copiedField}
                onCopy={handleCopy}
              />

              <FanOutcomeSection
                fanId={fanId}
                gameId={gameId}
                assignedRepId={fan.assignedRepId}
                activeRepId={activeRepId}
                asOfDate={asOfDate}
                callOutcomes={data?.callOutcomes ?? []}
                onSaved={(saved) => {
                  onOutcomeLogged?.(saved);
                  setReloadNonce((n) => n + 1);
                }}
              />

              {/* Fan Lifetime Summary KPIs */}
              <section
                aria-label="Lifetime buyer summary"
                className="grid grid-cols-2 gap-3 sm:grid-cols-4"
              >
                <div className="rounded-xl border border-slate-200 bg-white p-3">
                  <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                    Net Spend
                  </div>
                  <div className="mt-1 text-base font-bold text-slate-900 tabular-nums">
                    {formatUsd(fan.lifetimeNetRevenueUsd)}
                  </div>
                  <div className="text-[11px] text-slate-500 tabular-nums">
                    {fan.gamesPurchasedCount}{" "}
                    {fan.gamesPurchasedCount === 1 ? "game" : "games"} bought
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-3">
                  <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                    Seats
                  </div>
                  <div className="mt-1 text-base font-bold text-slate-900 tabular-nums">
                    {fan.lifetimePaidSeats.toLocaleString()}{" "}
                    <span className="text-xs font-normal text-slate-500">
                      paid
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 tabular-nums">
                    {fan.lifetimeCompSeats.toLocaleString()} comp
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-3">
                  <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                    Games Held
                  </div>
                  <div className="mt-1 text-base font-bold text-slate-900 tabular-nums">
                    {fan.upcomingGamesHeldCount}{" "}
                    <span className="text-xs font-normal text-slate-500">
                      upcoming
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 tabular-nums">
                    {fan.pastGamesHeldCount} past
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-3">
                  <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                    Preferences
                  </div>
                  <div className="mt-1 truncate text-sm font-bold text-slate-900">
                    {fan.preferredSection ?? "—"}
                  </div>
                  <div className="text-[11px] text-slate-500 tabular-nums">
                    {fan.weekendShare !== null
                      ? `${Math.round(fan.weekendShare * 100)}% weekend`
                      : "No pattern yet"}
                  </div>
                </div>
              </section>

              <FanHistorySections
                holdings={data?.holdings ?? []}
                recentEmailEvents={data?.recentEmailEvents ?? []}
                targetGameId={gameId}
                preferredPlanType={fan.preferredPlanType}
                emailClicks30d={fan.emailClicks30d}
                emailOpens30d={fan.emailOpens30d}
              />
            </>
          ) : null}
        </div>
      </aside>
    </div>
  );
}
