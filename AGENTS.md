# Playmaker — Project Rules & Context

## Boundaries
- **`../candidate-repo/` is strictly read-only.** Never modify, move, or write files inside `candidate-repo/`.
- **All solution code, docs, configs, and agent setups live inside `playmaker/`.**
- **Technical documentation lives in `project/`:** All technical decisions (ADRs), data models, workflow specifications, ranking specs, API contracts, and parallel execution plans are documented and maintained in `playmaker/project/`. All implementation agents treat `playmaker/project/` as the authoritative spec.
- **Commit discipline:** Commit features, chores, and tasks incrementally as you go and keep them separate (never squash). When working alongside other agents, **only stage your own explicit file paths** (`git add <path>...`) — never run `git add -A` or `git add .`. Tag the first working rep-usable release `first-useful` early, then iterate on additional capabilities.

## Engineering Principles
- **Testing:** Unit test **business logic only** (transformations, restatement/DNC rules, scoring/ranking). Keep mocks and stubs lightweight and treat them as the exception, not the rule.
- **No UI tests for `first-useful`:** Do not write component, snapshot, or end-to-end UI tests during `first-useful`.
- **Sparse abstraction & flat hierarchies:** Prefer direct, readable code and flat module/component hierarchies. Introduce abstractions only when there is a concrete, immediate need.

## Project Objective
Build **Playmaker**, a greenfield ticket-sales intelligence and outreach application for the **Bayport Breakers** sales organization.

### Core Release (`first-useful`)
1. **Unified data model & nightly load pipeline:** Ingest and join ticketing orders, CRM contacts, email engagement, schedule, plan, and sales reps into a clean relational model. The pipeline must be idempotent (running it twice produces the exact same state) and accurately apply vendor restatement files.
2. **Sales rep call list:** For any upcoming home game, provide a ranked list of who a rep should call, with a clear, concise reason for each fan — immediately usable with zero training.
3. **Production deployment & one-command local dev:** A live deployed application plus a single command to spin up the full stack locally.

### Post-Core Expansion
- **Manager pacing view:** Track each remaining home game's ticket and revenue pace against plan, highlighting gaps and urgency.
- **Sales director Monday-morning insights:** High-leverage executive views (e.g., rep/team workload, hot inbound email signals, lapsed/refunded buyer follow-ups, section-level inventory gaps).

> Note: `../candidate-repo/ARCHITECTURE.md` describes a legacy platform and is out of scope for Playmaker's implementation — treat Playmaker as a greenfield build and use `ARCHITECTURE.md` only as optional domain context.

## Verified Source Dataset Invariants (`../candidate-repo/data/`)
As-of date: **2027-01-12** (activity through 2027-01-11). Arena timezone: **US Eastern (`America/New_York`)**.
- **`games.csv` (42 rows) & `plan.csv` (41 rows):** 20 `final`, 21 `scheduled`, 1 `postponed`. `G15` appears twice (postponed `2026-12-03`, rescheduled `2027-02-18`). Use the active/scheduled row for current schedule while preserving history if needed.
- **`ticketing_orders.csv` (67,858 rows):**
  - 266 exact duplicate `order_line_id` rows — must deduplicate.
  - `line_type`: `sale`, `refund`, `exchange_out`, `exchange_in`. `refund` and `exchange_out` already carry **negative** `seats` and `line_total_usd` (`seats * price_per_seat_usd == line_total_usd`).
  - `plan_type`: `season`, `partial`, `single`, `group`, `comp` (`comp` is `$0.00` revenue — distinguish paid vs. comp seats).
  - 257 normalized emails map to multiple `ticketing_account_id`s (same fan/name).
  - Emails have mixed case and leading/trailing whitespace; `created_at` is UTC (`Z`).
- **`corrections/ticketing_restatement_2027-01-05.csv` (860 rows):**
  - Replaces all order lines for the **US Eastern business day** of 2027-01-05 (`2027-01-05T05:00:00Z` <= `created_at` < `2027-01-06T05:00:00Z`, EST = UTC-5) — **not** UTC midnight-to-midnight.
  - Replaces 955 rows (`$138,727.05`) with 860 rows (`$169,725.69`, +`$30,998.64` delta; 835 matched/updated IDs, 120 removed, 25 added).
- **`crm_contacts.csv` (9,355 rows, 9,089 unique normalized emails):**
  - 266 duplicate normalized emails across distinct `contact_id`s.
  - **Compliance rule:** 7 duplicate-email pairs conflict on `do_not_call` (`true` on one row, `false`/null on another). Always merge conservatively (`do_not_call = true` if ANY row says true).
  - Dirty `do_not_call` values: `1`, `yes`, `Y`, `TRUE` → true; `0`, `no`, `N`, `FALSE`, `null`, `N/A`, `""` → false/unknown.
  - Dirty sentinel nulls across `phone`, `company`, `assigned_rep_id`: `""`, `null`, `NULL`, `N/A`, `-`.
  - Mixed-case `stage` (`Single Game Buyer` vs `single game buyer`); 3,701 unassigned contacts; 125 contacts with `company`; `last_activity_at` in `YYYY-MM-DD HH:MM:SS`.
- **`email_events.csv` (91,069 rows, 20,037 unique normalized emails):**
  - 0 duplicate `event_id`s; 11 campaigns (`CMP-2601`..`CMP-2611`).
  - `event_type`: `sent`, `open`, `click`, `bounce`, `unsubscribe`.
  - `event_at` is `MM/DD/YYYY HH:MM` in **US Eastern local time** (`2026-09-28` to `2027-01-11`).
- **Cross-system identity:**
  - Normalize emails with `trim(lower(email))`. Do **not** strip Gmail dots (reduces unique matches via collisions).
  - 20,347 unique normalized emails across all 3 systems (Orders: 11,816; CRM: 9,089; Email: 20,037; Orders ∩ CRM: 6,553; All three: 6,386).
