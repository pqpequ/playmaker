const SESSION_CALL_TRACKER_KEY = "playmaker:session-called:v1";

export interface SessionCalledState {
  dataThroughDate: string;
  lastSuccessAt: string;
  called: Record<string, string>; // key: "${gameId}:${fanId}", value: ISO timestamp
}

export function makeSessionCallKey(gameId: string, fanId: string): string {
  return `${gameId}:${fanId}`;
}

function writeSessionState(state: SessionCalledState): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(
      SESSION_CALL_TRACKER_KEY,
      JSON.stringify(state)
    );
  } catch {
    // sessionStorage unavailable (private browsing / quota / SSR)
  }
}

export function syncSessionCalled(
  dataThroughDate: string,
  lastSuccessAt: string
): SessionCalledState {
  const empty: SessionCalledState = {
    dataThroughDate,
    lastSuccessAt,
    called: {},
  };

  if (typeof window === "undefined") return empty;

  try {
    const raw = window.sessionStorage.getItem(SESSION_CALL_TRACKER_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SessionCalledState>;
      if (
        parsed &&
        parsed.dataThroughDate === dataThroughDate &&
        parsed.lastSuccessAt === lastSuccessAt &&
        parsed.called &&
        typeof parsed.called === "object" &&
        !Array.isArray(parsed.called)
      ) {
        const sanitized: Record<string, string> = {};
        for (const [k, v] of Object.entries(parsed.called)) {
          if (typeof v === "string") {
            sanitized[k] = v;
          }
        }
        return {
          dataThroughDate,
          lastSuccessAt,
          called: sanitized,
        };
      }
    }
  } catch {
    // Corrupt JSON or sessionStorage unavailable; fall through to reset
  }

  writeSessionState(empty);
  return empty;
}

export function toggleSessionCalled(
  state: SessionCalledState,
  gameId: string,
  fanId: string
): SessionCalledState {
  const key = makeSessionCallKey(gameId, fanId);
  const nextCalled = { ...state.called };
  if (key in nextCalled) {
    delete nextCalled[key];
  } else {
    nextCalled[key] = new Date().toISOString();
  }
  const next: SessionCalledState = {
    ...state,
    called: nextCalled,
  };
  writeSessionState(next);
  return next;
}

export function markSessionCalled(
  state: SessionCalledState,
  gameId: string,
  fanId: string
): SessionCalledState {
  const key = makeSessionCallKey(gameId, fanId);
  if (key in state.called) {
    return state;
  }
  const next: SessionCalledState = {
    ...state,
    called: {
      ...state.called,
      [key]: new Date().toISOString(),
    },
  };
  writeSessionState(next);
  return next;
}

export function clearSessionCalled(
  dataThroughDate: string,
  lastSuccessAt: string
): SessionCalledState {
  const next: SessionCalledState = {
    dataThroughDate,
    lastSuccessAt,
    called: {},
  };
  writeSessionState(next);
  return next;
}

export function countCalledForGame(
  called: Record<string, string>,
  gameId: string | null
): number {
  if (!gameId) return 0;
  const prefix = `${gameId}:`;
  let count = 0;
  for (const key of Object.keys(called)) {
    if (key.startsWith(prefix)) count += 1;
  }
  return count;
}
