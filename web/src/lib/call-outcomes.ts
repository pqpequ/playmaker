import type { CallOutcomeStatus } from "@/types/api";

export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const YMD_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export const MAX_CALL_OUTCOME_NOTES_LENGTH = 1000;

export const VALID_CALL_OUTCOME_STATUSES: readonly CallOutcomeStatus[] = [
  "called",
  "voicemail",
  "interested",
  "booked",
  "not_interested",
  "snooze",
];

const VALID_STATUS_SET = new Set<string>(VALID_CALL_OUTCOME_STATUSES);

export interface ValidatedCallOutcomeInput {
  fanId: string;
  gameId: string;
  repId: string | null;
  status: CallOutcomeStatus;
  notes: string | null;
  snoozeUntil: string | null; // YYYY-MM-DD
}

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; message: string };

export function isValidYmdDate(value: string): boolean {
  if (!YMD_REGEX.test(value)) return false;
  const parts = value.split("-");
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() + 1 === month &&
    dt.getUTCDate() === day
  );
}

export function addDaysYmd(ymd: string, days: number): string {
  const parts = ymd.split("-");
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  const dt = new Date(Date.UTC(year, month - 1, day + days));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function validateCallOutcomeInput(
  body: unknown,
  asOfDate: string,
): ValidationResult<ValidatedCallOutcomeInput> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { ok: false, message: "Request body must be a JSON object." };
  }

  const record = body as Record<string, unknown>;

  if (typeof record.fanId !== "string" || !UUID_REGEX.test(record.fanId.trim())) {
    return { ok: false, message: "fanId is required and must be a valid UUID." };
  }
  const fanId = record.fanId.trim();

  if (typeof record.gameId !== "string" || record.gameId.trim().length === 0) {
    return { ok: false, message: "gameId is required and must be a non-empty string." };
  }
  const gameId = record.gameId.trim();

  let repId: string | null = null;
  if (record.repId !== undefined && record.repId !== null) {
    if (typeof record.repId !== "string") {
      return { ok: false, message: "repId must be a string or null." };
    }
    const trimmedRep = record.repId.trim();
    if (trimmedRep !== "" && trimmedRep.toUpperCase() !== "ALL") {
      repId = trimmedRep;
    }
  }

  if (typeof record.status !== "string" || !VALID_STATUS_SET.has(record.status.trim())) {
    return {
      ok: false,
      message: `status must be one of: ${VALID_CALL_OUTCOME_STATUSES.join(", ")}.`,
    };
  }
  const status = record.status.trim() as CallOutcomeStatus;

  let notes: string | null = null;
  if (record.notes !== undefined && record.notes !== null) {
    if (typeof record.notes !== "string") {
      return { ok: false, message: "notes must be a string or null." };
    }
    const trimmedNotes = record.notes.trim();
    if (trimmedNotes.length > MAX_CALL_OUTCOME_NOTES_LENGTH) {
      return {
        ok: false,
        message: `notes must be at most ${MAX_CALL_OUTCOME_NOTES_LENGTH} characters.`,
      };
    }
    notes = trimmedNotes.length > 0 ? trimmedNotes : null;
  }

  let snoozeUntil: string | null = null;
  if (record.snoozeUntil !== undefined && record.snoozeUntil !== null) {
    if (typeof record.snoozeUntil !== "string") {
      return { ok: false, message: "snoozeUntil must be a YYYY-MM-DD date string or null." };
    }
    const trimmedSnooze = record.snoozeUntil.trim();
    if (trimmedSnooze.length > 0) {
      if (!isValidYmdDate(trimmedSnooze)) {
        return { ok: false, message: "snoozeUntil must be a valid YYYY-MM-DD date." };
      }
      snoozeUntil = trimmedSnooze;
    }
  }

  if (status === "snooze" && snoozeUntil === null) {
    snoozeUntil = addDaysYmd(asOfDate, 7);
  }

  return {
    ok: true,
    value: {
      fanId,
      gameId,
      repId,
      status,
      notes,
      snoozeUntil,
    },
  };
}
