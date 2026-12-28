# Playmaker — Fan Prioritization Engine & User Workflows

**Status:** Approved  
**Reference Schema:** [data-model.md](./data-model.md) (`core.dim_fan`, `core.dim_rep`, `core.dim_game`, `mart.fan_360`, `mart.fan_game_holdings`, `mart.game_pacing`, `mart.game_section_pacing`, `mart.data_freshness`)

---

## 1. Rep Book Ownership & Territory Segmentation

Within CRM (`9,089` canonical fans; `7,332` callable with phone and `do_not_call = FALSE`), rep books are segmented cleanly by sales team and lifecycle stage:

| CRM Stage | Season & Premium (6 reps) | Group Sales (4 reps) | Inside Sales (10 reps) | Unassigned (Leadership View Only) |
|---|---:|---:|---:|---:|
| **Season Ticket Holder** | 700 (576 callable) | — | — | — |
| **Partial Plan** | — | — | 1,600 (1,258) | — |
| **Group** (Corporate) | — | 120 (94) | — | — |
| **Single Game Buyer** | — | — | 2,120 (1,734) | 2,049 (1,626) |
| **Lapsed** | — | — | 341 (276) | 463 (381) |
| **Prospect** | — | — | 354 (293) | 518 (419) |
| **Lead** | — | — | 326 (265) | 498 (410) |
| **Total (Callable)** | **700 (576)** | **120 (94)** | **4,741 (3,826)** | **3,528 (2,836)** |
| **Avg Callable Book / Rep** | **96 / rep** | **23.5 / rep** | **383 / rep** | *Managed by leadership* |

### Territory Boundaries
- **Sales Reps (`My Book`):** Reps work exclusively within their assigned CRM book (`core.dim_fan.assigned_rep_id = :rep_id`). This preserves CRM territory discipline and prevents multiple reps from double-dialing unassigned fans.
- **Season & Premium Special Mode (`STH Add-On / Upgrade Mode`):** All 700 Season Ticket Holders already hold seats for all 21 remaining home games. When a `Season & Premium` rep opens any game's call list, Playmaker automatically runs in **STH Add-On / Upgrade Mode**—surfacing their callable STHs for guest seat add-ons, Club upgrades, and suite opportunities, clearly badged `"Already holds seats — Guest Add-On / Upgrade"`.
- **Sales Managers & Directors:** Access an **All Reps / Team View** on the call list, a **Game Pacing Dashboard**, and a **Coverage Gap / Leadership Insights** view surfacing both the **Unassigned CRM Pool** (`2,836` callable fans; `752` with ≥`$500` spend; `105` clicked emails in last 7 days) and **Whitespace Buyers** (`5,267` ticket buyers not in CRM; `$3,386,709.22` net revenue; `2,876` repeat buyers) for structured CRM assignment and territory planning.

---

## 2. Hard Eligibility Rules (Per-Game Call List)

Before scoring a fan for target game `G` (`core.dim_game.game_id = :game_id`), apply these hard filters:

1. **Compliance (Strict — Never Overridden):**
   `f.do_not_call = FALSE` (hard-excludes all 454 DNC fans, including merged duplicate conflicts).
2. **Phone Reachability:**
   `f.phone_e164 IS NOT NULL` (`f360.is_callable = TRUE`).
   *(Email unsubscribes and bounces are NOT hard-excluded from phone calls; they display a subtle channel warning badge so reps know not to promise an email follow-up.)*
3. **Territory Scope:**
   - Rep view (`scope = 'rep'`): `f.assigned_rep_id = :rep_id`.
   - Manager/All-Reps view (`scope = 'all'` or `scope = 'team'`): `f.assigned_rep_id IS NOT NULL` (optionally filtered by `r.team = :team`). Unassigned CRM fans (`assigned_rep_id IS NULL`) are excluded from rep call sheets and surfaced only on leadership coverage-gap views.
4. **Seat-Holding Exclusion vs. STH Add-On Mode:**
   - **Standard Mode (`Inside Sales`, `Group Sales`, `All Reps`):** Exclude fans who already hold active seats for game `G`: `COALESCE(h.has_active_seats, FALSE) = FALSE` (equivalently `COALESCE(h.net_seats, 0) <= 0`). Fans with `net_seats = 0` who refunded or exchanged out of game `G` **remain eligible** and receive a recovery boost.
   - **STH Add-On / Upgrade Mode (automatically active when selected rep's team is `'Season & Premium'`):** Include the rep's callable Season Ticket Holders (`f.crm_stage = 'Season Ticket Holder'`) even though `h.has_active_seats = TRUE`, explicitly tagging each row with `mode = 'sth_addon'` and badge `"Already holds seats — Guest Add-On / Upgrade"`.

---

## 3. Transparent Scoring Engine (0–100 Scale)

Every eligible fan receives a deterministic score from `0` to `100` for target game `G`, computed directly from `core.dim_fan`, `mart.fan_360`, `mart.fan_game_holdings`, `core.dim_game`, and `mart.data_freshness.as_of_date` (`AS_OF`).

Let:
- `days_since_click = (AS_OF - (f360.last_email_click_at AT TIME ZONE 'America/New_York')::date)`
- `days_since_sale = (AS_OF - (f360.last_purchase_at AT TIME ZONE 'America/New_York')::date)`
- `days_since_crm = (AS_OF - (f.last_crm_activity_at AT TIME ZONE 'America/New_York')::date)`
- `same_opponent = (g.opponent = ANY(f360.opponents_purchased))`

### Component 1: Recent Email Intent (`0–30 pts`)
Email intent decays steeply in direct sales, and any click already followed by a newer purchase (`last_purchase_at > last_email_click_at`) is treated as **already converted** (`0` intent points so purchase momentum leads instead):

| Condition (when click is unconverted) | Points | Reason Clause |
|---|---:|---|
| `days_since_click <= 3` | **+30** | `Clicked '<last_clicked_campaign_name>' yesterday` (if `1d`) / `<N>d ago` |
| `days_since_click BETWEEN 4 AND 7` | **+16** | `Clicked '<last_clicked_campaign_name>' <N>d ago` |
| `days_since_click BETWEEN 8 AND 14` | **+6** | *(Supporting signal only; does not override stronger buyer/fit/momentum clauses)* |
| `days_since_click BETWEEN 15 AND 30` | **+2** | *(Background signal only)* |
| No 30d click, `f360.email_opens_7d > 0` | **+8** | `Opened <email_opens_30d> recent email(s)` |
| No 30d click, `f360.email_opens_30d > 0` | **+3** | *(Background signal only)* |
| Converted click or otherwise | **0** | — |

### Component 2: Buyer Value & Commitment Tier (`0–25 pts`)
| Mode / Stage & Condition | Points | Reason Clause |
|---|---:|---|
| `Group` with `group_games_count > 0` | **+25** | `Group buyer (<company>, $<lifetime_net_revenue_usd> spent)` |
| `Group` with `group_games_count = 0` | **+20** | `Corporate group prospect (<company>, no outing booked yet)` |
| `Partial Plan` (missing game `G`) | **+22** | `Partial Plan holder missing <Mon DD> ($<lifetime_net_revenue_usd>)` |
| `Season Ticket Holder` *(STH Add-On Mode)* — `preferred_section IN ('Lower Bowl', 'Upper Bowl')` | **+22** | `Season Ticket Holder (<preferred_section>) — Club upgrade / guest add-on` |
| `Season Ticket Holder` *(STH Add-On Mode)* — `preferred_section = 'Club'` | **+18** | `Season Ticket Holder (Club) — guest seats / suite add-on` |
| `Single Game Buyer` with `games_purchased_count >= 3 OR lifetime_net_revenue_usd >= 1000` | **+20** | If `games >= 2`: `Repeat buyer (<N> games, $<rev>)`; else `High-value buyer ($<rev>)` |
| `Single Game Buyer` with `games_purchased_count = 2 OR lifetime_net_revenue_usd >= 300` | **+15** | If `games >= 2`: `Multi-game buyer (<N> games, $<rev>)`; else `High-value buyer ($<rev>)` |
| `Single Game Buyer` (other) | **+10** | `Single-game buyer ($<rev>)` |
| `Lapsed` with `lifetime_net_revenue_usd >= 500` | **+12** | `Lapsed high-value buyer ($<rev>) — win-back` |
| `Lapsed` (other) | **+8** | `Lapsed buyer — win-back target` |
| `Prospect` | **+7** | `Active CRM prospect` |
| `Lead` | **+5** | `Inbound CRM lead` |

### Component 3: Game Fit — Opponent & Day-Type Affinity (`0–20 pts`)
- **Standard Mode (sum of Opponent + Day Type):**
  - **Opponent Affinity:** `same_opponent = TRUE` → **+12 pts** · Clause: `Bought <opponent> previously`
  - **Day-Type Affinity** (when `f360.weekend_share IS NOT NULL`):
    - Strong match (`g.is_weekend AND weekend_share >= 0.60`, or `NOT g.is_weekend AND weekend_share <= 0.40`) → **+8 pts** · Clause: `Strong weekend game buyer` / `Prefers weeknight games`
    - Moderate match (`g.is_weekend AND weekend_share >= 0.40`, or `NOT g.is_weekend AND weekend_share <= 0.60`) → **+4 pts**
- **STH Add-On Mode (`Season & Premium`):**
  - All STHs hold all 41 games (making opponent/weekend matching non-discriminating). Replace Component 3 with **Account Scale & Upgrade Headroom (`0–20 pts`)**:
    - `lifetime_net_revenue_usd >= 12000` (4+ seats / premium spend) → **+12 pts** · Clause: `Top-tier STH ($<rev> season spend)`
    - `lifetime_net_revenue_usd >= 6000` → **+6 pts**
    - `preferred_section != 'Club'` (upgrade headroom to Club) → **+8 pts**

### Component 4: Purchase Momentum & Refund Recovery (`0–15 pts`)
| Condition | Points | Reason Clause |
|---|---:|---|
| `h.has_refunded OR h.has_exchanged_out` (for target game `G`, with `net_seats = 0`) | **+15** | `Refunded/exchanged <Mon DD> — recovery call` |
| Else `days_since_sale <= 14` | **+12** | `Bought tickets <N>d ago` |
| Else `days_since_sale BETWEEN 15 AND 45` | **+8** | `Recent buyer (<N>d ago)` |
| Else `days_since_sale BETWEEN 46 AND 90` | **+4** | — |
| Otherwise | **0** | — |

### Component 5: Touch Cadence & Cooldown (`-5 to +10 pts`)
| Condition | Points | UI / Reason Behavior |
|---|---:|---|
| `days_since_crm <= 3` | **-5** | Cooldown penalty + visible amber pill `Touched <N>d ago` (does **not** hide hot clickers) |
| `days_since_crm BETWEEN 4 AND 14` | **+3** | — |
| `days_since_crm BETWEEN 15 AND 60` | **+7** | — |
| `days_since_crm > 60` (or `NULL`) | **+10** | Clause (priority weight `6`): `No rep touch in <N>d` |

### Final Score, Tie-Breaking & 1-Line Reason Generation
- **Total Score:** `CLAMP(intent + value + fit + momentum + cadence, 0, 100)`.
- **Deterministic Sort Order:** `total_score DESC, f360.lifetime_net_revenue_usd DESC, f360.last_email_engagement_at DESC NULLS LAST, f.fan_id ASC`.
- **1-Line Reason Generator:** Sort all emitted positive clauses by their point weight descending (with component priority tie-break `Intent > Recovery > Value > Game Fit > Cadence`), select the **top 2**, and join with ` · `.
- **Score Breakdown Payload:** Every returned call-list row includes the structured `score_breakdown: { intent, value, fit, momentum, cadence, total }` so the UI can render an instant hover/expandable 5-bar explanation without any extra API call.

---

## 4. Quick Filter Chips (Zero-Training Call List Filters)

Reps can narrow their ranked call list with single-click filter chips (combinable with search by name/company/email):

| Filter Chip | Predicate | Primary User |
|---|---|---|
| **All Eligible** *(default)* | All hard-eligible fans in scope | Everyone |
| **Hot Email Clickers** | `f360.email_clicks_7d > 0` and click not already followed by a newer purchase | All teams |
| **Partial Plan Gaps** | `f.crm_stage = 'Partial Plan'` | Inside Sales |
| **Group Accounts** | `f.crm_stage = 'Group'` (or `f.company IS NOT NULL`) | Group Sales / Managers |
| **Refund Recovery** | `h.has_refunded OR h.has_exchanged_out` (this game) OR `f360.has_refund_history` | Inside Sales / Managers |
| **Overdue Touch (60d+)** | `days_since_crm > 60` | All teams |

---

## 5. Query Pattern (`mart`-Backed, Sub-20ms)

The call list query joins only `core.dim_fan`, `core.dim_rep`, `mart.fan_360`, `core.dim_game`, `mart.data_freshness`, and a `LEFT JOIN` to `mart.fan_game_holdings` scoped to `game_id = $1`:

```sql
SELECT
  f.fan_id, f.full_name, f.email_norm, f.phone_display, f.phone_e164,
  f.company, f.crm_stage, f.assigned_rep_id, r.name AS rep_name, r.team AS rep_team,
  f.email_unsubscribed, f.email_bounced, f.last_crm_activity_at,
  f360.lifetime_net_revenue_usd, f360.lifetime_paid_seats, f360.games_purchased_count,
  f360.group_games_count, f360.preferred_section, f360.weekend_share,
  f360.opponents_purchased, f360.has_refund_history, f360.last_purchase_at,
  f360.email_opens_7d, f360.email_opens_30d, f360.email_clicks_7d, f360.email_clicks_30d,
  f360.last_email_click_at, f360.last_clicked_campaign_name, f360.last_email_engagement_at,
  COALESCE(h.has_active_seats, FALSE) AS holds_target_game,
  COALESCE(h.has_refunded, FALSE) AS refunded_target_game,
  COALESCE(h.has_exchanged_out, FALSE) AS exchanged_out_target_game,
  g.game_date, g.opponent, g.is_weekend,
  df.as_of_date
FROM core.dim_fan f
JOIN mart.fan_360 f360 ON f360.fan_id = f.fan_id
JOIN core.dim_rep r ON r.rep_id = f.assigned_rep_id
CROSS JOIN core.dim_game g
CROSS JOIN mart.data_freshness df
LEFT JOIN mart.fan_game_holdings h
  ON h.fan_id = f.fan_id AND h.game_id = g.game_id
WHERE g.game_id = $1
  AND f.do_not_call = FALSE
  AND f.phone_e164 IS NOT NULL
  AND ($2::text IS NULL OR f.assigned_rep_id = $2)
  AND ($3::text IS NULL OR r.team = $3)
  AND (
    $4::boolean = TRUE -- STH Add-On Mode enabled for Season & Premium rep
    OR COALESCE(h.has_active_seats, FALSE) = FALSE
  );
```

Because a single rep's book is at most ~430 callable rows (and all assigned callable fans across the org are only `4,496` rows), scoring and generating reasons either in SQL or cleanly in a shared TypeScript scoring module (`lib/scoring.ts`) executes in **< 15 ms** and keeps the scoring logic unit-testable with zero SQL/TS duplication!

---

## 6. User Workflows

### 6.1 Core Release (`first-useful`): Sales Rep Call List
Designed for **zero training**—a rep opens Playmaker at 8:30 AM and starts dialing within 10 seconds:
1. **Top Header:** Playmaker branding, compact **Data Freshness Badge** (`Data through Jan 11, 2027 · Updated ...`), Rep Selector (persisted in URL + `localStorage`, defaulting to first rep or `?rep=R11` plus `"All Reps (Manager View)"`), and primary nav.
2. **Game Selector Bar:** Chronological strip/dropdown of the **21 upcoming home games**, each showing date, day-of-week, opponent, revenue gap (`-$261k`), attainment badge (`58.6%`), and a `"Rescheduled"` tag on `G15` (Feb 18 vs. Lakeshore Lynx). Defaults to the next upcoming game (`G22` Jan 17) or the highest-urgency upcoming game.
3. **Mode Banner (when applicable):** If the selected rep is on `Season & Premium`, display an unmistakable info strip: *"Season & Premium Add-On Mode: Your Season Ticket Holders already hold seats for this game — ranked by guest seat & Club upgrade potential."*
4. **Filter Bar:** Quick filter chips (`All Eligible`, `Hot Email Clickers`, `Partial Plan Gaps`, `Group Accounts`, `Refund Recovery`, `Overdue Touch 60d+`) + instant search (name / company / email) + result count.
5. **Ranked Call Sheet Table:**
   - Columns: **Score** (color-coded `0–100` pill with hover/click 5-component breakdown popover), **Fan** (name, company if Group, stage pill, optional `"Touched Xd ago"` or `"Email unsub"` subtle badge), **Phone** (click-to-call `tel:` link + 1-click copy), **Why Call Now** (bold 1-line generated reason), **Lifetime Spend & Games** (`$2,171 · 12 games`), **Last Activity**.
   - Paginated / virtualized (50 rows per page).
6. **Fan Detail Slide-Over Drawer (on row click):**
   - Full **Score Breakdown** bars for the selected game.
   - **Contact & CRM Snapshot:** phone, email, stage, assigned rep, company, `last_crm_activity_at`, source system badges (`CRM`, `Ticketing`, `Email`), DNC/email opt-out status.
   - **Ticketing History:** lifetime paid/comp seats, net spend, preferred section, recent orders & upcoming games already held (`core.fact_order_line` / `mart.fan_game_holdings`).
   - **Email Engagement Timeline:** recent opens & clicks by campaign (`core.fact_email_event` joined to `core.dim_campaign`).

### 6.2 Post-`first-useful` Expansion Workflows

#### A. Manager Game Pacing Dashboard (`/pacing`)
- **21-Game Pacing Table & Chart:** All 21 scheduled games sorted by date (or sortable by revenue gap / attainment / days out), showing Paid Seats vs. Plan, Comp Seats Issued, Net Revenue vs. Plan, Revenue Gap (`$`), Attainment `%`, 7-Day Sales Velocity (seats & `$`), and a clear `"Rescheduled from Dec 3"` callout on `G15`.
- **Section-Level Inventory Breakdown:** Expand any game to inspect `Club`, `Lower Bowl`, and `Upper Bowl` paid seats, comp seats, revenue, and average paid ticket price (`mart.game_section_pacing`).
- **1-Click Action:** `"Open Call List →"` link on every game row jumps straight to that game's ranked call list.

#### B. Sales Director Monday-Morning Insights (`/insights`)
High-leverage executive summary built directly on `core` + `mart` without schema changes:
1. **Season Pacing KPI Strip:** Total remaining revenue gap across all 21 games, games under 55% attainment, last 7-day sales velocity, and top 3 urgent games within 21 days.
2. **CRM Coverage Gap & Whitespace Opportunity Cards (Leadership-Only):**
   - **Unassigned CRM Pool:** `3,528` contacts (`2,836` callable, `752` with ≥`$500` spend, `105` clicked emails in last 7 days) + preview table of top 15 unassigned high-intent fans (e.g., *Deborah Watson*, *Michael Hernandez*) ready for manager assignment in CRM.
   - **Whitespace Ticket Buyers (Not in CRM):** `5,267` buyers representing `$3,386,709.22` in net revenue (`2,876` repeat buyers, `2,475` with ≥`$500` spend) — exportable CSV or top-buyer table for CRM import & enrichment.
3. **Team & Rep Book Coverage:** Per-team and per-rep breakdown of callable book size, overdue touches (>60d), and active hot email clickers waiting in each rep's book.
4. **Hot Inbound Signals & Recovery Queues:** Campaign click leaderboard (e.g., *CMP-2611 Second-Half Push* and *CMP-2610 Weekend Family Pack*) + refunded/exchanged-out and lapsed high-value buyer counts.

#### C. Rep Call Logging (`app.call_outcomes`)
- Lightweight inline disposition controls (`Called — Interested`, `Left Voicemail`, `Not Interested`, `Snooze 7d`) + short note stored in `app.call_outcomes(fan_id, game_id, rep_id, status, notes, snooze_until, updated_at)`.
- Persists cleanly across nightly ETL reloads thanks to deterministic UUIDv5 `fan_id` and isolated `app` schema.
