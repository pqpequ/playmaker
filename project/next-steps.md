# Playmaker — Next Steps & Product Backlog

This document tracks upcoming milestones, operational tasks, and future feature improvements for Playmaker.

---

## Completed (`first-useful` — Milestone 1)
- [x] Three-layer PostgreSQL 16 schema (`raw`, `core`, `mart`, plus isolated `app`) — `db/migrations/001_init.sql`
- [x] Idempotent Python (`uv` + `psycopg` + GCS) ETL with generalized US Eastern restatement loader, CRM survivorship, conservative `do_not_call` merge, and deterministic UUIDv5 `fan_id`
- [x] 5-signal `0–100` per-game call-list scoring engine, `Season & Premium` STH Add-On/Upgrade mode, soft `-5 pt` recent-contact cooldown, and top-2 reason generator
- [x] Milestone 1 REST API (`/api/health`, `/api/games`, `/api/reps`, `/api/call-list`, `/api/fans/[fanId]`)
- [x] Zero-training Rep Call List UI (Header + Freshness Badge + Rep Selector, 21-game Selector Strip with `G15` Rescheduled tag, Filter Chips, Score Breakdown popover, Fan Detail Slide-Over Drawer)
- [x] One-command local stack (`docker compose up --build`) verified end-to-end with double-run idempotency
- [x] GCP deployment blueprints (`cloudbuild.yaml`, `infra/gcp-setup.sh`, `infra/deploy-manual.sh`, multi-stage standalone Dockerfiles)

---

## Next Up: Milestone 2 — Leadership Views & Rep Workflow

### 1. Manager Game Pacing Dashboard (`/pacing`)
- [ ] Backend: Implement `GET /api/pacing` (`web/src/app/api/pacing/route.ts` + `web/src/lib/queries.ts`) returning all 21 remaining games joined with `mart.game_section_pacing` (`Club`, `Lower Bowl`, `Upper Bowl`), 7-day sales velocity, and season rollup KPIs.
- [ ] Frontend: Build `/pacing` page with summary KPI cards, sortable game pacing table (date / revenue gap / attainment %), section-level yield breakdown, `G15` rescheduled callout, and 1-click `"Open Call List →"` links into `/?gameId=...`.
- [ ] Navigation: Activate the `Game Pacing` tab in `Header.tsx`.

### 2. Sales Director Monday-Morning Insights (`/insights`)
- [ ] Backend: Implement `GET /api/insights` (`web/src/app/api/insights/route.ts` + `web/src/lib/queries.ts`) covering:
  - Top 5 urgent games (next 30 days by revenue gap)
  - Team & rep book coverage health (callable count, overdue >60d touches, 7d/30d email clickers)
  - **Unassigned CRM Pool** stats (`2,836` callable, `752` ≥$500 spend, `105` 7d clickers) + top 15 unworked fans for manager assignment
  - **Whitespace Buyers** stats (`5,267` ticket buyers outside CRM, `$3.39M` spend, `2,963` repeat buyers) + top 15 repeat uncaptured buyers
  - Lapsed & refund recovery summary + recent email campaign engagement
- [ ] Frontend: Build `/insights` page with coverage-gap KPI cards, rep workload table, and interactive preview tables opening the existing `FanDetailDrawer`.
- [ ] Navigation: Activate the `Insights` tab in `Header.tsx`.

### 3. Rep Call-Outcome Logging (`app.call_outcomes`)
- [ ] Database: Add `db/migrations/002_app_call_outcomes.sql` creating `app.call_outcomes` (isolated from nightly ETL `TRUNCATE`, linked via deterministic UUIDv5 `fan_id`).
- [ ] Backend: Add `GET` / `POST /api/call-outcomes` to record call dispositions (`called`, `voicemail`, `interested`, `booked`, `snooze`), optional `snooze_until`, and rep notes.
- [ ] Frontend: Add inline quick-disposition actions in `CallListTable.tsx` and call history log inside `FanDetailDrawer.tsx`.

---

## Deployment & Operations (GCP Production)
- [ ] Push `main` and `first-useful` tag to remote repository.
- [ ] Run `infra/gcp-setup.sh` to provision Artifact Registry, Cloud Storage bucket, Cloud SQL PostgreSQL 16, Secret Manager `DATABASE_URL`, least-privilege service accounts, Cloud Run Service (`playmaker-web`), Cloud Run Job (`playmaker-etl`), and Cloud Scheduler nightly trigger (`0 5 * * *` `America/New_York`).
- [ ] Upload initial CSV drops + `corrections/` restatement file to Cloud Storage and run `gcloud run jobs execute playmaker-etl --wait`.
- [ ] Verify live HTTPS URL + `GET /api/health` (`200 OK`) and add the live URL to `README.md`.
- [ ] Configure Cloud Monitoring alerts:
  - Cloud Run Job failure alert (non-zero exit code)
  - Uptime check alert on `GET /api/health` returning HTTP `503` (stale >26h or DB unreachable)

---

## Future Improvements & Backlog (Post-Milestone 2)

### Product & Sales Intelligence
- [ ] **Closed-Loop Conversion Attribution:** Track which calls logged in `app.call_outcomes` convert into new `core.fact_order_line` purchases within 7–14 days to measure rep ROI and empirically tune the 5-signal weights.
- [ ] **CRM Write-Back & Lead Claiming:** Allow managers to assign Unassigned CRM contacts (or create CRM contacts from high-spend Whitespace Buyers) directly into the CRM via API instead of manual export.
- [ ] **Suppression-Checked Email Outreach Export:** One-click CSV export of high-spend Whitespace Buyers strictly filtered by `is_email_outreach_eligible = TRUE` (excluding unsubscribes and bounces) for marketing campaigns.
- [ ] **Team-Specific Ranking Presets:** Allow managers to adjust or save scoring presets for special pushes (e.g., Rivalry Week, Group Night, Partial Plan Renewal).

### Data Platform & Observability
- [ ] **Per-Source Freshness Lineage & In-App Failure Banner:** Extend `ADR-008` with an independent audit transaction and `raw.etl_run_sources` so reps see exact per-source watermarks (Ticketing, CRM, Email) and an explicit warning banner if the latest nightly run failed.
- [ ] **Incremental / Partitioned ETL:** Transition `core.fact_order_line` and `core.fact_email_event` from full atomic reload to incremental/partitioned loads once multi-season history scales into tens of millions of rows.
- [ ] **Automated Data Anomaly Checks:** Alert when nightly row volume or daily revenue swings outside expected bands (e.g., truncated vendor export).

### Security, Quality & Engineering
- [ ] **Authentication & RBAC:** Integrate Google Workspace / OIDC (or Cloud Run IAP) so reps automatically land on their own book while Manager/Director views (`/pacing`, `/insights`, `All Reps`) are role-gated.
- [ ] **Playwright E2E & Accessibility Audit:** Add lightweight end-to-end smoke tests covering the core rep call-list flow, drawer, and pacing dashboard once UI patterns stabilize post-`first-useful`.
- [ ] **Read-Replica / Caching Layer:** Add response caching or Cloud SQL read replicas only if concurrent usage grows beyond the 50-user sales org.
