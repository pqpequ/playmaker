import { describe, expect, it } from "vitest";
import {
  compareScoredFans,
  computeChipCounts,
  daysBetweenEasternDateAndAsOf,
  isHardEligible,
  matchesFilterChip,
  matchesSearchQuery,
  scoreFanForGame,
  toCallListItem,
  type ScoredFanEntry,
  type ScoringFanInput,
  type ScoringGameInput,
} from "@/lib/scoring";

const AS_OF = "2027-01-12";

const WEEKEND_GAME: ScoringGameInput = {
  gameId: "G22",
  gameDate: "2027-01-17",
  opponent: "Harbor Hawks",
  isWeekend: true,
};

const WEEKNIGHT_GAME: ScoringGameInput = {
  gameId: "G24",
  gameDate: "2027-01-20",
  opponent: "Lakeshore Lynx",
  isWeekend: false,
};

function makeFan(overrides: Partial<ScoringFanInput> = {}): ScoringFanInput {
  return {
    fanId: "11111111-1111-5111-8111-111111111111",
    fullName: "Alex Rivera",
    email: "alex.rivera@example.com",
    phoneDisplay: "(555) 201-4400",
    phoneE164: "+15552014400",
    company: null,
    crmStage: "Single Game Buyer",
    assignedRepId: "R11",
    assignedRepName: "Jordan Patel",
    assignedRepTeam: "Inside Sales",
    doNotCall: false,
    emailUnsubscribed: false,
    emailBounced: false,
    lastCrmActivityAt: "2026-12-15T18:00:00Z", // 28d before AS_OF -> +7 cadence
    lifetimeNetRevenueUsd: 220,
    lifetimePaidSeats: 4,
    gamesPurchasedCount: 1,
    groupGamesCount: 0,
    preferredSection: "Lower Bowl",
    weekendShare: 0.5,
    opponentsPurchased: [],
    hasRefundHistory: false,
    lastPurchaseAt: "2026-10-01T18:00:00Z", // >90d -> 0 momentum
    emailOpens7d: 0,
    emailOpens30d: 0,
    emailClicks7d: 0,
    emailClicks30d: 0,
    lastEmailClickAt: null,
    lastClickedCampaignName: null,
    lastEmailEngagementAt: null,
    holdsTargetGame: false,
    refundedTargetGame: false,
    exchangedOutTargetGame: false,
    ...overrides,
  };
}

describe("Eastern timezone date arithmetic", () => {
  it("converts UTC timestamps to America/New_York calendar dates before diffing", () => {
    // 2027-01-12T03:30:00Z is 2027-01-11 22:30 EST -> 1 day before 2027-01-12
    expect(daysBetweenEasternDateAndAsOf("2027-01-12T03:30:00Z", AS_OF)).toBe(1);
    // 2027-01-12T05:00:00Z is 2027-01-12 00:00 EST -> 0 days
    expect(daysBetweenEasternDateAndAsOf("2027-01-12T05:00:00Z", AS_OF)).toBe(0);
    expect(daysBetweenEasternDateAndAsOf(null, AS_OF)).toBeNull();
  });
});

describe("isHardEligible", () => {
  it("excludes DNC fans in both standard and STH add-on modes", () => {
    const dncFan = makeFan({ doNotCall: true });
    expect(isHardEligible(dncFan, "standard")).toBe(false);
    expect(isHardEligible(dncFan, "sth_addon")).toBe(false);
  });

  it("excludes fans without a callable phone number or without an assigned rep", () => {
    expect(isHardEligible(makeFan({ phoneE164: null }), "standard")).toBe(false);
    expect(isHardEligible(makeFan({ assignedRepId: null }), "standard")).toBe(false);
  });

  it("excludes target-game seat holders in standard mode but allows them in STH add-on mode", () => {
    const sth = makeFan({
      crmStage: "Season Ticket Holder",
      assignedRepTeam: "Season & Premium",
      holdsTargetGame: true,
    });
    expect(isHardEligible(sth, "standard")).toBe(false);
    expect(isHardEligible(sth, "sth_addon")).toBe(true);
  });

  it("keeps email-unsubscribed and bounced fans eligible for phone calls", () => {
    const fan = makeFan({ emailUnsubscribed: true, emailBounced: true });
    expect(isHardEligible(fan, "standard")).toBe(true);
  });
});

describe("Component 1: Recent Email Intent (0..30 pts)", () => {
  it("awards +30 for clicks within 3 days with yesterday/Nd phrasing", () => {
    const yesterdayClick = makeFan({
      lastEmailClickAt: "2027-01-11T16:00:00Z",
      lastClickedCampaignName: "Second-Half Push",
      emailClicks7d: 1,
      emailClicks30d: 1,
    });
    const res1 = scoreFanForGame(yesterdayClick, WEEKEND_GAME, {
      asOfDate: AS_OF,
      mode: "standard",
    });
    expect(res1.scoreBreakdown.intent).toBe(30);
    expect(res1.reason).toContain("Clicked 'Second-Half Push' yesterday");

    const threeDaysAgo = makeFan({
      lastEmailClickAt: "2027-01-09T15:00:00Z",
      lastClickedCampaignName: "Weekend Family Pack",
      emailClicks7d: 1,
      emailClicks30d: 1,
    });
    const res3 = scoreFanForGame(threeDaysAgo, WEEKEND_GAME, {
      asOfDate: AS_OF,
      mode: "standard",
    });
    expect(res3.scoreBreakdown.intent).toBe(30);
    expect(res3.reason).toContain("Clicked 'Weekend Family Pack' 3d ago");
  });

  it("applies steep marketing decay: +16 (4..7d), +6 (8..14d), +2 (15..30d)", () => {
    const click6d = makeFan({
      lastEmailClickAt: "2027-01-06T15:00:00Z",
      lastClickedCampaignName: "Weeknight Value Pack",
      emailClicks7d: 1,
      emailClicks30d: 1,
    });
    const res6 = scoreFanForGame(click6d, WEEKEND_GAME, {
      asOfDate: AS_OF,
      mode: "standard",
    });
    expect(res6.scoreBreakdown.intent).toBe(16);
    expect(res6.reason).toContain("Clicked 'Weeknight Value Pack' 6d ago");

    const click14d = makeFan({
      lastEmailClickAt: "2026-12-29T16:39:00Z",
      lastClickedCampaignName: "New Year, New Seats",
      emailClicks30d: 1,
    });
    const res14 = scoreFanForGame(click14d, WEEKEND_GAME, {
      asOfDate: AS_OF,
      mode: "standard",
    });
    expect(res14.scoreBreakdown.intent).toBe(6);
    expect(res14.reason).not.toContain("14d ago");

    const click25d = makeFan({
      lastEmailClickAt: "2026-12-18T15:00:00Z",
      lastClickedCampaignName: "Winter Classic",
      emailClicks30d: 1,
    });
    const res25 = scoreFanForGame(click25d, WEEKEND_GAME, {
      asOfDate: AS_OF,
      mode: "standard",
    });
    expect(res25.scoreBreakdown.intent).toBe(2);
    expect(res25.reason).not.toContain("25d ago");
  });

  it("suppresses email intent when a newer purchase already converted the click", () => {
    const convertedFan = makeFan({
      crmStage: "Single Game Buyer",
      gamesPurchasedCount: 4,
      lifetimeNetRevenueUsd: 916.88,
      lastEmailClickAt: "2026-12-29T16:39:00Z",
      lastClickedCampaignName: "New Year, New Seats",
      emailClicks30d: 1,
      lastPurchaseAt: "2027-01-06T02:47:30Z", // bought AFTER the click
      lastCrmActivityAt: "2026-10-29T13:12:53Z",
    });
    const res = scoreFanForGame(convertedFan, WEEKNIGHT_GAME, {
      asOfDate: AS_OF,
      mode: "standard",
    });
    expect(res.scoreBreakdown.intent).toBe(0);
    expect(res.scoreBreakdown.momentum).toBe(12);
    expect(res.reason).toContain("Repeat buyer (4 games, $917)");
    expect(res.reason).toContain("Bought tickets 7d ago");
    expect(res.reason).not.toContain("New Year, New Seats");
  });

  it("awards +8 for 7d opens and +3 for 30d opens when no 30d click exists", () => {
    const open7d = makeFan({
      lastEmailClickAt: "2026-11-01T15:00:00Z", // > 30d ago
      emailOpens7d: 2,
      emailOpens30d: 4,
    });
    const res7 = scoreFanForGame(open7d, WEEKEND_GAME, {
      asOfDate: AS_OF,
      mode: "standard",
    });
    expect(res7.scoreBreakdown.intent).toBe(8);
    expect(res7.reason).toContain("Opened 4 recent emails");

    const open30dOnly = makeFan({
      emailOpens7d: 0,
      emailOpens30d: 3,
      crmStage: "Lead",
    });
    const res30 = scoreFanForGame(open30dOnly, WEEKEND_GAME, {
      asOfDate: AS_OF,
      mode: "standard",
    });
    expect(res30.scoreBreakdown.intent).toBe(3);
    // Supporting signal only: does not emit headline clause when CRM stage clause exists
    expect(res30.reason).toBe("Inbound CRM lead");
  });
});

describe("Component 2: Buyer Value & Commitment Tier (0..25 pts)", () => {
  it("scores Group buyers (+25) vs corporate group prospects (+20)", () => {
    const groupBuyer = makeFan({
      crmStage: "Group",
      company: "Bayport Marine",
      groupGamesCount: 2,
      lifetimeNetRevenueUsd: 4850,
    });
    const resBuyer = scoreFanForGame(groupBuyer, WEEKEND_GAME, {
      asOfDate: AS_OF,
      mode: "standard",
    });
    expect(resBuyer.scoreBreakdown.value).toBe(25);
    expect(resBuyer.reason).toContain("Group buyer (Bayport Marine, $4,850 spent)");

    const groupProspect = makeFan({
      crmStage: "Group",
      company: "Northstar Logistics",
      groupGamesCount: 0,
      lifetimeNetRevenueUsd: 0,
    });
    const resProspect = scoreFanForGame(groupProspect, WEEKEND_GAME, {
      asOfDate: AS_OF,
      mode: "standard",
    });
    expect(resProspect.scoreBreakdown.value).toBe(20);
    expect(resProspect.reason).toContain(
      "Corporate group prospect (Northstar Logistics, no outing booked yet)",
    );
  });

  it("scores Partial Plan (+22), Single Game Buyer tiers (+20/+15/+10), Lapsed (+12/+8), Prospect (+7), Lead (+5)", () => {
    const partial = scoreFanForGame(
      makeFan({ crmStage: "Partial Plan", lifetimeNetRevenueUsd: 2171 }),
      WEEKEND_GAME,
      { asOfDate: AS_OF, mode: "standard" },
    );
    expect(partial.scoreBreakdown.value).toBe(22);
    expect(partial.reason).toContain("Partial Plan holder missing Jan 17 ($2,171)");

    const repeatSgb = scoreFanForGame(
      makeFan({ crmStage: "Single Game Buyer", gamesPurchasedCount: 4, lifetimeNetRevenueUsd: 640 }),
      WEEKEND_GAME,
      { asOfDate: AS_OF, mode: "standard" },
    );
    expect(repeatSgb.scoreBreakdown.value).toBe(20);
    expect(repeatSgb.reason).toContain("Repeat buyer (4 games, $640)");

    const highSpendSingleGame = scoreFanForGame(
      makeFan({ crmStage: "Single Game Buyer", gamesPurchasedCount: 1, lifetimeNetRevenueUsd: 1200 }),
      WEEKEND_GAME,
      { asOfDate: AS_OF, mode: "standard" },
    );
    expect(highSpendSingleGame.scoreBreakdown.value).toBe(20);
    expect(highSpendSingleGame.reason).toContain("High-value buyer ($1,200)");

    const multiSgb = scoreFanForGame(
      makeFan({ crmStage: "Single Game Buyer", gamesPurchasedCount: 2, lifetimeNetRevenueUsd: 240 }),
      WEEKEND_GAME,
      { asOfDate: AS_OF, mode: "standard" },
    );
    expect(multiSgb.scoreBreakdown.value).toBe(15);
    expect(multiSgb.reason).toContain("Multi-game buyer (2 games, $240)");

    const basicSgb = scoreFanForGame(
      makeFan({ crmStage: "Single Game Buyer", gamesPurchasedCount: 1, lifetimeNetRevenueUsd: 120 }),
      WEEKEND_GAME,
      { asOfDate: AS_OF, mode: "standard" },
    );
    expect(basicSgb.scoreBreakdown.value).toBe(10);
    expect(basicSgb.reason).toContain("Single-game buyer ($120)");

    const lapsedHigh = scoreFanForGame(
      makeFan({ crmStage: "Lapsed", lifetimeNetRevenueUsd: 750 }),
      WEEKEND_GAME,
      { asOfDate: AS_OF, mode: "standard" },
    );
    expect(lapsedHigh.scoreBreakdown.value).toBe(12);
    expect(lapsedHigh.reason).toContain("Lapsed high-value buyer ($750) — win-back");

    const lapsedLow = scoreFanForGame(
      makeFan({ crmStage: "Lapsed", lifetimeNetRevenueUsd: 150 }),
      WEEKEND_GAME,
      { asOfDate: AS_OF, mode: "standard" },
    );
    expect(lapsedLow.scoreBreakdown.value).toBe(8);
    expect(lapsedLow.reason).toContain("Lapsed buyer — win-back target");

    expect(
      scoreFanForGame(makeFan({ crmStage: "Prospect" }), WEEKEND_GAME, {
        asOfDate: AS_OF,
        mode: "standard",
      }).scoreBreakdown.value,
    ).toBe(7);

    expect(
      scoreFanForGame(makeFan({ crmStage: "Lead" }), WEEKEND_GAME, {
        asOfDate: AS_OF,
        mode: "standard",
      }).scoreBreakdown.value,
    ).toBe(5);
  });
});

describe("Component 3: Game Fit & STH Add-On Mode (0..20 pts)", () => {
  it("scores opponent affinity (+12) and strong/moderate day-type fit (+8 / +4) in standard mode", () => {
    const strongWeekend = makeFan({
      opponentsPurchased: ["Harbor Hawks", "Metro Ice"],
      weekendShare: 0.75,
    });
    const resStrong = scoreFanForGame(strongWeekend, WEEKEND_GAME, {
      asOfDate: AS_OF,
      mode: "standard",
    });
    expect(resStrong.scoreBreakdown.fit).toBe(20);
    expect(resStrong.reason).toContain("Bought Harbor Hawks previously");

    const strongWeeknight = makeFan({
      opponentsPurchased: [],
      weekendShare: 0.25,
    });
    const resWeeknight = scoreFanForGame(strongWeeknight, WEEKNIGHT_GAME, {
      asOfDate: AS_OF,
      mode: "standard",
    });
    expect(resWeeknight.scoreBreakdown.fit).toBe(8);
    expect(resWeeknight.reason).toContain("Prefers weeknight games");

    const moderateWeekend = makeFan({
      opponentsPurchased: [],
      weekendShare: 0.45,
    });
    const resMod = scoreFanForGame(moderateWeekend, WEEKEND_GAME, {
      asOfDate: AS_OF,
      mode: "standard",
    });
    expect(resMod.scoreBreakdown.fit).toBe(4);
  });

  it("switches Component 3 to Account Scale & Upgrade Headroom in STH Add-On Mode", () => {
    const bowlTopSth = makeFan({
      crmStage: "Season Ticket Holder",
      assignedRepTeam: "Season & Premium",
      preferredSection: "Lower Bowl",
      lifetimeNetRevenueUsd: 14500,
      holdsTargetGame: true,
      opponentsPurchased: ["Harbor Hawks"],
      weekendShare: 0.5,
    });
    const resBowl = scoreFanForGame(bowlTopSth, WEEKEND_GAME, {
      asOfDate: AS_OF,
      mode: "sth_addon",
    });
    // Value: +22 (Lower Bowl STH), Fit: +12 (>= $12k) + 8 (non-Club upgrade headroom) = +20
    expect(resBowl.mode).toBe("sth_addon");
    expect(resBowl.scoreBreakdown.value).toBe(22);
    expect(resBowl.scoreBreakdown.fit).toBe(20);
    expect(resBowl.reason).toBe(
      "Season Ticket Holder (Lower Bowl) — Club upgrade / guest add-on · Top-tier STH ($14,500 season spend)",
    );

    const clubMidSth = makeFan({
      crmStage: "Season Ticket Holder",
      assignedRepTeam: "Season & Premium",
      preferredSection: "Club",
      lifetimeNetRevenueUsd: 8000,
      holdsTargetGame: true,
    });
    const resClub = scoreFanForGame(clubMidSth, WEEKEND_GAME, {
      asOfDate: AS_OF,
      mode: "sth_addon",
    });
    // Value: +18 (Club STH), Fit: +6 ($6k..$11.99k) + 0 (already Club) = +6
    expect(resClub.scoreBreakdown.value).toBe(18);
    expect(resClub.scoreBreakdown.fit).toBe(6);
    expect(resClub.reason).toContain("Season Ticket Holder (Club) — guest seats / suite add-on");
  });
});

describe("Component 4: Purchase Momentum & Refund Recovery (0..15 pts)", () => {
  it("awards +15 recovery boost for refunded or exchanged-out target game", () => {
    const refundedFan = makeFan({
      refundedTargetGame: true,
      holdsTargetGame: false,
      lastPurchaseAt: "2027-01-10T18:00:00Z", // superseded by recovery +15
    });
    const res = scoreFanForGame(refundedFan, WEEKNIGHT_GAME, {
      asOfDate: AS_OF,
      mode: "standard",
    });
    expect(res.scoreBreakdown.momentum).toBe(15);
    expect(res.reason).toContain("Refunded/exchanged Jan 20 — recovery call");
  });

  it("awards +12 (<=14d), +8 (15..45d), +4 (46..90d), 0 (>90d) based on last purchase", () => {
    expect(
      scoreFanForGame(makeFan({ lastPurchaseAt: "2027-01-05T15:00:00Z" }), WEEKEND_GAME, {
        asOfDate: AS_OF,
        mode: "standard",
      }).scoreBreakdown.momentum,
    ).toBe(12);

    expect(
      scoreFanForGame(makeFan({ lastPurchaseAt: "2026-12-15T15:00:00Z" }), WEEKEND_GAME, {
        asOfDate: AS_OF,
        mode: "standard",
      }).scoreBreakdown.momentum,
    ).toBe(8);

    expect(
      scoreFanForGame(makeFan({ lastPurchaseAt: "2026-11-10T15:00:00Z" }), WEEKEND_GAME, {
        asOfDate: AS_OF,
        mode: "standard",
      }).scoreBreakdown.momentum,
    ).toBe(4);

    expect(
      scoreFanForGame(makeFan({ lastPurchaseAt: "2026-09-01T15:00:00Z" }), WEEKEND_GAME, {
        asOfDate: AS_OF,
        mode: "standard",
      }).scoreBreakdown.momentum,
    ).toBe(0);
  });
});

describe("Component 5: Touch Cadence, Soft Cooldown & Score Clamping", () => {
  it("applies soft -5 pt cooldown and sets recentlyTouchedDays without hiding hot clickers", () => {
    const hotRecentlyTouched = makeFan({
      crmStage: "Partial Plan",
      lifetimeNetRevenueUsd: 2100,
      lastEmailClickAt: "2027-01-11T17:00:00Z",
      lastClickedCampaignName: "Second-Half Push",
      emailClicks7d: 1,
      emailClicks30d: 1,
      lastCrmActivityAt: "2027-01-10T18:00:00Z", // 2d ago
      weekendShare: 0.8,
      opponentsPurchased: ["Harbor Hawks"],
    });
    const res = scoreFanForGame(hotRecentlyTouched, WEEKEND_GAME, {
      asOfDate: AS_OF,
      mode: "standard",
    });
    expect(res.scoreBreakdown.cadence).toBe(-5);
    expect(res.recentlyTouchedDays).toBe(2);
    expect(res.daysSinceLastCrmActivity).toBe(2);
    // 30 + 22 + 20 + 0 - 5 = 67 -> still prominently ranked!
    expect(res.score).toBe(67);
  });

  it("awards +3 (4..14d), +7 (15..60d), and +10 (>60d or NULL) with overdue clause", () => {
    const midTouch = scoreFanForGame(
      makeFan({ lastCrmActivityAt: "2027-01-04T15:00:00Z" }), // 8d
      WEEKEND_GAME,
      { asOfDate: AS_OF, mode: "standard" },
    );
    expect(midTouch.scoreBreakdown.cadence).toBe(3);
    expect(midTouch.recentlyTouchedDays).toBeNull();

    const overdueTouch = scoreFanForGame(
      makeFan({
        crmStage: "Lead",
        lastCrmActivityAt: "2026-10-15T15:00:00Z", // 89d
        weekendShare: null,
      }),
      WEEKEND_GAME,
      { asOfDate: AS_OF, mode: "standard" },
    );
    expect(overdueTouch.scoreBreakdown.cadence).toBe(10);
    expect(overdueTouch.daysSinceLastCrmActivity).toBe(89);
    expect(overdueTouch.reason).toBe("No rep touch in 89d · Inbound CRM lead");
  });

  it("clamps total score between 0 and 100", () => {
    const floorFan = makeFan({
      crmStage: null,
      gamesPurchasedCount: 0,
      lifetimeNetRevenueUsd: 0,
      weekendShare: null,
      lastCrmActivityAt: "2027-01-11T15:00:00Z", // -5 cadence
    });
    const floorRes = scoreFanForGame(floorFan, WEEKEND_GAME, {
      asOfDate: AS_OF,
      mode: "standard",
    });
    expect(floorRes.score).toBe(0);
    expect(floorRes.scoreBreakdown.total).toBe(0);

    const maxFan = makeFan({
      crmStage: "Group",
      company: "Harbor Steel",
      groupGamesCount: 3,
      lifetimeNetRevenueUsd: 9000,
      lastEmailClickAt: "2027-01-11T15:00:00Z",
      lastClickedCampaignName: "Second-Half Push",
      opponentsPurchased: ["Harbor Hawks"],
      weekendShare: 0.9,
      refundedTargetGame: true,
      holdsTargetGame: false,
      lastCrmActivityAt: "2026-10-01T15:00:00Z", // +10
    });
    const maxRes = scoreFanForGame(maxFan, WEEKEND_GAME, {
      asOfDate: AS_OF,
      mode: "standard",
    });
    // 30 + 25 + 20 + 15 + 10 = 100
    expect(maxRes.score).toBe(100);
    expect(maxRes.scoreBreakdown).toEqual({
      intent: 30,
      value: 25,
      fit: 20,
      momentum: 15,
      cadence: 10,
      total: 100,
    });
  });
});

describe("Top-2 Reason Builder & Tie-Break Priority", () => {
  it("breaks equal-weight clause ties using Intent > Recovery > Value > Game Fit > Momentum > Cadence", () => {
    // 15pt Refund recovery vs 15pt Multi-game buyer
    const fan = makeFan({
      crmStage: "Single Game Buyer",
      gamesPurchasedCount: 2,
      lifetimeNetRevenueUsd: 400, // +15 Value
      refundedTargetGame: true, // +15 Recovery
      holdsTargetGame: false,
      weekendShare: null,
    });
    const res = scoreFanForGame(fan, WEEKEND_GAME, {
      asOfDate: AS_OF,
      mode: "standard",
    });
    expect(res.reason).toBe(
      "Refunded/exchanged Jan 17 — recovery call · Multi-game buyer (2 games, $400)",
    );
  });

  it("ranks Value (+12) ahead of Game Fit (+12) and Momentum (+12) on equal weight", () => {
    const fan = makeFan({
      crmStage: "Lapsed",
      lifetimeNetRevenueUsd: 600, // +12 Value
      opponentsPurchased: ["Harbor Hawks"], // +12 Fit
      lastPurchaseAt: "2027-01-05T16:00:00Z", // +12 Momentum
      weekendShare: null,
    });
    const res = scoreFanForGame(fan, WEEKEND_GAME, {
      asOfDate: AS_OF,
      mode: "standard",
    });
    expect(res.reason).toBe(
      "Lapsed high-value buyer ($600) — win-back · Bought Harbor Hawks previously",
    );
  });
});

describe("Deterministic Tie-Breaking (compareScoredFans)", () => {
  it("orders by score DESC, lifetimeNetRevenueUsd DESC, lastEmailEngagementAt DESC NULLS LAST, fanId ASC", () => {
    const baseOpts = { asOfDate: AS_OF, mode: "standard" as const };
    const makeEntry = (overrides: Partial<ScoringFanInput>): ScoredFanEntry => {
      const fan = makeFan({
        crmStage: "Prospect",
        weekendShare: null,
        lastCrmActivityAt: "2026-12-20T15:00:00Z",
        ...overrides,
      });
      return { fan, result: scoreFanForGame(fan, WEEKEND_GAME, baseOpts) };
    };

    const higherScore = makeEntry({
      fanId: "99999999-0000-5000-8000-000000000009",
      crmStage: "Partial Plan",
      lifetimeNetRevenueUsd: 100,
    });
    const higherRev = makeEntry({
      fanId: "44444444-0000-5000-8000-000000000004",
      lifetimeNetRevenueUsd: 500,
      lastEmailEngagementAt: null,
    });
    const newerEngagement = makeEntry({
      fanId: "33333333-0000-5000-8000-000000000003",
      lifetimeNetRevenueUsd: 200,
      lastEmailEngagementAt: "2027-01-10T12:00:00Z",
    });
    const olderEngagement = makeEntry({
      fanId: "22222222-0000-5000-8000-000000000002",
      lifetimeNetRevenueUsd: 200,
      lastEmailEngagementAt: "2027-01-01T12:00:00Z",
    });
    const nullEngagementA = makeEntry({
      fanId: "00000000-0000-5000-8000-000000000001",
      lifetimeNetRevenueUsd: 200,
      lastEmailEngagementAt: null,
    });
    const nullEngagementB = makeEntry({
      fanId: "00000000-0000-5000-8000-000000000002",
      lifetimeNetRevenueUsd: 200,
      lastEmailEngagementAt: null,
    });

    const entries = [
      nullEngagementB,
      olderEngagement,
      higherRev,
      nullEngagementA,
      higherScore,
      newerEngagement,
    ];
    entries.sort(compareScoredFans);

    expect(entries.map((e) => e.fan.fanId)).toEqual([
      higherScore.fan.fanId,
      higherRev.fan.fanId,
      newerEngagement.fan.fanId,
      olderEngagement.fan.fanId,
      nullEngagementA.fan.fanId,
      nullEngagementB.fan.fanId,
    ]);
  });
});

describe("Filter Chips, Chip Counts & Search", () => {
  it("matches all 6 filter chips accurately and computes chipCounts across the eligible scope", () => {
    const hotPartial = makeFan({
      fanId: "00000000-0000-5000-8000-000000000010",
      crmStage: "Partial Plan",
      emailClicks7d: 1,
      emailClicks30d: 2,
      lastEmailClickAt: "2027-01-10T15:00:00Z",
      lastCrmActivityAt: "2027-01-05T15:00:00Z",
    });
    const staleClicker = makeFan({
      fanId: "00000000-0000-5000-8000-000000000013",
      crmStage: "Single Game Buyer",
      emailClicks7d: 0,
      emailClicks30d: 1,
      lastEmailClickAt: "2026-12-29T15:00:00Z",
    });
    const convertedClicker = makeFan({
      fanId: "00000000-0000-5000-8000-000000000014",
      crmStage: "Single Game Buyer",
      emailClicks7d: 1,
      emailClicks30d: 1,
      lastEmailClickAt: "2027-01-08T15:00:00Z",
      lastPurchaseAt: "2027-01-10T15:00:00Z",
    });
    const groupAccount = makeFan({
      fanId: "00000000-0000-5000-8000-000000000011",
      crmStage: "Group",
      company: "Bayport Shipping",
      lastCrmActivityAt: "2026-10-01T15:00:00Z", // >60d overdue
    });
    const refundFan = makeFan({
      fanId: "00000000-0000-5000-8000-000000000012",
      crmStage: "Single Game Buyer",
      hasRefundHistory: true,
      lastCrmActivityAt: null, // overdue
    });

    const entries: ScoredFanEntry[] = [
      hotPartial,
      groupAccount,
      refundFan,
    ].map((fan) => ({
      fan,
      result: scoreFanForGame(fan, WEEKEND_GAME, { asOfDate: AS_OF, mode: "standard" }),
    }));

    expect(matchesFilterChip(hotPartial, "all", 7)).toBe(true);
    expect(matchesFilterChip(hotPartial, "hot_clickers", 7)).toBe(true);
    expect(matchesFilterChip(staleClicker, "hot_clickers", 28)).toBe(false);
    expect(matchesFilterChip(convertedClicker, "hot_clickers", 28)).toBe(false);
    expect(matchesFilterChip(hotPartial, "partial_gaps", 7)).toBe(true);
    expect(matchesFilterChip(groupAccount, "group_accounts", 103)).toBe(true);
    expect(matchesFilterChip(groupAccount, "overdue_touch", 103)).toBe(true);
    expect(matchesFilterChip(refundFan, "refund_recovery", null)).toBe(true);
    expect(matchesFilterChip(refundFan, "overdue_touch", null)).toBe(true);

    expect(computeChipCounts(entries)).toEqual({
      all: 3,
      hot_clickers: 1,
      partial_gaps: 1,
      group_accounts: 1,
      refund_recovery: 1,
      overdue_touch: 2,
    });
  });

  it("matches search queries case-insensitively against fullName, company, and email", () => {
    const fan = makeFan({
      fullName: "Morgan Alvarez",
      company: "Harbor Logistics LLC",
      email: "m.alvarez@harborlog.com",
    });
    expect(matchesSearchQuery(fan, "ALVAREZ")).toBe(true);
    expect(matchesSearchQuery(fan, "logistics")).toBe(true);
    expect(matchesSearchQuery(fan, "harborlog.com")).toBe(true);
    expect(matchesSearchQuery(fan, "nonexistent")).toBe(false);
    expect(matchesSearchQuery(fan, "   ")).toBe(true);
  });

  it("maps a scored entry cleanly to CallListItem", () => {
    const fan = makeFan({
      emailUnsubscribed: true,
      lastCrmActivityAt: "2027-01-11T15:00:00Z",
    });
    const result = scoreFanForGame(fan, WEEKEND_GAME, { asOfDate: AS_OF, mode: "standard" });
    const item = toCallListItem({ fan, result });

    expect(item.fanId).toBe(fan.fanId);
    expect(item.email).toBe(fan.email);
    expect(item.score).toBe(result.score);
    expect(item.scoreBreakdown).toEqual(result.scoreBreakdown);
    expect(item.recentlyTouchedDays).toBe(1);
    expect(item.emailUnsubscribed).toBe(true);
  });
});
