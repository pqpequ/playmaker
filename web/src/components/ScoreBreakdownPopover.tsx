"use client";

import type { CallListMode, ScoreBreakdown } from "@/types/api";

interface ScoreBreakdownPopoverProps {
  breakdown: ScoreBreakdown;
  mode: CallListMode;
  reason: string;
  isPinned: boolean;
  openUpward: boolean;
}

export function ScoreBreakdownPopover({
  breakdown,
  mode,
  reason,
  isPinned,
  openUpward,
}: ScoreBreakdownPopoverProps) {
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
