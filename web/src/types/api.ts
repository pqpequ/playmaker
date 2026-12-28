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

export type CallOutcomeStatus =
  | "called"
  | "voicemail"
  | "interested"
  | "booked"
  | "not_interested"
  | "snooze";

export interface CallOutcomeRecord {
  outcomeId: string;
  fanId: string;
  gameId: string;
  repId: string | null;
  repName: string | null;
  status: CallOutcomeStatus;
  notes: string | null;
  snoozeUntil: string | null; // YYYY-MM-DD
  createdAt: string; // ISO-8601 UTC
  updatedAt: string; // ISO-8601 UTC
}

export interface CallOutcomesResponse {
  outcomes: CallOutcomeRecord[];
}

export interface CreateCallOutcomeRequest {
  fanId: string;
  gameId: string;
  repId?: string | null;
  status: CallOutcomeStatus;
  notes?: string | null;
  snoozeUntil?: string | null; // YYYY-MM-DD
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
  latestOutcome?: CallOutcomeRecord | null;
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
  callOutcomes?: CallOutcomeRecord[]; // ordered by createdAt DESC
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
  urgentGames: GameSummary[];
  teamCoverage: TeamCoverageRow[];
  repWorkloads: RepWorkloadRow[];
  unassignedPool: {
    totalContacts: number;
    callableCount: number;
    highSpend500Count: number;
    hotClickers7dCount: number;
    hotClickers30dCount: number;
    totalNetRevenueUsd: number;
    topUnassignedFans: LeadershipFanPreview[];
  };
  whitespaceBuyers: {
    totalBuyers: number;
    totalNetRevenueUsd: number;
    repeatBuyersCount: number;
    highSpend500Count: number;
    topWhitespaceBuyers: LeadershipFanPreview[];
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
