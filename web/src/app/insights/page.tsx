import type { Metadata } from "next";
import { InsightsDashboard } from "@/components/InsightsDashboard";

export const metadata: Metadata = {
  title: "Director Insights — Playmaker · Bayport Breakers",
  description:
    "Sales Director Monday-morning command center: urgent 30-day games, whitespace buyers, unassigned CRM pool, rep workloads, and campaign signals.",
};

export default function InsightsPage() {
  return <InsightsDashboard />;
}
