import { Pool, types, type PoolConfig, type QueryResultRow } from "pg";

// Preserve DATE columns as raw "YYYY-MM-DD" strings to avoid local-timezone Date shifts.
types.setTypeParser(types.builtins.DATE, (val: string) => val);

const LOCAL_TCP_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "postgres", "db"]);

const globalForDb = globalThis as typeof globalThis & {
  __playmakerPgPool?: Pool;
};

export function buildPoolConfig(databaseUrl: string): PoolConfig {
  const trimmed = databaseUrl.trim();
  if (!trimmed) {
    throw new Error("DATABASE_URL environment variable is required.");
  }

  let parsed: URL;
  let usedDummyHost = false;
  try {
    parsed = new URL(trimmed);
  } catch {
    parsed = new URL(trimmed.replace("@/", "@__socket__/"));
    usedDummyHost = true;
  }

  const queryHost = parsed.searchParams.get("host")?.trim() || "";
  const urlHost = usedDummyHost ? "" : parsed.hostname.replace(/^\[(.+)\]$/, "$1");
  const host = queryHost || decodeURIComponent(urlHost);
  const portRaw = parsed.searchParams.get("port") || parsed.port;
  const port = portRaw ? Number(portRaw) : undefined;
  const database = parsed.pathname.replace(/^\//, "")
    ? decodeURIComponent(parsed.pathname.replace(/^\//, ""))
    : undefined;
  const user = parsed.username ? decodeURIComponent(parsed.username) : undefined;
  const password = parsed.password ? decodeURIComponent(parsed.password) : undefined;

  const isUnixSocket = host.startsWith("/cloudsql/") || host.startsWith("/");
  const isLocalTcp = LOCAL_TCP_HOSTS.has(host.toLowerCase());
  const sslMode = parsed.searchParams.get("sslmode")?.toLowerCase();

  let ssl: PoolConfig["ssl"] = false;
  if (!isUnixSocket && !isLocalTcp) {
    if (sslMode === "require" || sslMode === "verify-ca" || sslMode === "verify-full") {
      ssl = { rejectUnauthorized: sslMode !== "require" };
    } else if (parsed.searchParams.get("ssl") === "true") {
      ssl = true;
    }
  }

  return {
    host: host || undefined,
    port: !isUnixSocket && port && Number.isFinite(port) ? port : undefined,
    database,
    user,
    password,
    ssl,
    max: 5,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  };
}

export function getPool(): Pool {
  if (!globalForDb.__playmakerPgPool) {
    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) {
      throw new Error("DATABASE_URL environment variable is not configured.");
    }
    globalForDb.__playmakerPgPool = new Pool(buildPoolConfig(databaseUrl));
  }
  return globalForDb.__playmakerPgPool;
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  sql: string,
  params?: readonly unknown[],
): Promise<T[]> {
  const pool = getPool();
  const result = await pool.query<T>(sql, params ? [...params] : undefined);
  return result.rows;
}

export async function pingDb(): Promise<boolean> {
  try {
    await query<{ ok: number }>("SELECT 1 AS ok");
    return true;
  } catch {
    return false;
  }
}
