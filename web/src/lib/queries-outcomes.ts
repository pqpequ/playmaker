import { randomUUID } from "node:crypto";
import type { ValidatedCallOutcomeInput } from "@/lib/call-outcomes";
import { query } from "@/lib/db";
import {
  ApiRouteError,
  isUndefinedTableError,
  toIsoString,
} from "@/lib/queries-common";
import type {
  CallOutcomeRecord,
  CallOutcomeStatus,
  CallOutcomesResponse,
} from "@/types/api";

interface CallOutcomeDbRow {
  outcome_id: string;
  fan_id: string;
  game_id: string;
  rep_id: string | null;
  rep_name: string | null;
  status: CallOutcomeStatus;
  notes: string | null;
  snooze_until: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface InsertedCallOutcomeRow {
  outcome_id: string;
  fan_id: string;
  game_id: string;
  rep_id: string | null;
  status: CallOutcomeStatus;
  notes: string | null;
  snooze_until: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

function mapCallOutcomeRow(row: CallOutcomeDbRow): CallOutcomeRecord {
  return {
    outcomeId: row.outcome_id,
    fanId: row.fan_id,
    gameId: row.game_id,
    repId: row.rep_id,
    repName: row.rep_name,
    status: row.status,
    notes: row.notes,
    snoozeUntil: row.snooze_until,
    createdAt: toIsoString(row.created_at) ?? "",
    updatedAt: toIsoString(row.updated_at) ?? "",
  };
}

export async function getLatestOutcomesForGame(
  gameId: string,
  fanIds: readonly string[],
): Promise<Map<string, CallOutcomeRecord>> {
  const result = new Map<string, CallOutcomeRecord>();
  if (fanIds.length === 0) return result;

  try {
    const rows = await query<CallOutcomeDbRow>(
      `SELECT DISTINCT ON (o.fan_id)
         o.outcome_id,
         o.fan_id,
         o.game_id,
         o.rep_id,
         r.name AS rep_name,
         o.status,
         o.notes,
         TO_CHAR(o.snooze_until, 'YYYY-MM-DD') AS snooze_until,
         o.created_at,
         o.updated_at
       FROM app.call_outcomes o
       LEFT JOIN core.dim_rep r ON r.rep_id = o.rep_id
       WHERE o.game_id = $1
         AND o.fan_id = ANY($2::uuid[])
       ORDER BY o.fan_id ASC, o.created_at DESC, o.outcome_id DESC`,
      [gameId, fanIds],
    );

    for (const row of rows) {
      result.set(row.fan_id, mapCallOutcomeRow(row));
    }
  } catch (err) {
    if (!isUndefinedTableError(err)) throw err;
  }

  return result;
}

export async function getCallOutcomesForFan(
  fanId: string,
  limit = 25,
): Promise<CallOutcomeRecord[]> {
  try {
    const rows = await query<CallOutcomeDbRow>(
      `SELECT
         o.outcome_id,
         o.fan_id,
         o.game_id,
         o.rep_id,
         r.name AS rep_name,
         o.status,
         o.notes,
         TO_CHAR(o.snooze_until, 'YYYY-MM-DD') AS snooze_until,
         o.created_at,
         o.updated_at
       FROM app.call_outcomes o
       LEFT JOIN core.dim_rep r ON r.rep_id = o.rep_id
       WHERE o.fan_id = $1::uuid
       ORDER BY o.created_at DESC, o.outcome_id DESC
       LIMIT $2`,
      [fanId, limit],
    );
    return rows.map(mapCallOutcomeRow);
  } catch (err) {
    if (isUndefinedTableError(err)) return [];
    throw err;
  }
}

export interface ListCallOutcomesParams {
  fanId: string | null;
  gameId: string | null;
}

export async function listCallOutcomes(
  params: ListCallOutcomesParams,
): Promise<CallOutcomesResponse> {
  const { fanId, gameId } = params;
  const rows = await query<CallOutcomeDbRow>(
    `SELECT
       o.outcome_id,
       o.fan_id,
       o.game_id,
       o.rep_id,
       r.name AS rep_name,
       o.status,
       o.notes,
       TO_CHAR(o.snooze_until, 'YYYY-MM-DD') AS snooze_until,
       o.created_at,
       o.updated_at
     FROM app.call_outcomes o
     LEFT JOIN core.dim_rep r ON r.rep_id = o.rep_id
     WHERE ($1::uuid IS NULL OR o.fan_id = $1::uuid)
       AND ($2::text IS NULL OR o.game_id = $2)
     ORDER BY o.created_at DESC, o.outcome_id DESC
     LIMIT 100`,
    [fanId, gameId],
  );

  return { outcomes: rows.map(mapCallOutcomeRow) };
}

export async function createCallOutcome(
  input: ValidatedCallOutcomeInput,
): Promise<{ outcome: CallOutcomeRecord }> {
  const outcomeId = randomUUID();

  const [insertedRows, repNameRows] = await Promise.all([
    query<InsertedCallOutcomeRow>(
      `INSERT INTO app.call_outcomes (
         outcome_id,
         fan_id,
         game_id,
         rep_id,
         status,
         notes,
         snooze_until,
         created_at,
         updated_at
       )
       VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7::date, NOW(), NOW())
       RETURNING
         outcome_id,
         fan_id,
         game_id,
         rep_id,
         status,
         notes,
         TO_CHAR(snooze_until, 'YYYY-MM-DD') AS snooze_until,
         created_at,
         updated_at`,
      [
        outcomeId,
        input.fanId,
        input.gameId,
        input.repId,
        input.status,
        input.notes,
        input.snoozeUntil,
      ],
    ),
    input.repId
      ? query<{ name: string }>(
          `SELECT name FROM core.dim_rep WHERE rep_id = $1`,
          [input.repId],
        )
      : Promise.resolve([]),
  ]);

  const inserted = insertedRows[0];
  if (!inserted) {
    throw new ApiRouteError(500, "INTERNAL_ERROR", "Failed to create call outcome.");
  }

  const repName = repNameRows[0]?.name ?? null;
  return {
    outcome: mapCallOutcomeRow({
      ...inserted,
      rep_name: repName,
    }),
  };
}
