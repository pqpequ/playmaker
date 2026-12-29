"use client";

import {
  AlertTriangle,
  Mail,
  MailOpen,
  MailWarning,
  MousePointerClick,
  Send,
  Ticket,
} from "lucide-react";
import type { FanEmailEventRow, FanHoldingRow } from "@/types/api";
import {
  formatDateTimeEt,
  formatShortDate,
  formatUsd,
} from "@/components/format";

interface FanHistorySectionsProps {
  holdings: FanHoldingRow[];
  recentEmailEvents: FanEmailEventRow[];
  targetGameId: string | null;
  preferredPlanType: string | null;
  emailClicks30d: number;
  emailOpens30d: number;
}

export function FanHistorySections({
  holdings,
  recentEmailEvents,
  targetGameId,
  preferredPlanType,
  emailClicks30d,
  emailOpens30d,
}: FanHistorySectionsProps) {
  return (
    <>
      {/* Ticket Holdings Table */}
      <section aria-label="Ticket holdings">
        <div className="mb-2 flex items-center justify-between">
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <Ticket className="h-4 w-4 text-sky-600" />
            Ticket Holdings
            <span className="text-xs font-normal text-slate-500 tabular-nums">
              ({holdings.length})
            </span>
          </h3>
          {preferredPlanType && (
            <span className="text-xs text-slate-500">
              Primary plan:{" "}
              <span className="font-medium capitalize text-slate-700">
                {preferredPlanType}
              </span>
            </span>
          )}
        </div>

        {holdings.length === 0 ? (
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
                  {holdings.map((h) => (
                    <HoldingRow
                      key={h.gameId}
                      holding={h}
                      isTargetGame={h.gameId === targetGameId}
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
            30d: {emailClicks30d} clicks · {emailOpens30d} opens
          </span>
        </div>

        {recentEmailEvents.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-xs text-slate-500">
            No email engagement recorded for this fan.
          </div>
        ) : (
          <ol className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
            {recentEmailEvents.map((ev) => (
              <EmailEventItem key={ev.eventId} event={ev} />
            ))}
          </ol>
        )}
      </section>
    </>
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
