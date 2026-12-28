import type { CallOutcomeStatus, CrmStage } from "@/types/api";

const MONTHS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export function formatUsd(amount: number, showDecimals = false): string {
  const abs = Math.abs(amount);
  const formatted = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  }).format(abs);
  return amount < 0 ? `-${formatted}` : formatted;
}

export function formatCompactUsd(amount: number): string {
  const abs = Math.abs(amount);
  const sign = amount < 0 ? "-" : "";
  if (abs >= 1_000_000) {
    return `${sign}$${(abs / 1_000_000).toFixed(1)}M`;
  }
  if (abs >= 1_000) {
    return `${sign}$${Math.round(abs / 1_000)}k`;
  }
  return `${sign}$${Math.round(abs)}`;
}

/**
 * Formats revenue gap (plan - actual). Positive gap means behind plan ("-$189k");
 * zero or negative gap means at/ahead of plan ("+$12k").
 */
export function formatCompactGap(revenueGapUsd: number): string {
  if (revenueGapUsd > 0) {
    return `-${formatCompactUsd(revenueGapUsd)}`;
  }
  if (revenueGapUsd < 0) {
    return `+${formatCompactUsd(Math.abs(revenueGapUsd))}`;
  }
  return "$0";
}

export function formatShortDate(isoDate: string): string {
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  const monthIdx = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  const month = MONTHS_SHORT[monthIdx];
  if (!month || Number.isNaN(day)) return isoDate;
  return `${month} ${day}`;
}

export function formatLongDate(isoDate: string): string {
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  const year = parts[0];
  const monthIdx = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  const month = MONTHS_SHORT[monthIdx];
  if (!month || Number.isNaN(day) || !year) return isoDate;
  return `${month} ${day}, ${year}`;
}

export function formatTimestampEt(isoTimestamp: string | null): string {
  if (!isoTimestamp) return "Unknown";
  const d = new Date(isoTimestamp);
  if (Number.isNaN(d.getTime())) return isoTimestamp;
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(d) + " ET";
  } catch {
    return d.toISOString();
  }
}

export function formatDateTimeEt(isoTimestamp: string | null): string {
  if (!isoTimestamp) return "Never";
  const d = new Date(isoTimestamp);
  if (Number.isNaN(d.getTime())) return isoTimestamp;
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(d) + " ET";
  } catch {
    return d.toISOString();
  }
}

export function formatPuckDrop(hhmm: string): string {
  const parts = hhmm.split(":");
  const hourNum = Number(parts[0]);
  const minute = parts[1] ?? "00";
  if (Number.isNaN(hourNum)) return hhmm;
  const suffix = hourNum >= 12 ? "PM" : "AM";
  const hour12 = hourNum % 12 === 0 ? 12 : hourNum % 12;
  return `${hour12}:${minute} ${suffix}`;
}

export function formatRelativeDays(days: number | null): string {
  if (days === null) return "Never";
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  return `${days}d ago`;
}

export function formatDaysUntil(days: number): string {
  if (days < 0) return `${Math.abs(days)}d ago`;
  if (days === 0) return "Game day";
  if (days === 1) return "Tomorrow";
  return `In ${days} days`;
}

export function getAttainmentBadgeClass(pct: number): string {
  if (pct < 50) {
    return "bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-600/20";
  }
  if (pct < 65) {
    return "bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-600/20";
  }
  return "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/20";
}

export function getScorePillClass(score: number): string {
  if (score >= 75) {
    return "bg-emerald-600 text-white shadow-xs ring-1 ring-emerald-700/20";
  }
  if (score >= 55) {
    return "bg-sky-600 text-white shadow-xs ring-1 ring-sky-700/20";
  }
  if (score >= 35) {
    return "bg-amber-100 text-amber-900 ring-1 ring-inset ring-amber-500/30";
  }
  return "bg-slate-100 text-slate-700 ring-1 ring-inset ring-slate-300";
}

export function formatStageLabel(
  stage: CrmStage | null,
  gamesPurchasedCount: number
): string | null {
  if (!stage) return null;
  if (stage === "Single Game Buyer" && gamesPurchasedCount >= 2) {
    return "Repeat Single-Game";
  }
  return stage;
}

export function getStageBadgeClass(stage: CrmStage | null): string {
  switch (stage) {
    case "Season Ticket Holder":
      return "bg-indigo-50 text-indigo-700 ring-1 ring-inset ring-indigo-600/20";
    case "Partial Plan":
      return "bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-600/20";
    case "Group":
      return "bg-violet-50 text-violet-700 ring-1 ring-inset ring-violet-600/20";
    case "Single Game Buyer":
      return "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/20";
    case "Lapsed":
      return "bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-600/20";
    case "Prospect":
      return "bg-slate-100 text-slate-700 ring-1 ring-inset ring-slate-300/80";
    case "Lead":
      return "bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-300/70";
    default:
      return "bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-200";
  }
}

export const CALL_OUTCOME_OPTIONS: ReadonlyArray<{
  status: CallOutcomeStatus;
  label: string;
  shortLabel: string;
}> = [
  { status: "called", label: "Called", shortLabel: "Called" },
  { status: "voicemail", label: "Left Voicemail", shortLabel: "Voicemail" },
  { status: "interested", label: "Interested", shortLabel: "Interested" },
  { status: "booked", label: "Booked", shortLabel: "Booked" },
  {
    status: "not_interested",
    label: "Not Interested",
    shortLabel: "Not Interested",
  },
  { status: "snooze", label: "Snooze 7d", shortLabel: "Snoozed" },
];

export function formatOutcomeLabel(status: CallOutcomeStatus): string {
  const found = CALL_OUTCOME_OPTIONS.find((o) => o.status === status);
  return found ? found.shortLabel : status;
}

export function getOutcomeBadgeClass(status: CallOutcomeStatus): string {
  switch (status) {
    case "booked":
      return "bg-emerald-600 text-white ring-1 ring-emerald-700/20";
    case "interested":
      return "bg-sky-50 text-sky-800 ring-1 ring-inset ring-sky-600/25";
    case "called":
      return "bg-indigo-50 text-indigo-800 ring-1 ring-inset ring-indigo-600/20";
    case "voicemail":
      return "bg-slate-100 text-slate-700 ring-1 ring-inset ring-slate-300/80";
    case "snooze":
      return "bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-600/25";
    case "not_interested":
      return "bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-600/20";
    default:
      return "bg-slate-100 text-slate-700 ring-1 ring-inset ring-slate-300";
  }
}

export function computeSnoozeDate(
  baseIsoDate: string | null | undefined,
  days = 7
): string {
  let d: Date;
  if (baseIsoDate && /^\d{4}-\d{2}-\d{2}$/.test(baseIsoDate)) {
    const [y, m, day] = baseIsoDate.split("-").map(Number);
    d = new Date(Date.UTC(y ?? 2027, (m ?? 1) - 1, day ?? 1));
  } else {
    d = new Date();
  }
  d.setUTCDate(d.getUTCDate() + days);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dayStr = String(d.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${dayStr}`;
}
