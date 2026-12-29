"use client";

import {
  Building2,
  Check,
  ChevronRight,
  Clock,
  Copy,
  MailWarning,
  Phone,
} from "lucide-react";
import type { CallListItem, CallOutcomeRecord } from "@/types/api";
import {
  formatRelativeDays,
  formatStageLabel,
  formatTimestampEt,
  formatUsd,
  getScorePillClass,
  getStageBadgeClass,
} from "@/components/format";
import { ScoreBreakdownPopover } from "@/components/ScoreBreakdownPopover";
import { OutcomePicker } from "@/components/OutcomePicker";

interface CallListRowProps {
  item: CallListItem;
  gameId: string | null;
  activeRepId?: string;
  asOfDate?: string | null;
  isSelected: boolean;
  isManagerView: boolean;
  openUpward: boolean;
  calledAt: string | null;
  onToggleCalled?: () => void;
  isPinned: boolean;
  onTogglePin: () => void;
  isOutcomeOpen: boolean;
  onToggleOutcome: () => void;
  onCloseOutcome: () => void;
  onOutcomeLogged?: (outcome: CallOutcomeRecord) => void;
  onOutcomeError: (message: string | null) => void;
  isCopied: boolean;
  onCopyPhone: (fanId: string, phone: string) => void;
  onSelectFan: (fanId: string) => void;
}

export function CallListRow({
  item,
  gameId,
  activeRepId,
  asOfDate,
  isSelected,
  isManagerView,
  openUpward,
  calledAt,
  onToggleCalled,
  isPinned,
  onTogglePin,
  isOutcomeOpen,
  onToggleOutcome,
  onCloseOutcome,
  onOutcomeLogged,
  onOutcomeError,
  isCopied,
  onCopyPhone,
  onSelectFan,
}: CallListRowProps) {
  const displayName = item.fullName?.trim() || item.email;
  const phoneToDial = item.phoneE164 ?? item.phoneDisplay;
  const phoneLabel = item.phoneDisplay ?? item.phoneE164;
  const reasonParts = item.reason.split(" · ");
  const isCalled = calledAt !== null;
  const outcomeRepId =
    activeRepId && activeRepId !== "ALL" ? activeRepId : item.assignedRepId;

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
                item.crmStage === "Single Game Buyer" &&
                item.gamesPurchasedCount >= 2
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
            Rep:{" "}
            <span className="font-medium text-slate-600">
              {item.assignedRepName}
            </span>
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
              <span
                className={
                  index === 0 ? "font-semibold text-slate-900" : "text-slate-700"
                }
              >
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
        <OutcomePicker
          fanId={item.fanId}
          displayName={displayName}
          gameId={gameId}
          repId={outcomeRepId}
          asOfDate={asOfDate}
          latestOutcome={item.latestOutcome}
          isOpen={isOutcomeOpen}
          openUpward={openUpward}
          onToggleOpen={onToggleOutcome}
          onClose={onCloseOutcome}
          onOutcomeLogged={onOutcomeLogged}
          onError={onOutcomeError}
        />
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
