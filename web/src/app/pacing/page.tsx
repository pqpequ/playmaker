import type { Metadata } from "next";
import { PacingDashboard } from "@/components/PacingDashboard";

export const metadata: Metadata = {
  title: "Game Pacing — Playmaker · Bayport Breakers",
  description:
    "Manager game pacing dashboard tracking seats, revenue plan attainment, 7-day sales velocity, and section yield.",
};

export default function PacingPage() {
  return <PacingDashboard />;
}
