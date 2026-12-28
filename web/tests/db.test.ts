import { describe, expect, it } from "vitest";
import { buildPoolConfig } from "@/lib/db";

describe("buildPoolConfig", () => {
  it("parses local Docker/TCP DATABASE_URL with ssl disabled and max 5", () => {
    const cfg = buildPoolConfig("postgresql://playmaker:playmaker@postgres:5432/playmaker");
    expect(cfg.host).toBe("postgres");
    expect(cfg.port).toBe(5432);
    expect(cfg.database).toBe("playmaker");
    expect(cfg.user).toBe("playmaker");
    expect(cfg.password).toBe("playmaker");
    expect(cfg.ssl).toBe(false);
    expect(cfg.max).toBe(5);
  });

  it("parses Cloud SQL Unix domain socket URLs and explicitly disables SSL", () => {
    const cfg = buildPoolConfig(
      "postgresql://appuser:p%40ss%2Fword@/playmaker?host=/cloudsql/my-proj:us-east1:pm-db",
    );
    expect(cfg.host).toBe("/cloudsql/my-proj:us-east1:pm-db");
    expect(cfg.port).toBeUndefined();
    expect(cfg.database).toBe("playmaker");
    expect(cfg.user).toBe("appuser");
    expect(cfg.password).toBe("p@ss/word");
    expect(cfg.ssl).toBe(false);
    expect(cfg.max).toBe(5);
  });

  it("throws when DATABASE_URL is empty", () => {
    expect(() => buildPoolConfig("   ")).toThrow(/DATABASE_URL/);
  });
});
