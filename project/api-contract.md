# Playmaker — HTTP API & Shared TypeScript Contract

**Status:** Approved  
**Authoritative Type File:** `web/src/types/api.ts` (must match this specification verbatim so Backend and Frontend agents develop concurrently without drift).  
**Base Path:** `/api` (Next.js App Router Route Handlers)

---

## 1. Conventions & Error Handling

- **JSON Naming:** `camelCase` in JSON payloads (mapped cleanly from `snake_case` PostgreSQL columns inside `web/src/lib/queries.ts`).
- **Timestamps:** ISO-8601 UTC strings (`TIMESTAMPTZ`), dates as `YYYY-MM-DD`, currency amounts as numbers in USD (rounded to 2 decimals).
- **Caching:** All API routes return `Cache-Control: no-store` (or `private, max-age=30`) so freshness badges and post-ETL reloads reflect immediately.
- **Standard Error Envelope:**
  ```json
  {
    "error": {
      "code": "INVALID_PARAMETER",
      "message": "gameId is required and must match a valid game."
    }
  }
  ```
  Status codes: `400` (validation error), `404` (unknown `gameId` or `fanId`), `500` (unexpected server error), `503` (DB unreachable or stale health check).

---

## 2. Shared TypeScript Types (`web/src/types/api.ts`)

```ts
export type RepTeam = "Season & Premium" | "Group Sales" | "Inside Sales";

export type CrmStage =
  | "Season Ticket Holder"
  | "Partial Plan"
  | "Single Game Buyer"
  | "Group"
  | "Lapsed"
  | "Prospect"
  | "Lead";

export type CallListMode = "standard" | "sth_addon";

export type FilterChip =
  | "all"
  | "hot_clickers"
  | "partial_gaps"
  | "group_accounts"
  | "refund_recovery"
  | "overdue_touch";

export interface ApiErrorResponse {
  error: {
    code: string;
    message: string;
  };
}

export interface DataFreshness {
  lastSuccessAt: string; // ISO-8601 UTC
  dataThroughDate: string; // YYYY-MM-DD
  asOfDate: string; // YYYY-MM-DD
  correctionsApplied: number;
  correctionsSummary: string | null;
  isStale: boolean;
  freshnessSlaHours: number;
}

export interface HealthResponse {
  status: "ok" | "stale" | "unhealthy";
  db: "ok" | "error";
  lastSuccessAt: string | null;
  dataThroughDate: string | null;
  asOfDate: string | null;
  correctionsApplied: number;
  correctionsSummary: string | null;
  freshnessSlaHours: number;
}

export interface GameSummary {
  gameId: string;
  gameDate: string; // YYYY-MM-DD
  puckDropLocal: string; // HH:MM
  dayName: string; // Mon..Sun
  isWeekend: boolean;
  opponent: string;
  status: "final" | "scheduled";
  capacity: number;
  wasRescheduled: boolean;
  originalGameDate: string | null;
  daysUntilGame: number;
  paidSeatsSold: number;
  compSeatsIssued: number;
  totalNetSeats: number;
  ticketsPlan: number;
  ticketsGap: number;
  ticketsAttainmentPct: number;
  netRevenueUsd: number;
  revenuePlanUsd: number;
  revenueGapUsd: number;
  revenueAttainmentPct: number;
  capacityUtilizationPct: number;
  recent7dPaidSeats: number;
  recent7dRevenueUsd: number;
}

export interface GamesResponse {
  freshness: DataFreshness;
  upcomingGames: GameSummary[];
  finalGames: GameSummary[];
}

export interface RepSummary {
  repId: string;
  name: string;
  team: RepTeam;
  totalAssignedFans: number;
  callableFans: number;
}

export interface RepsResponse {
  reps: RepSummary[];
}

export interface ScoreBreakdown {
  intent: number; // 0..30
  value: number; // 0..25
  fit: number; // 0..20
  momentum: number; // 0..15
  cadence: number; // -5..10
  total: number; // 0..100
}

export interface CallListItem {
  fanId: string;
  fullName: string | null;
  email: string;
  phoneDisplay: string | null;
  phoneE164: string | null;
  company: string | null;
  crmStage: CrmStage | null;
  assignedRepId: string | null;
  assignedRepName: string | null;
  assignedRepTeam: RepTeam | null;
  score: number;
  scoreBreakdown: ScoreBreakdown;
  reason: string; // Top 2 clauses joined by " · "
  mode: CallListMode;
  holdsTargetGame: boolean;
  recentlyTouchedDays: number | null; // non-null when <= 3d cooldown applies
  daysSinceLastCrmActivity: number | null;
  emailUnsubscribed: boolean;
  emailBounced: boolean;
  lifetimeNetRevenueUsd: number;
  lifetimePaidSeats: number;
  gamesPurchasedCount: number;
  preferredSection: string | null;
  lastPurchaseAt: string | null;
  lastEmailClickAt: string | null;
  lastClickedCampaignName: string | null;
  emailClicks30d: number;
}

export interface CallListChipCounts {
  all: number;
  hot_clickers: number;
  partial_gaps: number;
  group_accounts: number;
  refund_recovery: number;
  overdue_touch: number;
}

export interface CallListResponse {
  freshness: DataFreshness;
  game: GameSummary;
  rep: RepSummary | null; // null when repId=ALL
  mode: CallListMode;
  activeChip: FilterChip;
  chipCounts: CallListChipCounts;
  total: number;
  limit: number;
  offset: number;
  items: CallListItem[];
}

export interface FanHoldingRow {
  gameId: string;
  gameDate: string;
  dayName: string;
  opponent: string;
  status: "final" | "scheduled";
  netSeats: number;
  paidSeats: number;
  compSeats: number;
  netRevenueUsd: number;
  primaryPlanType: string | null;
  primarySection: string | null;
  hasRefunded: boolean;
  hasExchangedOut: boolean;
  lastOrderAt: string;
}

export interface FanEmailEventRow {
  eventId: string;
  campaignId: string;
  campaignName: string;
  eventType: "sent" | "open" | "click" | "bounce" | "unsubscribe";
  eventAt: string; // ISO-8601 UTC
}

export interface FanDetailResponse {
  fan: {
    fanId: string;
    fullName: string | null;
    email: string;
    phoneDisplay: string | null;
    phoneE164: string | null;
    company: string | null;
    crmStage: CrmStage | null;
    assignedRepId: string | null;
    assignedRepName: string | null;
    assignedRepTeam: RepTeam | null;
    doNotCall: boolean;
    emailUnsubscribed: boolean;
    emailBounced: boolean;
    inCrm: boolean;
    inTicketing: boolean;
    inEmail: boolean;
    lastCrmActivityAt: string | null;
    lifetimeNetRevenueUsd: number;
    lifetimePaidSeats: number;
    lifetimeCompSeats: number;
    gamesPurchasedCount: number;
    pastGamesHeldCount: number;
    upcomingGamesHeldCount: number;
    preferredSection: string | null;
    preferredPlanType: string | null;
    weekendShare: number | null;
    emailOpens30d: number;
    emailClicks30d: number;
    lastPurchaseAt: string | null;
  };
  targetGameContext: {
    gameId: string;
    opponent: string;
    gameDate: string;
    mode: CallListMode;
    score: number;
    scoreBreakdown: ScoreBreakdown;
    reason: string;
    holdsTargetGame: boolean;
  } | null;
  holdings: FanHoldingRow[]; // ordered by gameDate DESC
  recentEmailEvents: FanEmailEventRow[]; // latest 25 events ordered by eventAt DESC
}

// --- Milestone 2 (Expansion) ---

export interface GameSectionPacingRow {
  section: "Club" | "Lower Bowl" | "Upper Bowl";
  paidSeatsSold: number;
  compSeatsIssued: number;
  totalNetSeats: number;
  netRevenueUsd: number;
  avgPaidPriceUsd: number | null;
}

export interface PacingGameRow extends GameSummary {
  sections: GameSectionPacingRow[];
}

export interface PacingResponse {
  freshness: DataFreshness;
  summary: {
    remainingGamesCount: number;
    totalPaidSeatsSold: number;
    totalCompSeatsIssued: number;
    totalTicketsPlan: number;
    totalTicketsGap: number;
    totalNetRevenueUsd: number;
    totalRevenuePlanUsd: number;
    totalRevenueGapUsd: number;
    overallRevenueAttainmentPct: number;
    gamesUnder55PctCount: number;
    recent7dRevenueUsd: number;
  };
  games: PacingGameRow[];
}

export interface TeamCoverageRow {
  team: RepTeam;
  repCount: number;
  totalAssignedFans: number;
  callableFans: number;
  overdueTouch60dCount: number;
  hotClickers30dCount: number;
}

export interface RepWorkloadRow {
  repId: string;
  name: string;
  team: RepTeam;
  callableFans: number;
  overdueTouch60dCount: number;
  hotClickers30dCount: number;
  hotClickers7dCount: number;
}

export interface LeadershipFanPreview {
  fanId: string;
  fullName: string | null;
  email: string;
  phoneDisplay: string | null;
  crmStage: CrmStage | null;
  lifetimeNetRevenueUsd: number;
  gamesPurchasedCount: number;
  emailClicks7d: number;
  emailClicks30d: number;
  lastClickedCampaignName: string | null;
  lastPurchaseAt: string | null;
}

export interface FanBaseSummary {
  totalCanonicalFans: number;
  inCrmCount: number;
  assignedCallableCount: number;
  unassignedCallableCount: number;
  crmMissingPhoneCount: number;
  doNotCallCount: number;
  whitespaceBuyersCount: number;
  emailOnlyLeadsCount: number;
  emailUnsubscribedCount: number;
  emailBouncedCount: number;
}

export interface InsightsResponse {
  freshness: DataFreshness;
  fanBaseSummary: FanBaseSummary;
  urgentGames: GameSummary[]; // top 5 upcoming games within 30 days ordered by revenueGapUsd DESC
  teamCoverage: TeamCoverageRow[];
  repWorkloads: RepWorkloadRow[];
  unassignedPool: {
    totalContacts: number;
    callableCount: number;
    highSpend500Count: number;
    hotClickers7dCount: number;
    hotClickers30dCount: number;
    totalNetRevenueUsd: number;
    topUnassignedFans: LeadershipFanPreview[]; // top 15 by recent click + spend
  };
  whitespaceBuyers: {
    totalBuyers: number;
    totalNetRevenueUsd: number;
    repeatBuyersCount: number;
    highSpend500Count: number;
    topWhitespaceBuyers: LeadershipFanPreview[]; // top 15 by spend DESC
  };
  recoverySignals: {
    lapsedCallableCount: number;
    lapsedHighSpend500Count: number;
    refundedUpcomingFansCount: number;
    recentCampaignClicks: Array<{
      campaignId: string;
      campaignName: string;
      clicks: number;
      opens: number;
    }>;
  };
}
```

---

## 3. Endpoint Specifications

### Milestone 1 (`first-useful`)

#### `GET /api/health`
- **Purpose:** Uptime / Cloud Monitoring health check & freshness verification.
- **Response:** `HealthResponse`
  - `200 OK` when DB is reachable, `mart.data_freshness` exists, and (`FRESHNESS_SLA_HOURS === 0` or age ≤ SLA).
  - `503 Service Unavailable` when DB is unreachable (`status: "unhealthy"`), no ETL run exists (`status: "unhealthy"`), or age > SLA (`status: "stale"`).

#### `GET /api/games`
- **Purpose:** Populates the Game Selector strip with all 21 upcoming scheduled games (ordered by `game_date ASC`) and 20 final games (ordered by `game_date DESC`), plus `freshness`.
- **Response:** `200 OK` → `GamesResponse`.

#### `GET /api/reps`
- **Purpose:** Populates the Rep Selector grouped by `team`, with callable book size per rep.
- **Response:** `200 OK` → `RepsResponse` (20 reps ordered by `team`, `name`).

#### `GET /api/call-list`
- **Purpose:** Returns the ranked, explainable call sheet for a given game and rep (or manager All-Reps scope).
- **Query Parameters:**
  - `gameId` *(required)*: Active game ID (e.g., `G24`). Returns `400` if missing, `404` if unknown.
  - `repId` *(optional, default `"ALL"`)*: Specific `rep_id` (e.g., `R11`, `R07`, `R01`) or `"ALL"` (manager view across all assigned reps). Returns `404` if unknown rep ID.
  - `team` *(optional, valid only when `repId=ALL`)*: Filter manager view to `Season & Premium`, `Group Sales`, or `Inside Sales`.
  - `chip` *(optional, default `"all"`)*: One of `FilterChip`.
  - `search` *(optional)*: Case-insensitive substring match against `full_name`, `company`, or `email_norm`.
  - `limit` *(optional, default `50`, max `200`)* and `offset` *(optional, default `0`)*.
- **Behavior:**
  - Automatically sets `mode = "sth_addon"` when `repId` belongs to `Season & Premium`; otherwise `mode = "standard"`.
  - Enforces hard compliance (`do_not_call = FALSE`, `phone_e164 IS NOT NULL`) and territory isolation (`assigned_rep_id IS NOT NULL`).
  - Computes `chipCounts` across the full eligible scope for `(gameId, repId, team)` before applying `chip`/`search`/`limit` so chip badges always show accurate counts.
- **Response:** `200 OK` → `CallListResponse`.

#### `GET /api/fans/[fanId]`
- **Purpose:** Hydrates the Fan Detail slide-over drawer when a rep clicks any row.
- **Path Parameter:** `fanId` (UUID). Returns `400` if malformed UUID, `404` if not found.
- **Query Parameter:** `gameId` *(optional)* — when provided, computes `targetGameContext` with score breakdown and 1-line reason for that game.
- **Response:** `200 OK` → `FanDetailResponse`.

---

### Milestone 2 (Expansion)

#### `GET /api/pacing`
- **Purpose:** Powers the Manager Game Pacing Dashboard (`/pacing`).
- **Query Parameters:** `sort` *(optional: `date` | `gap` | `attainment`, default `date`)*, `includeFinal` *(optional boolean, default `false`)*.
- **Response:** `200 OK` → `PacingResponse` (21 scheduled games joined with `mart.game_section_pacing` and aggregate season summary).

#### `GET /api/insights`
- **Purpose:** Powers the Sales Director Monday-Morning View (`/insights`).
- **Response:** `200 OK` → `InsightsResponse` (urgent games, team/rep book health, Unassigned CRM Pool stats + top 15 preview, Whitespace Buyers stats + top 15 preview, and recovery/campaign signals).

#### `GET /api/call-outcomes` & `POST /api/call-outcomes`
- **Purpose:** Persists and retrieves rep outreach dispositions (`app.call_outcomes`, isolated from nightly ETL reloads via deterministic `fan_id`).
- **`GET /api/call-outcomes?fanId=...&gameId=...`:** Returns `{ outcomes: CallOutcomeRecord[] }` ordered by `created_at DESC` (at least one of `fanId` or `gameId` required).
- **`POST /api/call-outcomes`:** Body `CreateCallOutcomeRequest` (`fanId`, `gameId`, optional `repId`, `status` in `called | voicemail | interested | booked | not_interested | snooze`, optional `notes`, optional `snoozeUntil`). Returns `201 Created` → `{ outcome: CallOutcomeRecord }`.
