import { describe, expect, it } from "vitest";
import {
  addDaysYmd,
  isValidYmdDate,
  MAX_CALL_OUTCOME_NOTES_LENGTH,
  validateCallOutcomeInput,
} from "@/lib/call-outcomes";

const VALID_FAN_ID = "11111111-2222-5333-8444-555555555555";
const AS_OF_DATE = "2027-01-12";

describe("call-outcome date helpers", () => {
  it("validates real calendar YYYY-MM-DD dates and rejects invalid calendar dates", () => {
    expect(isValidYmdDate("2027-01-19")).toBe(true);
    expect(isValidYmdDate("2028-02-29")).toBe(true); // leap year
    expect(isValidYmdDate("2027-02-29")).toBe(false); // non-leap year
    expect(isValidYmdDate("2027-13-01")).toBe(false);
    expect(isValidYmdDate("01/19/2027")).toBe(false);
  });

  it("adds days across month and year boundaries without timezone drift", () => {
    expect(addDaysYmd("2027-01-12", 7)).toBe("2027-01-19");
    expect(addDaysYmd("2027-01-28", 7)).toBe("2027-02-04");
    expect(addDaysYmd("2026-12-28", 7)).toBe("2027-01-04");
  });
});

describe("validateCallOutcomeInput", () => {
  it("normalizes valid input, trims strings, and maps ALL/empty repId to null", () => {
    const res = validateCallOutcomeInput(
      {
        fanId: ` ${VALID_FAN_ID} `,
        gameId: " G22 ",
        repId: "ALL",
        status: "interested",
        notes: "  Asked for 4 lower bowl seats  ",
      },
      AS_OF_DATE,
    );

    expect(res).toEqual({
      ok: true,
      value: {
        fanId: VALID_FAN_ID,
        gameId: "G22",
        repId: null,
        status: "interested",
        notes: "Asked for 4 lower bowl seats",
        snoozeUntil: null,
      },
    });
  });

  it("defaults snoozeUntil to AS_OF_DATE + 7 days when status is snooze and snoozeUntil is omitted", () => {
    const res = validateCallOutcomeInput(
      {
        fanId: VALID_FAN_ID,
        gameId: "G24",
        repId: "R11",
        status: "snooze",
      },
      AS_OF_DATE,
    );

    expect(res).toEqual({
      ok: true,
      value: {
        fanId: VALID_FAN_ID,
        gameId: "G24",
        repId: "R11",
        status: "snooze",
        notes: null,
        snoozeUntil: "2027-01-19",
      },
    });
  });

  it("preserves explicit snoozeUntil when provided", () => {
    const res = validateCallOutcomeInput(
      {
        fanId: VALID_FAN_ID,
        gameId: "G24",
        status: "snooze",
        snoozeUntil: "2027-01-25",
      },
      AS_OF_DATE,
    );

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.snoozeUntil).toBe("2027-01-25");
    }
  });

  it("rejects invalid UUID, empty gameId, unknown status, overly long notes, and invalid snoozeUntil", () => {
    expect(
      validateCallOutcomeInput({ fanId: "not-a-uuid", gameId: "G22", status: "called" }, AS_OF_DATE)
        .ok,
    ).toBe(false);

    expect(
      validateCallOutcomeInput({ fanId: VALID_FAN_ID, gameId: "  ", status: "called" }, AS_OF_DATE)
        .ok,
    ).toBe(false);

    expect(
      validateCallOutcomeInput(
        { fanId: VALID_FAN_ID, gameId: "G22", status: "hung_up" },
        AS_OF_DATE,
      ).ok,
    ).toBe(false);

    expect(
      validateCallOutcomeInput(
        {
          fanId: VALID_FAN_ID,
          gameId: "G22",
          status: "called",
          notes: "x".repeat(MAX_CALL_OUTCOME_NOTES_LENGTH + 1),
        },
        AS_OF_DATE,
      ).ok,
    ).toBe(false);

    expect(
      validateCallOutcomeInput(
        {
          fanId: VALID_FAN_ID,
          gameId: "G22",
          status: "snooze",
          snoozeUntil: "2027-02-30",
        },
        AS_OF_DATE,
      ).ok,
    ).toBe(false);
  });
});
