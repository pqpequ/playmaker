"use client";

import {
  AlertTriangle,
  Award,
  Check,
  Copy,
  Mail,
  MailWarning,
  Phone,
  PhoneOff,
  User,
} from "lucide-react";
import type { FanDetailResponse } from "@/types/api";
import {
  formatDateTimeEt,
  formatShortDate,
  formatUsd,
  getScorePillClass,
} from "@/components/format";

interface FanSummaryCardsProps {
  fan: FanDetailResponse["fan"];
  targetGameContext: FanDetailResponse["targetGameContext"];
  copiedField: "phone" | "email" | null;
  onCopy: (field: "phone" | "email", value: string) => void;
}

export function FanSummaryCards({
  fan,
  targetGameContext: ctx,
  copiedField,
  onCopy,
}: FanSummaryCardsProps) {
  return (
    <>
      {/* Contact & Compliance Card */}
      <section
        aria-label="Contact and compliance"
        className="rounded-xl border border-slate-200 bg-slate-50/70 p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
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
                    onCopy("phone", fan.phoneDisplay ?? fan.phoneE164 ?? "")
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

          <div className="flex items-center gap-1.5 text-xs text-slate-700">
            <Mail className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <span className="truncate font-medium">{fan.email}</span>
            <button
              type="button"
              onClick={() => onCopy("email", fan.email)}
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
          {!fan.doNotCall && !fan.emailUnsubscribed && !fan.emailBounced && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
              <Check className="h-3 w-3" />
              Compliant (Phone &amp; Email OK)
            </span>
          )}

          <span className="mx-1 text-slate-300" aria-hidden="true">
            |
          </span>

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
            <span className="font-semibold text-sky-900">Why call: </span>
            {ctx.reason}
          </div>

          <div className="mt-3.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {(
              [
                { label: "Intent", val: ctx.scoreBreakdown.intent, max: 30, isCadence: false },
                { label: "Value", val: ctx.scoreBreakdown.value, max: 25, isCadence: false },
                {
                  label: ctx.mode === "sth_addon" ? "STH Scale" : "Game Fit",
                  val: ctx.scoreBreakdown.fit,
                  max: 20,
                  isCadence: false,
                },
                { label: "Momentum", val: ctx.scoreBreakdown.momentum, max: 15, isCadence: false },
                { label: "Cadence", val: ctx.scoreBreakdown.cadence, max: 10, isCadence: true },
              ] as const
            ).map((bar) => {
              const isNeg = bar.val < 0;
              const widthPct = isNeg
                ? Math.min(100, (Math.abs(bar.val) / 5) * 100)
                : Math.min(100, Math.max(0, (bar.val / bar.max) * 100));
              return (
                <div key={bar.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs tabular-nums">
                    <span className="font-medium text-slate-600">{bar.label}</span>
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
                        isNeg ? "bg-amber-500" : bar.val > 0 ? "bg-sky-600" : "bg-slate-200"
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
    </>
  );
}
