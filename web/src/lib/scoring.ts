import type {
  CallListChipCounts,
  CallListItem,
  CallListMode,
  CrmStage,
  FilterChip,
  RepTeam,
  ScoreBreakdown,
} from "@/types/api";

export interface ScoringGameInput {
  gameId: string;
  gameDate: string; // YYYY-MM-DD
  opponent: string;
  isWeekend: boolean;
}

export interface ScoringFanInput {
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
  lastCrmActivityAt: string | null;
  lifetimeNetRevenueUsd: number;
  lifetimePaidSeats: number;
  gamesPurchasedCount: number;
  groupGamesCount: number;
  preferredSection: string | null;
  weekendShare: number | null;
  opponentsPurchased: readonly string[];
  hasRefundHistory: boolean;
  lastPurchaseAt: string | null;
  emailOpens7d: number;
  emailOpens30d: number;
  emailClicks7d: number;
  emailClicks30d: number;
  lastEmailClickAt: string | null;
  lastClickedCampaignName: string | null;
  lastEmailEngagementAt: string | null;
  holdsTargetGame: boolean;
  refundedTargetGame: boolean;
  exchangedOutTargetGame: boolean;
}

export interface ScoreOptions {
  asOfDate: string; // YYYY-MM-DD
  mode: CallListMode;
}

export interface ScoreResult {
  score: number;
  scoreBreakdown: ScoreBreakdown;
  reason: string;
  mode: CallListMode;
  recentlyTouchedDays: number | null;
  daysSinceLastCrmActivity: number | null;
}

export interface ScoredFanEntry {
  fan: ScoringFanInput;
  result: ScoreResult;
}

type ClauseComponent = "intent" | "recovery" | "value" | "fit" | "momentum" | "cadence";

interface ReasonClause {
  text: string;
  weight: number;
  component: ClauseComponent;
}

const CLAUSE_PRIORITY: Record<ClauseComponent, number> = {
  intent: 5,
  recovery: 4,
  value: 3,
  fit: 2,
  momentum: 1,
  cadence: 0,
};

const MONTH_ABBR = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const ET_DATE_FORMATTER = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const MS_PER_DAY = 86_400_000;

function parseYmdToUtcMs(ymd: string): number {
  const parts = ymd.split("-");
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  return Date.UTC(year, month - 1, day);
}

/**
 * Converts an ISO-8601 UTC timestamp to its calendar date ("YYYY-MM-DD") in America/New_York.
 */
export function toEasternDateString(isoTimestamp: string): string {
  const date = new Date(isoTimestamp);
  const parts = ET_DATE_FORMATTER.formatToParts(date);
  let year = "";
  let month = "";
  let day = "";
  for (const part of parts) {
    if (part.type === "year") year = part.value;
    else if (part.type === "month") month = part.value;
    else if (part.type === "day") day = part.value;
  }
  return `${year}-${month}-${day}`;
}

/**
 * Computes (asOfDate - (timestamp AT TIME ZONE 'America/New_York')::date) in whole days.
 */
export function daysBetweenEasternDateAndAsOf(
  isoTimestamp: string | null,
  asOfDate: string,
): number | null {
  if (!isoTimestamp) return null;
  const eventEtYmd = toEasternDateString(isoTimestamp);
  const diffMs = parseYmdToUtcMs(asOfDate) - parseYmdToUtcMs(eventEtYmd);
  return Math.round(diffMs / MS_PER_DAY);
}

export function formatShortGameDate(ymd: string): string {
  const parts = ymd.split("-");
  const monthIdx = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  const monthLabel = MONTH_ABBR[monthIdx] ?? "TBD";
  return `${monthLabel} ${day}`;
}

function formatUsd(amount: number): string {
  return `$${Math.round(amount).toLocaleString("en-US")}`;
}

function formatRelativeDay(days: number): string {
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  return `${days}d ago`;
}

export function isClickAlreadyConverted(fan: ScoringFanInput): boolean {
  if (!fan.lastEmailClickAt || !fan.lastPurchaseAt) return false;
  return Date.parse(fan.lastPurchaseAt) > Date.parse(fan.lastEmailClickAt);
}

export function isHardEligible(fan: ScoringFanInput, mode: CallListMode): boolean {
  if (fan.doNotCall) return false;
  if (!fan.phoneE164 || fan.phoneE164.trim().length === 0) return false;
  if (!fan.assignedRepId || fan.assignedRepId.trim().length === 0) return false;
  if (mode === "standard" && fan.holdsTargetGame) return false;
  return true;
}

export function scoreFanForGame(
  fan: ScoringFanInput,
  game: ScoringGameInput,
  options: ScoreOptions,
): ScoreResult {
  const { asOfDate, mode } = options;
  const shortDate = formatShortGameDate(game.gameDate);
  const clauses: ReasonClause[] = [];

  const daysSinceClick = daysBetweenEasternDateAndAsOf(fan.lastEmailClickAt, asOfDate);
  const daysSinceSale = daysBetweenEasternDateAndAsOf(fan.lastPurchaseAt, asOfDate);
  const daysSinceCrm = daysBetweenEasternDateAndAsOf(fan.lastCrmActivityAt, asOfDate);

  // 1. Recent Email Intent (0..30 pts)
  // Steep marketing decay: clicks lose urgency quickly, and clicks already
  // followed by a purchase (lastPurchaseAt > lastEmailClickAt) are treated as converted.
  let intent = 0;
  let fallbackIntentClause: ReasonClause | null = null;
  const campaignName = fan.lastClickedCampaignName?.trim() || null;
  const clickConverted = isClickAlreadyConverted(fan);
  const unconvertedClickDays = !clickConverted ? daysSinceClick : null;

  if (unconvertedClickDays !== null && unconvertedClickDays <= 3) {
    intent = 30;
    const when = formatRelativeDay(unconvertedClickDays);
    clauses.push({
      text: campaignName
        ? `Clicked '${campaignName}' ${when}`
        : `Clicked recent email ${when}`,
      weight: 30,
      component: "intent",
    });
  } else if (
    unconvertedClickDays !== null &&
    unconvertedClickDays >= 4 &&
    unconvertedClickDays <= 7
  ) {
    intent = 16;
    clauses.push({
      text: campaignName
        ? `Clicked '${campaignName}' ${unconvertedClickDays}d ago`
        : `Clicked recent email ${unconvertedClickDays}d ago`,
      weight: 16,
      component: "intent",
    });
  } else if (
    unconvertedClickDays !== null &&
    unconvertedClickDays >= 8 &&
    unconvertedClickDays <= 14
  ) {
    intent = 6;
    fallbackIntentClause = {
      text: campaignName
        ? `Clicked '${campaignName}' ${unconvertedClickDays}d ago`
        : `Clicked email ${unconvertedClickDays}d ago`,
      weight: 6,
      component: "intent",
    };
  } else if (
    unconvertedClickDays !== null &&
    unconvertedClickDays >= 15 &&
    unconvertedClickDays <= 30
  ) {
    intent = 2;
    fallbackIntentClause = {
      text: campaignName
        ? `Clicked '${campaignName}' ${unconvertedClickDays}d ago`
        : `Clicked email ${unconvertedClickDays}d ago`,
      weight: 2,
      component: "intent",
    };
  } else if (!clickConverted && fan.emailOpens7d > 0) {
    intent = 8;
    const opens = Math.max(fan.emailOpens30d, fan.emailOpens7d);
    clauses.push({
      text: `Opened ${opens} recent ${opens === 1 ? "email" : "emails"}`,
      weight: 8,
      component: "intent",
    });
  } else if (!clickConverted && fan.emailOpens30d > 0) {
    intent = 3;
    fallbackIntentClause = {
      text: `Opened ${fan.emailOpens30d} recent ${fan.emailOpens30d === 1 ? "email" : "emails"}`,
      weight: 3,
      component: "intent",
    };
  }

  // 2. Buyer Value & Commitment Tier (0..25 pts)
  let value = 0;
  const revLabel = formatUsd(fan.lifetimeNetRevenueUsd);
  const companyLabel = fan.company?.trim() || null;

  switch (fan.crmStage) {
    case "Group": {
      if (fan.groupGamesCount > 0) {
        value = 25;
        clauses.push({
          text: companyLabel
            ? `Group buyer (${companyLabel}, ${revLabel} spent)`
            : `Group buyer (${revLabel} spent)`,
          weight: 25,
          component: "value",
        });
      } else {
        value = 20;
        clauses.push({
          text: companyLabel
            ? `Corporate group prospect (${companyLabel}, no outing booked yet)`
            : "Corporate group prospect (no outing booked yet)",
          weight: 20,
          component: "value",
        });
      }
      break;
    }
    case "Partial Plan": {
      value = 22;
      clauses.push({
        text: fan.holdsTargetGame
          ? `Partial Plan holder (${revLabel})`
          : `Partial Plan holder missing ${shortDate} (${revLabel})`,
        weight: 22,
        component: "value",
      });
      break;
    }
    case "Season Ticket Holder": {
      if (fan.preferredSection === "Club") {
        value = 18;
        clauses.push({
          text: "Season Ticket Holder (Club) — guest seats / suite add-on",
          weight: 18,
          component: "value",
        });
      } else {
        value = 22;
        const section = fan.preferredSection ?? "Bowl";
        clauses.push({
          text: `Season Ticket Holder (${section}) — Club upgrade / guest add-on`,
          weight: 22,
          component: "value",
        });
      }
      break;
    }
    case "Single Game Buyer": {
      if (fan.gamesPurchasedCount >= 3 || fan.lifetimeNetRevenueUsd >= 1000) {
        value = 20;
        clauses.push({
          text:
            fan.gamesPurchasedCount >= 2
              ? `Repeat buyer (${fan.gamesPurchasedCount} games, ${revLabel})`
              : `High-value buyer (${revLabel})`,
          weight: 20,
          component: "value",
        });
      } else if (fan.gamesPurchasedCount === 2 || fan.lifetimeNetRevenueUsd >= 300) {
        value = 15;
        clauses.push({
          text:
            fan.gamesPurchasedCount >= 2
              ? `Multi-game buyer (${fan.gamesPurchasedCount} games, ${revLabel})`
              : `High-value buyer (${revLabel})`,
          weight: 15,
          component: "value",
        });
      } else {
        value = 10;
        clauses.push({
          text: `Single-game buyer (${revLabel})`,
          weight: 10,
          component: "value",
        });
      }
      break;
    }
    case "Lapsed": {
      if (fan.lifetimeNetRevenueUsd >= 500) {
        value = 12;
        clauses.push({
          text: `Lapsed high-value buyer (${revLabel}) — win-back`,
          weight: 12,
          component: "value",
        });
      } else {
        value = 8;
        clauses.push({
          text: "Lapsed buyer — win-back target",
          weight: 8,
          component: "value",
        });
      }
      break;
    }
    case "Prospect": {
      value = 7;
      clauses.push({
        text: "Active CRM prospect",
        weight: 7,
        component: "value",
      });
      break;
    }
    case "Lead": {
      value = 5;
      clauses.push({
        text: "Inbound CRM lead",
        weight: 5,
        component: "value",
      });
      break;
    }
    case null: {
      if (fan.gamesPurchasedCount >= 3 || fan.lifetimeNetRevenueUsd >= 1000) {
        value = 20;
        clauses.push({
          text:
            fan.gamesPurchasedCount >= 2
              ? `Repeat buyer (${fan.gamesPurchasedCount} games, ${revLabel})`
              : `High-value buyer (${revLabel})`,
          weight: 20,
          component: "value",
        });
      } else if (fan.gamesPurchasedCount === 2 || fan.lifetimeNetRevenueUsd >= 300) {
        value = 15;
        clauses.push({
          text:
            fan.gamesPurchasedCount >= 2
              ? `Multi-game buyer (${fan.gamesPurchasedCount} games, ${revLabel})`
              : `High-value buyer (${revLabel})`,
          weight: 15,
          component: "value",
        });
      } else if (fan.gamesPurchasedCount >= 1) {
        value = 10;
        clauses.push({
          text: `Single-game buyer (${revLabel})`,
          weight: 10,
          component: "value",
        });
      }
      break;
    }
  }

  // 3. Game Fit / STH Account Scale & Upgrade Headroom (0..20 pts)
  let fit = 0;
  if (mode === "sth_addon") {
    if (fan.lifetimeNetRevenueUsd >= 12000) {
      fit += 12;
      clauses.push({
        text: `Top-tier STH (${revLabel} season spend)`,
        weight: 12,
        component: "fit",
      });
    } else if (fan.lifetimeNetRevenueUsd >= 6000) {
      fit += 6;
    }

    if (fan.preferredSection !== "Club") {
      fit += 8;
    }
  } else {
    const sameOpponent = fan.opponentsPurchased.includes(game.opponent);
    if (sameOpponent) {
      fit += 12;
      clauses.push({
        text: `Bought ${game.opponent} previously`,
        weight: 12,
        component: "fit",
      });
    }

    if (fan.weekendShare !== null) {
      const strongMatch =
        (game.isWeekend && fan.weekendShare >= 0.6) ||
        (!game.isWeekend && fan.weekendShare <= 0.4);
      const moderateMatch =
        (game.isWeekend && fan.weekendShare >= 0.4) ||
        (!game.isWeekend && fan.weekendShare <= 0.6);

      if (strongMatch) {
        fit += 8;
        clauses.push({
          text: game.isWeekend ? "Strong weekend game buyer" : "Prefers weeknight games",
          weight: 8,
          component: "fit",
        });
      } else if (moderateMatch) {
        fit += 4;
      }
    }
  }

  // 4. Purchase Momentum & Refund Recovery (0..15 pts)
  let momentum = 0;
  if ((fan.refundedTargetGame || fan.exchangedOutTargetGame) && !fan.holdsTargetGame) {
    momentum = 15;
    clauses.push({
      text: `Refunded/exchanged ${shortDate} — recovery call`,
      weight: 15,
      component: "recovery",
    });
  } else if (daysSinceSale !== null && daysSinceSale <= 14) {
    momentum = 12;
    clauses.push({
      text: `Bought tickets ${formatRelativeDay(daysSinceSale)}`,
      weight: 12,
      component: "momentum",
    });
  } else if (daysSinceSale !== null && daysSinceSale >= 15 && daysSinceSale <= 45) {
    momentum = 8;
    clauses.push({
      text: `Recent buyer (${daysSinceSale}d ago)`,
      weight: 8,
      component: "momentum",
    });
  } else if (daysSinceSale !== null && daysSinceSale >= 46 && daysSinceSale <= 90) {
    momentum = 4;
  }

  // 5. Touch Cadence & Cooldown (-5..10 pts)
  let cadence = 0;
  let recentlyTouchedDays: number | null = null;
  if (daysSinceCrm !== null && daysSinceCrm <= 3) {
    cadence = -5;
    recentlyTouchedDays = Math.max(0, daysSinceCrm);
  } else if (daysSinceCrm !== null && daysSinceCrm >= 4 && daysSinceCrm <= 14) {
    cadence = 3;
  } else if (daysSinceCrm !== null && daysSinceCrm >= 15 && daysSinceCrm <= 60) {
    cadence = 7;
  } else {
    cadence = 10;
    clauses.push({
      text:
        daysSinceCrm !== null
          ? `No rep touch in ${daysSinceCrm}d`
          : "No rep touch on record",
      weight: 6,
      component: "cadence",
    });
  }

  const total = Math.max(0, Math.min(100, intent + value + fit + momentum + cadence));

  // Build 1-line reason from top 2 positive clauses
  if (clauses.length === 0 && fallbackIntentClause) {
    clauses.push(fallbackIntentClause);
  }

  clauses.sort((a, b) => {
    if (b.weight !== a.weight) return b.weight - a.weight;
    return CLAUSE_PRIORITY[b.component] - CLAUSE_PRIORITY[a.component];
  });

  const topClauses = clauses.slice(0, 2).map((c) => c.text);
  const reason = topClauses.length > 0 ? topClauses.join(" · ") : "Eligible fan in assigned book";

  return {
    score: total,
    scoreBreakdown: {
      intent,
      value,
      fit,
      momentum,
      cadence,
      total,
    },
    reason,
    mode,
    recentlyTouchedDays,
    daysSinceLastCrmActivity: daysSinceCrm,
  };
}

export function matchesFilterChip(
  fan: ScoringFanInput,
  chip: FilterChip,
  daysSinceLastCrmActivity: number | null,
): boolean {
  switch (chip) {
    case "all":
      return true;
    case "hot_clickers":
      return fan.emailClicks7d > 0 && !isClickAlreadyConverted(fan);
    case "partial_gaps":
      return fan.crmStage === "Partial Plan";
    case "group_accounts":
      return fan.crmStage === "Group" || (fan.company !== null && fan.company.trim().length > 0);
    case "refund_recovery":
      return fan.refundedTargetGame || fan.exchangedOutTargetGame || fan.hasRefundHistory;
    case "overdue_touch":
      return daysSinceLastCrmActivity === null || daysSinceLastCrmActivity > 60;
  }
}

export function computeChipCounts(entries: readonly ScoredFanEntry[]): CallListChipCounts {
  const counts: CallListChipCounts = {
    all: entries.length,
    hot_clickers: 0,
    partial_gaps: 0,
    group_accounts: 0,
    refund_recovery: 0,
    overdue_touch: 0,
  };

  for (const entry of entries) {
    const { fan, result } = entry;
    if (matchesFilterChip(fan, "hot_clickers", result.daysSinceLastCrmActivity)) {
      counts.hot_clickers += 1;
    }
    if (matchesFilterChip(fan, "partial_gaps", result.daysSinceLastCrmActivity)) {
      counts.partial_gaps += 1;
    }
    if (matchesFilterChip(fan, "group_accounts", result.daysSinceLastCrmActivity)) {
      counts.group_accounts += 1;
    }
    if (matchesFilterChip(fan, "refund_recovery", result.daysSinceLastCrmActivity)) {
      counts.refund_recovery += 1;
    }
    if (matchesFilterChip(fan, "overdue_touch", result.daysSinceLastCrmActivity)) {
      counts.overdue_touch += 1;
    }
  }

  return counts;
}

export function matchesSearchQuery(fan: ScoringFanInput, search: string): boolean {
  const q = search.trim().toLowerCase();
  if (!q) return true;
  if (fan.fullName && fan.fullName.toLowerCase().includes(q)) return true;
  if (fan.company && fan.company.toLowerCase().includes(q)) return true;
  if (fan.email.toLowerCase().includes(q)) return true;
  return false;
}

/**
 * Deterministic comparator:
 *   total_score DESC,
 *   lifetime_net_revenue_usd DESC,
 *   last_email_engagement_at DESC NULLS LAST,
 *   fan_id ASC
 */
export function compareScoredFans(a: ScoredFanEntry, b: ScoredFanEntry): number {
  if (b.result.score !== a.result.score) {
    return b.result.score - a.result.score;
  }
  if (b.fan.lifetimeNetRevenueUsd !== a.fan.lifetimeNetRevenueUsd) {
    return b.fan.lifetimeNetRevenueUsd - a.fan.lifetimeNetRevenueUsd;
  }

  const aEng = a.fan.lastEmailEngagementAt ? Date.parse(a.fan.lastEmailEngagementAt) : null;
  const bEng = b.fan.lastEmailEngagementAt ? Date.parse(b.fan.lastEmailEngagementAt) : null;
  if (aEng !== bEng) {
    if (aEng === null) return 1;
    if (bEng === null) return -1;
    return bEng - aEng;
  }

  if (a.fan.fanId < b.fan.fanId) return -1;
  if (a.fan.fanId > b.fan.fanId) return 1;
  return 0;
}

export function toCallListItem(entry: ScoredFanEntry): CallListItem {
  const { fan, result } = entry;
  return {
    fanId: fan.fanId,
    fullName: fan.fullName,
    email: fan.email,
    phoneDisplay: fan.phoneDisplay,
    phoneE164: fan.phoneE164,
    company: fan.company,
    crmStage: fan.crmStage,
    assignedRepId: fan.assignedRepId,
    assignedRepName: fan.assignedRepName,
    assignedRepTeam: fan.assignedRepTeam,
    score: result.score,
    scoreBreakdown: result.scoreBreakdown,
    reason: result.reason,
    mode: result.mode,
    holdsTargetGame: fan.holdsTargetGame,
    recentlyTouchedDays: result.recentlyTouchedDays,
    daysSinceLastCrmActivity: result.daysSinceLastCrmActivity,
    emailUnsubscribed: fan.emailUnsubscribed,
    emailBounced: fan.emailBounced,
    lifetimeNetRevenueUsd: fan.lifetimeNetRevenueUsd,
    lifetimePaidSeats: fan.lifetimePaidSeats,
    gamesPurchasedCount: fan.gamesPurchasedCount,
    preferredSection: fan.preferredSection,
    lastPurchaseAt: fan.lastPurchaseAt,
    lastEmailClickAt: fan.lastEmailClickAt,
    lastClickedCampaignName: fan.lastClickedCampaignName,
    emailClicks30d: fan.emailClicks30d,
  };
}
