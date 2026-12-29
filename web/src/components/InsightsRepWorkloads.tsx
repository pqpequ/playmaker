"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowUpDown, Users } from "lucide-react";
import type { RepTeam, RepWorkloadRow } from "@/types/api";

type RepSortKey = "team" | "callable" | "overdue" | "clicks7d" | "clicks30d";

const TEAM_ORDER: readonly RepTeam[] = [
  "Inside Sales",
  "Group Sales",
  "Season & Premium",
];

interface InsightsRepWorkloadsProps {
  repWorkloads: RepWorkloadRow[];
}

export function InsightsRepWorkloads({
  repWorkloads,
}: InsightsRepWorkloadsProps) {
  const [teamFilter, setTeamFilter] = useState<RepTeam | "ALL">("ALL");
  const [repSort, setRepSort] = useState<RepSortKey>("overdue");

  const displayedReps = useMemo(() => {
    const filtered =
      teamFilter === "ALL"
        ? repWorkloads
        : repWorkloads.filter((r) => r.team === teamFilter);

    return [...filtered].sort((a, b) => {
      switch (repSort) {
        case "callable":
          return b.callableFans - a.callableFans;
        case "overdue":
          return b.overdueTouch60dCount - a.overdueTouch60dCount;
        case "clicks7d":
          return b.hotClickers7dCount - a.hotClickers7dCount;
        case "clicks30d":
          return b.hotClickers30dCount - a.hotClickers30dCount;
        case "team":
        default: {
          const teamDiff =
            TEAM_ORDER.indexOf(a.team) - TEAM_ORDER.indexOf(b.team);
          if (teamDiff !== 0) return teamDiff;
          return a.name.localeCompare(b.name);
        }
      }
    });
  }, [repWorkloads, teamFilter, repSort]);

  return (
    <section
      aria-label="Sales rep workload health"
      className="rounded-xl border border-slate-200 bg-white shadow-xs xl:col-span-7"
    >
      <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <Users className="h-4 w-4 text-sky-600" />
            Sales Rep Workload Health
            <span className="text-xs font-normal text-slate-500 tabular-nums">
              ({displayedReps.length})
            </span>
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Spot overdue touch backlogs and unworked hot clickers per rep book.
          </p>
        </div>

        {/* Team Filter Pills */}
        <div className="flex flex-wrap items-center gap-1">
          {(["ALL", ...TEAM_ORDER] as const).map((team) => {
            const active = teamFilter === team;
            return (
              <button
                key={team}
                type="button"
                onClick={() => setTeamFilter(team)}
                className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                  active
                    ? "border-[#0b2545] bg-[#0b2545] text-white"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                {team === "ALL" ? "All Teams" : team}
              </button>
            );
          })}
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/70 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              <th className="px-4 py-2.5">
                <SortHeaderButton
                  label="Rep & Team"
                  active={repSort === "team"}
                  onClick={() => setRepSort("team")}
                />
              </th>
              <th className="px-3 py-2.5 text-right">
                <SortHeaderButton
                  label="Callable Book"
                  active={repSort === "callable"}
                  onClick={() => setRepSort("callable")}
                  align="right"
                />
              </th>
              <th className="px-3 py-2.5 text-right">
                <SortHeaderButton
                  label="Overdue >60d"
                  active={repSort === "overdue"}
                  onClick={() => setRepSort("overdue")}
                  align="right"
                />
              </th>
              <th className="px-3 py-2.5 text-right">
                <SortHeaderButton
                  label="Hot 7d"
                  active={repSort === "clicks7d"}
                  onClick={() => setRepSort("clicks7d")}
                  align="right"
                />
              </th>
              <th className="px-4 py-2.5 text-right">
                <SortHeaderButton
                  label="Hot 30d"
                  active={repSort === "clicks30d"}
                  onClick={() => setRepSort("clicks30d")}
                  align="right"
                />
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 tabular-nums">
            {displayedReps.map((rep) => {
              const overduePct =
                rep.callableFans > 0
                  ? Math.round(
                      (rep.overdueTouch60dCount / rep.callableFans) * 100
                    )
                  : 0;
              return (
                <tr key={rep.repId} className="hover:bg-slate-50/80">
                  <td className="px-4 py-2.5">
                    <Link
                      href={`/?repId=${encodeURIComponent(rep.repId)}`}
                      className="font-semibold text-slate-900 hover:text-sky-700"
                    >
                      {rep.name}
                    </Link>
                    <div className="text-[11px] text-slate-500">
                      {rep.team} · {rep.repId}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-right font-semibold text-slate-900">
                    {rep.callableFans.toLocaleString()}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <span
                      className={
                        rep.overdueTouch60dCount > 0
                          ? "font-semibold text-amber-800"
                          : "text-slate-500"
                      }
                    >
                      {rep.overdueTouch60dCount.toLocaleString()}
                    </span>
                    <span className="ml-1 text-[10px] text-slate-400">
                      ({overduePct}%)
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <span
                      className={
                        rep.hotClickers7dCount > 0
                          ? "rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20"
                          : "text-slate-400"
                      }
                    >
                      {rep.hotClickers7dCount}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-right font-medium text-slate-700">
                    {rep.hotClickers30dCount.toLocaleString()}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function SortHeaderButton({
  label,
  active,
  onClick,
  align = "left",
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  align?: "left" | "right";
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1 uppercase tracking-wider transition hover:text-slate-900 ${
        align === "right" ? "ml-auto justify-end" : ""
      } ${active ? "text-[#0b2545]" : "text-slate-500"}`}
    >
      <span>{label}</span>
      <ArrowUpDown
        className={`h-3 w-3 ${active ? "text-sky-600" : "opacity-50"}`}
      />
    </button>
  );
}
