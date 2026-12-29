"use client";

import { useState } from "react";
import { Check, ChevronDown, Loader2, Plus } from "lucide-react";
import type {
  ApiErrorResponse,
  CallOutcomeRecord,
  CallOutcomeStatus,
  CreateCallOutcomeRequest,
} from "@/types/api";
import {
  CALL_OUTCOME_OPTIONS,
  computeSnoozeDate,
  formatOutcomeLabel,
  formatShortDate,
  getOutcomeBadgeClass,
} from "@/components/format";

interface OutcomePickerProps {
  fanId: string;
  displayName: string;
  gameId: string | null;
  repId: string | null;
  asOfDate?: string | null;
  latestOutcome?: CallOutcomeRecord | null;
  isOpen: boolean;
  openUpward: boolean;
  onToggleOpen: () => void;
  onClose: () => void;
  onOutcomeLogged?: (outcome: CallOutcomeRecord) => void;
  onError: (message: string | null) => void;
}

export function OutcomePicker({
  fanId,
  displayName,
  gameId,
  repId,
  asOfDate,
  latestOutcome,
  isOpen,
  openUpward,
  onToggleOpen,
  onClose,
  onOutcomeLogged,
  onError,
}: OutcomePickerProps) {
  const [saving, setSaving] = useState(false);

  const handleSelect = async (status: CallOutcomeStatus) => {
    if (!gameId || saving) return;
    setSaving(true);
    onError(null);

    const payload: CreateCallOutcomeRequest = {
      fanId,
      gameId,
      repId,
      status,
      snoozeUntil: status === "snooze" ? computeSnoozeDate(asOfDate, 7) : null,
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
      onClose();
    } catch (err: unknown) {
      onError(
        err instanceof Error ? err.message : "Failed to save call outcome."
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="relative inline-block">
      <button
        type="button"
        disabled={saving}
        aria-expanded={isOpen}
        aria-label={
          latestOutcome
            ? `Call outcome: ${formatOutcomeLabel(latestOutcome.status)}. Click to update`
            : `Log call outcome for ${displayName}`
        }
        onClick={(e) => {
          e.stopPropagation();
          onToggleOpen();
        }}
        title={
          latestOutcome?.notes
            ? `Note: ${latestOutcome.notes}`
            : latestOutcome?.snoozeUntil
              ? `Snoozed until ${formatShortDate(latestOutcome.snoozeUntil)}`
              : "Log call disposition"
        }
        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition focus:outline-none focus:ring-2 focus:ring-sky-500/40 disabled:opacity-60 ${
          latestOutcome
            ? getOutcomeBadgeClass(latestOutcome.status)
            : "border border-dashed border-slate-300 bg-white text-slate-500 hover:border-slate-400 hover:bg-slate-50 hover:text-slate-800"
        }`}
      >
        {saving ? (
          <Loader2 className="h-3 w-3 animate-spin" />
        ) : latestOutcome ? (
          <>
            <span>{formatOutcomeLabel(latestOutcome.status)}</span>
            <ChevronDown className="h-3 w-3 opacity-70" />
          </>
        ) : (
          <>
            <Plus className="h-3 w-3" />
            <span>Log</span>
          </>
        )}
      </button>

      {latestOutcome?.status === "snooze" && latestOutcome.snoozeUntil && (
        <div className="mt-0.5 text-[10px] text-amber-800 tabular-nums">
          until {formatShortDate(latestOutcome.snoozeUntil)}
        </div>
      )}

      {isOpen && (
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
            const isCurrent = latestOutcome?.status === opt.status;
            return (
              <button
                key={opt.status}
                type="button"
                role="menuitem"
                disabled={saving}
                onClick={(e) => {
                  e.stopPropagation();
                  void handleSelect(opt.status);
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
  );
}
