"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Award,
  Building2,
  Check,
  ClipboardCheck,
  Copy,
  History,
  Loader2,
  Mail,
  MailOpen,
  MailWarning,
  MousePointerClick,
  Phone,
  PhoneOff,
  RefreshCw,
  Send,
  Ticket,
  User,
  X,
} from "lucide-react";
import type {
  ApiErrorResponse,
  CallOutcomeRecord,
  CallOutcomeStatus,
  CreateCallOutcomeRequest,
  FanDetailResponse,
  FanEmailEventRow,
  FanHoldingRow,
} from "@/types/api";
import {
  CALL_OUTCOME_OPTIONS,
  computeSnoozeDate,
  formatDateTimeEt,
  formatOutcomeLabel,
  formatShortDate,
  formatStageLabel,
  formatUsd,
  getOutcomeBadgeClass,
  getScorePillClass,
} from "@/components/format";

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
  const [outcomeStatus, setOutcomeStatus] =
    useState<CallOutcomeStatus>("called");
  const [outcomeNotes, setOutcomeNotes] = useState("");
  const [snoozeUntil, setSnoozeUntil] = useState(() =>
    computeSnoozeDate(asOfDate, 7)
  );
  const [savingOutcome, setSavingOutcome] = useState(false);
  const [outcomeError, setOutcomeError] = useState<string | null>(null);
  const [outcomeSavedBanner, setOutcomeSavedBanner] = useState(false);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Close on Escape and lock body scroll while open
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
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
    };
  }, []);

  // Reset outcome mini-form when switching fan or target game
  useEffect(() => {
    setOutcomeStatus("called");
    setOutcomeNotes("");
    setSnoozeUntil(computeSnoozeDate(asOfDate, 7));
    setOutcomeError(null);
    setOutcomeSavedBanner(false);
  }, [fanId, gameId, asOfDate]);

  // Fetch fan details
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

  const handleSaveOutcome = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fanId || !gameId || savingOutcome) return;

    setSavingOutcome(true);
    setOutcomeError(null);
    setOutcomeSavedBanner(false);

    const payload: CreateCallOutcomeRequest = {
      fanId,
      gameId,
      repId:
        activeRepId && activeRepId !== "ALL"
          ? activeRepId
          : (data?.fan.assignedRepId ?? null),
      status: outcomeStatus,
      notes: outcomeNotes.trim() || null,
      snoozeUntil: outcomeStatus === "snooze" ? snoozeUntil || null : null,
    };

    try {
      const res = await fetch("/api/call-outcomes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        let message = `Unable to save call outcome (${res.status}).`;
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
      setOutcomeNotes("");
      setOutcomeSavedBanner(true);
      setReloadNonce((n) => n + 1);
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
      savedTimerRef.current = setTimeout(() => {
        setOutcomeSavedBanner(false);
      }, 2400);
    } catch (err: unknown) {
      setOutcomeError(
        err instanceof Error ? err.message : "Failed to save call outcome."
      );
    } finally {
      setSavingOutcome(false);
    }
  };

  if (!fanId) return null;

  const fan = data?.fan ?? null;
  const ctx = data?.targetGameContext ?? null;
  const callOutcomes = data?.callOutcomes ?? [];
  const displayName = fan?.fullName?.trim() || fan?.email || "Fan Profile";

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="fan-drawer-title"
    >
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-950/45 backdrop-blur-[1px] transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Slide-over Panel */}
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
                    fan.crmStage === "Single Game Buyer" && fan.gamesPurchasedCount >= 2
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
            <DrawerSkeleton />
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
              {/* Contact & Compliance Card */}
              <section
                aria-label="Contact and compliance"
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {/* Phone + Copy */}
                  <div className="flex flex-wrap items-center gap-2">
                    {fan.phoneE164 || fan.phoneDisplay ? (
                      <>
                        <a
                          href={`tel:${fan.phoneE164 ?? fan.phoneDisplay}`}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0b2545] px-3 py-1.5 text-xs font-semibold text-white tabular-nums shadow-xs transition hover:bg-slate-800"
                        >
                          <Phone className="h-3.5 w-3.5 text-sky-300" />
                          {fan.phoneDisplay ?? fan.phoneE164}
                        </a>
                        <button
                          type="button"
                          onClick={() =>
                            handleCopy(
                              "phone",
                              fan.phoneDisplay ?? fan.phoneE164 ?? ""
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
                        >
                          {copiedField === "phone" ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-emerald-600" />
                              <span className="text-emerald-700">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5 text-slate-400" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      </>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-500">
                        <PhoneOff className="h-3.5 w-3.5 text-slate-400" />
                        No phone on file
                      </span>
                    )}
                  </div>

                  {/* Email + Copy */}
                  <div className="flex items-center gap-1.5 text-xs text-slate-700">
                    <Mail className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    <span className="truncate font-medium">{fan.email}</span>
                    <button
                      type="button"
                      onClick={() => handleCopy("email", fan.email)}
                      aria-label="Copy email address"
                      className="rounded p-1 text-slate-400 transition hover:bg-slate-200/70 hover:text-slate-700"
                    >
                      {copiedField === "email" ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Compliance Badges */}
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  {fan.doNotCall && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-semibold text-rose-800 ring-1 ring-inset ring-rose-600/30">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Do Not Call (DNC)
                    </span>
                  )}
                  {fan.emailUnsubscribed && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900 ring-1 ring-inset ring-amber-600/25">
                      <MailWarning className="h-3.5 w-3.5" />
                      Email Unsubscribed
                    </span>
                  )}
                  {fan.emailBounced && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-700 ring-1 ring-inset ring-rose-600/20">
                      <MailWarning className="h-3.5 w-3.5" />
                      Email Bounced
                    </span>
                  )}
                  {!fan.doNotCall &&
                    !fan.emailUnsubscribed &&
                    !fan.emailBounced && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
                        <Check className="h-3 w-3" />
                        Compliant (Phone &amp; Email OK)
                      </span>
                    )}

                  <span className="mx-1 text-slate-300" aria-hidden="true">
                    |
                  </span>

                  {/* Source System Presence */}
                  {fan.inCrm && (
                    <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-700">
                      CRM
                    </span>
                  )}
                  {fan.inTicketing && (
                    <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-700">
                      Ticketing
                    </span>
                  )}
                  {fan.inEmail && (
                    <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-700">
                      Email
                    </span>
                  )}
                </div>

                {/* Assigned Rep & Activity Metadata */}
                <div className="mt-3 grid grid-cols-1 gap-2 border-t border-slate-200/80 pt-3 text-xs sm:grid-cols-3">
                  <div>
                    <span className="text-slate-500">Assigned Rep</span>
                    <div className="mt-0.5 flex items-center gap-1 font-semibold text-slate-900">
                      <User className="h-3.5 w-3.5 text-slate-400" />
                      <span>
                        {fan.assignedRepName ?? "Unassigned"}
                        {fan.assignedRepTeam ? ` (${fan.assignedRepTeam})` : ""}
                      </span>
                    </div>
                  </div>
                  <div>
                    <span className="text-slate-500">Last CRM Activity</span>
                    <div className="mt-0.5 font-medium text-slate-800 tabular-nums">
                      {formatDateTimeEt(fan.lastCrmActivityAt)}
                    </div>
                  </div>
                  <div>
                    <span className="text-slate-500">Last Ticket Purchase</span>
                    <div className="mt-0.5 font-medium text-slate-800 tabular-nums">
                      {formatDateTimeEt(fan.lastPurchaseAt)}
                    </div>
                  </div>
                </div>
              </section>

              {/* Target Game Score Breakdown */}
              {ctx && (
                <section
                  aria-label="Target game priority score"
                  className="rounded-xl border border-slate-200 bg-white p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-bold text-slate-900">
                          Target Game: vs. {ctx.opponent}
                        </h3>
                        <span className="text-xs font-medium text-slate-500 tabular-nums">
                          {formatShortDate(ctx.gameDate)} ({ctx.gameId})
                        </span>
                      </div>
                      {ctx.mode === "sth_addon" && (
                        <p className="mt-0.5 inline-flex items-center gap-1 text-xs font-medium text-sky-700">
                          <Award className="h-3.5 w-3.5" />
                          STH Add-On / Upgrade Mode
                        </p>
                      )}
                    </div>

                    <span
                      className={`inline-flex items-center rounded-full px-3 py-1 text-sm font-bold tabular-nums ${getScorePillClass(ctx.score)}`}
                    >
                      {ctx.score} / 100
                    </span>
                  </div>

                  <div className="mt-3 rounded-lg border border-sky-100 bg-sky-50/70 px-3 py-2 text-xs font-medium text-slate-800">
                    <span className="font-semibold text-sky-900">
                      Why call:{" "}
                    </span>
                    {ctx.reason}
                  </div>

                  {/* 5-Bar Breakdown */}
                  <div className="mt-3.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {(
                      [
                        {
                          label: "Intent",
                          val: ctx.scoreBreakdown.intent,
                          max: 30,
                          isCadence: false,
                        },
                        {
                          label: "Value",
                          val: ctx.scoreBreakdown.value,
                          max: 25,
                          isCadence: false,
                        },
                        {
                          label:
                            ctx.mode === "sth_addon" ? "STH Scale" : "Game Fit",
                          val: ctx.scoreBreakdown.fit,
                          max: 20,
                          isCadence: false,
                        },
                        {
                          label: "Momentum",
                          val: ctx.scoreBreakdown.momentum,
                          max: 15,
                          isCadence: false,
                        },
                        {
                          label: "Cadence",
                          val: ctx.scoreBreakdown.cadence,
                          max: 10,
                          isCadence: true,
                        },
                      ] as const
                    ).map((bar) => {
                      const isNeg = bar.val < 0;
                      const widthPct = isNeg
                        ? Math.min(100, (Math.abs(bar.val) / 5) * 100)
                        : Math.min(100, Math.max(0, (bar.val / bar.max) * 100));
                      return (
                        <div key={bar.label} className="space-y-1">
                          <div className="flex items-center justify-between text-xs tabular-nums">
                            <span className="font-medium text-slate-600">
                              {bar.label}
                            </span>
                            <span
                              className={
                                isNeg
                                  ? "font-semibold text-amber-700"
                                  : "font-semibold text-slate-900"
                              }
                            >
                              {bar.isCadence
                                ? `${bar.val > 0 ? "+" : ""}${bar.val} (-5..+10)`
                                : `${bar.val} / ${bar.max}`}
                            </span>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                            <div
                              className={`h-full rounded-full ${
                                isNeg
                                  ? "bg-amber-500"
                                  : bar.val > 0
                                    ? "bg-sky-600"
                                    : "bg-slate-200"
                              }`}
                              style={{ width: `${widthPct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Log Call Outcome Mini-Form (when a target game is active) */}
              {gameId && (
                <section
                  aria-label="Log call outcome"
                  className="rounded-xl border border-slate-200 bg-white p-4"
                >
                  <div className="mb-2.5 flex items-center justify-between gap-2">
                    <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                      <ClipboardCheck className="h-4 w-4 text-sky-600" />
                      Log Call Outcome
                    </h3>
                    {outcomeSavedBanner && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
                        <Check className="h-3 w-3" />
                        Saved
                      </span>
                    )}
                  </div>

                  <form onSubmit={handleSaveOutcome} className="space-y-3">
                    <div
                      role="radiogroup"
                      aria-label="Call outcome status"
                      className="flex flex-wrap gap-1.5"
                    >
                      {CALL_OUTCOME_OPTIONS.map((opt) => {
                        const selected = outcomeStatus === opt.status;
                        return (
                          <button
                            key={opt.status}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            onClick={() => setOutcomeStatus(opt.status)}
                            className={`rounded-full border px-2.5 py-1 text-xs font-semibold transition focus:outline-none focus:ring-2 focus:ring-sky-500/40 ${
                              selected
                                ? "border-[#0b2545] bg-[#0b2545] text-white shadow-xs"
                                : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>

                    {outcomeStatus === "snooze" && (
                      <div className="flex items-center gap-2 text-xs">
                        <label
                          htmlFor="drawer-snooze-until"
                          className="font-medium text-slate-600"
                        >
                          Snooze until:
                        </label>
                        <input
                          id="drawer-snooze-until"
                          type="date"
                          value={snoozeUntil}
                          onChange={(e) => setSnoozeUntil(e.target.value)}
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-900 tabular-nums focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/30"
                        />
                      </div>
                    )}

                    <div className="flex flex-col gap-2 sm:flex-row">
                      <label htmlFor="drawer-outcome-note" className="sr-only">
                        Optional call notes
                      </label>
                      <input
                        id="drawer-outcome-note"
                        type="text"
                        value={outcomeNotes}
                        onChange={(e) => setOutcomeNotes(e.target.value)}
                        maxLength={280}
                        placeholder="Optional short note (e.g., wants 4 Lower Bowl seats, follow up Thu)…"
                        className="h-9 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/30"
                      />
                      <button
                        type="submit"
                        disabled={savingOutcome}
                        className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#0b2545] px-4 text-xs font-semibold text-white transition hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-500/50 disabled:opacity-60"
                      >
                        {savingOutcome ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            <span>Saving…</span>
                          </>
                        ) : (
                          <span>Save Outcome</span>
                        )}
                      </button>
                    </div>

                    {outcomeError && (
                      <p role="alert" className="text-xs text-rose-700">
                        {outcomeError}
                      </p>
                    )}
                  </form>
                </section>
              )}

              {/* Chronological Call History */}
              {(gameId || callOutcomes.length > 0) && (
                <section aria-label="Call history">
                  <div className="mb-2 flex items-center justify-between">
                    <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                      <History className="h-4 w-4 text-sky-600" />
                      Call History
                      <span className="text-xs font-normal text-slate-500 tabular-nums">
                        ({callOutcomes.length})
                      </span>
                    </h3>
                  </div>

                  {callOutcomes.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-200 px-4 py-4 text-center text-xs text-slate-500">
                      No call outcomes logged yet for this fan.
                    </div>
                  ) : (
                    <ol className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
                      {callOutcomes.map((o) => (
                        <li key={o.outcomeId} className="px-3.5 py-2.5 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${getOutcomeBadgeClass(o.status)}`}
                              >
                                {formatOutcomeLabel(o.status)}
                              </span>
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 tabular-nums">
                                {o.gameId}
                              </span>
                              {o.repName && (
                                <span className="text-[11px] font-medium text-slate-600">
                                  by {o.repName}
                                </span>
                              )}
                              {o.snoozeUntil && (
                                <span className="text-[11px] font-medium text-amber-800 tabular-nums">
                                  · snoozed until {formatShortDate(o.snoozeUntil)}
                                </span>
                              )}
                            </div>
                            <span className="text-[11px] text-slate-500 tabular-nums">
                              {formatDateTimeEt(o.createdAt)}
                            </span>
                          </div>
                          {o.notes && (
                            <p className="mt-1.5 text-xs leading-relaxed text-slate-700">
                              {o.notes}
                            </p>
                          )}
                        </li>
                      ))}
                    </ol>
                  )}
                </section>
              )}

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

              {/* Ticket Holdings Table */}
              <section aria-label="Ticket holdings">
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                    <Ticket className="h-4 w-4 text-sky-600" />
                    Ticket Holdings
                    <span className="text-xs font-normal text-slate-500 tabular-nums">
                      ({data?.holdings.length ?? 0})
                    </span>
                  </h3>
                  {fan.preferredPlanType && (
                    <span className="text-xs text-slate-500">
                      Primary plan:{" "}
                      <span className="font-medium capitalize text-slate-700">
                        {fan.preferredPlanType}
                      </span>
                    </span>
                  )}
                </div>

                {!data || data.holdings.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-xs text-slate-500">
                    No ticketing order history on file for this fan.
                  </div>
                ) : (
                  <div className="overflow-hidden rounded-xl border border-slate-200">
                    <div className="max-h-64 overflow-y-auto">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead className="sticky top-0 bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                          <tr className="border-b border-slate-200">
                            <th className="px-3 py-2">Game</th>
                            <th className="px-3 py-2">Seats</th>
                            <th className="px-3 py-2">Section / Plan</th>
                            <th className="px-3 py-2 text-right">Net Spend</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 bg-white">
                          {data.holdings.map((h) => (
                            <HoldingRow
                              key={h.gameId}
                              holding={h}
                              isTargetGame={h.gameId === gameId}
                            />
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </section>

              {/* Recent Email Engagement Timeline */}
              <section aria-label="Recent email engagement">
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                    <Mail className="h-4 w-4 text-sky-600" />
                    Recent Email Engagement
                  </h3>
                  <span className="text-xs text-slate-500 tabular-nums">
                    30d: {fan.emailClicks30d} clicks · {fan.emailOpens30d} opens
                  </span>
                </div>

                {!data || data.recentEmailEvents.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-xs text-slate-500">
                    No email engagement recorded for this fan.
                  </div>
                ) : (
                  <ol className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
                    {data.recentEmailEvents.map((ev) => (
                      <EmailEventItem key={ev.eventId} event={ev} />
                    ))}
                  </ol>
                )}
              </section>
            </>
          ) : null}
        </div>
      </aside>
    </div>
  );
}

function HoldingRow({
  holding,
  isTargetGame,
}: {
  holding: FanHoldingRow;
  isTargetGame: boolean;
}) {
  return (
    <tr className={isTargetGame ? "bg-sky-50/70" : "hover:bg-slate-50/70"}>
      <td className="px-3 py-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-semibold text-slate-900">
            vs. {holding.opponent}
          </span>
          <span
            className={`rounded-full px-1.5 py-0.25 text-[10px] font-semibold ${
              holding.status === "scheduled"
                ? "bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-600/20"
                : "bg-slate-100 text-slate-600"
            }`}
          >
            {holding.status === "scheduled" ? "Upcoming" : "Past"}
          </span>
          {holding.hasRefunded && (
            <span className="rounded-full bg-rose-50 px-1.5 py-0.25 text-[10px] font-semibold text-rose-700 ring-1 ring-inset ring-rose-600/20">
              Refunded
            </span>
          )}
          {holding.hasExchangedOut && (
            <span className="rounded-full bg-amber-50 px-1.5 py-0.25 text-[10px] font-semibold text-amber-800 ring-1 ring-inset ring-amber-600/20">
              Exchanged
            </span>
          )}
        </div>
        <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
          {holding.dayName}, {formatShortDate(holding.gameDate)} ·{" "}
          {holding.gameId}
        </div>
      </td>
      <td className="px-3 py-2.5 tabular-nums">
        <div className="font-semibold text-slate-900">{holding.netSeats}</div>
        {holding.compSeats > 0 && (
          <div className="text-[10px] text-slate-500">
            {holding.paidSeats}p / {holding.compSeats}c
          </div>
        )}
      </td>
      <td className="px-3 py-2.5">
        <div className="font-medium text-slate-800">
          {holding.primarySection ?? "—"}
        </div>
        {holding.primaryPlanType && (
          <div className="text-[11px] capitalize text-slate-500">
            {holding.primaryPlanType}
          </div>
        )}
      </td>
      <td className="px-3 py-2.5 text-right font-semibold text-slate-900 tabular-nums">
        {formatUsd(holding.netRevenueUsd)}
      </td>
    </tr>
  );
}

function EmailEventItem({ event }: { event: FanEmailEventRow }) {
  const badge = getEmailEventStyle(event.eventType);

  return (
    <li className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
      <div className="flex min-w-0 items-center gap-2.5">
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize ${badge.className}`}
        >
          {badge.icon}
          {event.eventType}
        </span>
        <span className="truncate font-medium text-slate-800">
          {event.campaignName}
        </span>
      </div>
      <span className="shrink-0 text-[11px] text-slate-500 tabular-nums">
        {formatDateTimeEt(event.eventAt)}
      </span>
    </li>
  );
}

function getEmailEventStyle(eventType: FanEmailEventRow["eventType"]) {
  switch (eventType) {
    case "click":
      return {
        className:
          "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/20",
        icon: <MousePointerClick className="h-3 w-3" />,
      };
    case "open":
      return {
        className: "bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-600/20",
        icon: <MailOpen className="h-3 w-3" />,
      };
    case "bounce":
      return {
        className: "bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-600/20",
        icon: <MailWarning className="h-3 w-3" />,
      };
    case "unsubscribe":
      return {
        className:
          "bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-600/20",
        icon: <AlertTriangle className="h-3 w-3" />,
      };
    case "sent":
    default:
      return {
        className:
          "bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-300/70",
        icon: <Send className="h-3 w-3" />,
      };
  }
}

function DrawerSkeleton() {
  return (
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
  );
}

