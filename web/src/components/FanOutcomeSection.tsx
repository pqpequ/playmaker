"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ClipboardCheck, History, Loader2 } from "lucide-react";
import type {
  ApiErrorResponse,
  CallOutcomeRecord,
  CallOutcomeStatus,
  CreateCallOutcomeRequest,
} from "@/types/api";
import {
  CALL_OUTCOME_OPTIONS,
  computeSnoozeDate,
  formatDateTimeEt,
  formatOutcomeLabel,
  formatShortDate,
  getOutcomeBadgeClass,
} from "@/components/format";

interface FanOutcomeSectionProps {
  fanId: string;
  gameId: string | null;
  assignedRepId: string | null;
  activeRepId?: string | null;
  asOfDate?: string | null;
  callOutcomes: CallOutcomeRecord[];
  onSaved: (outcome: CallOutcomeRecord) => void;
}

export function FanOutcomeSection({
  fanId,
  gameId,
  assignedRepId,
  activeRepId,
  asOfDate,
  callOutcomes,
  onSaved,
}: FanOutcomeSectionProps) {
  const [outcomeStatus, setOutcomeStatus] =
    useState<CallOutcomeStatus>("called");
  const [outcomeNotes, setOutcomeNotes] = useState("");
  const [snoozeUntil, setSnoozeUntil] = useState(() =>
    computeSnoozeDate(asOfDate, 7)
  );
  const [savingOutcome, setSavingOutcome] = useState(false);
  const [outcomeError, setOutcomeError] = useState<string | null>(null);
  const [outcomeSavedBanner, setOutcomeSavedBanner] = useState(false);
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
    };
  }, []);

  useEffect(() => {
    setOutcomeStatus("called");
    setOutcomeNotes("");
    setSnoozeUntil(computeSnoozeDate(asOfDate, 7));
    setOutcomeError(null);
    setOutcomeSavedBanner(false);
  }, [fanId, gameId, asOfDate]);

  const handleSaveOutcome = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gameId || savingOutcome) return;

    setSavingOutcome(true);
    setOutcomeError(null);
    setOutcomeSavedBanner(false);

    const payload: CreateCallOutcomeRequest = {
      fanId,
      gameId,
      repId: activeRepId && activeRepId !== "ALL" ? activeRepId : assignedRepId,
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

      onSaved(saved);
      setOutcomeNotes("");
      setOutcomeSavedBanner(true);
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

  return (
    <>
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
    </>
  );
}
