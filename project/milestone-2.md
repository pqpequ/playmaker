# Playmaker — Milestone 2 Plan (Expansion)

**Status:** Completed  
Built directly on top of the existing `core` and `mart` schemas with zero schema rewrites.

---

## 1. Manager Game Pacing Dashboard (`/pacing`)
- [x] **Backend (`GET /api/pacing`):** Implemented `getPacing()` in `web/src/lib/queries.ts` and `web/src/app/api/pacing/route.ts` returning all 21 remaining scheduled games (plus optional final games) joined with `mart.game_section_pacing` (`Club`, `Lower Bowl`, `Upper Bowl`), 7-day sales velocity, and season rollup KPIs (`PacingResponse`).
- [x] **Frontend (`/pacing`):**
  - Summary KPI strip (total remaining revenue gap, paid seats vs. plan, overall attainment %, games under 55%, 7-day revenue velocity).
  - Sortable 21-game pacing table (`date`, `revenueGapUsd`, `revenueAttainmentPct`) with progress bars, comp-seat counts, `G15` rescheduled callout, expandable section-level inventory & yield breakdown, and 1-click `"Open Call List →"` links into `/?gameId=...`.
- [x] **Navigation:** Activated the `Game Pacing` tab in `Header.tsx`.

---

## 2. Dedicated Sales Director Monday-Morning Page (`/insights`)
- [x] **Frontend (`/insights`):**
  - Top urgent games within 30 days (with direct `"Open Call List →"` actions).
  - Full-width **Unassigned CRM Pool** and **Whitespace Buyers** tables with filtering, sorting, and CSV export for CRM assignment/enrichment.
  - Per-rep workload comparison table (`repWorkloads`: callable book size, >60d overdue touches, 7d/30d hot clickers) to spot imbalances across the 20 reps.
  - Recent email campaign performance leaderboard (`recentCampaignClicks`: clicks & opens across latest campaigns) alongside lapsed & refund recovery queues.
- [x] **Navigation:** Activated the `Insights` tab in `Header.tsx`.

---

## 3. Rep Call-Outcome Logging (`app.call_outcomes`)
- [x] **Database:** Added `db/migrations/002_app_call_outcomes.sql` creating `app.call_outcomes` (`outcome_id`, `fan_id`, `game_id`, `rep_id`, `status`, `notes`, `snooze_until`, `created_at`, `updated_at`), isolated from nightly ETL reloads and joined via deterministic UUIDv5 `fan_id`.
- [x] **Backend:** Added `GET` and `POST /api/call-outcomes` (plus pure business-logic validation tests) to record call dispositions (`called`, `voicemail`, `interested`, `booked`, `not_interested`, `snooze`) and optional notes/snooze dates, and enriched `GET /api/call-list` + `GET /api/fans/[fanId]`.
- [x] **Frontend:** Added inline quick-disposition actions in `CallListTable.tsx` and a Log Call Outcome mini-form + chronological call history inside `FanDetailDrawer.tsx`.
