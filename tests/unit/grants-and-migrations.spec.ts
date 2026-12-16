import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, "../..");

describe("role grants and opportunities performance-parity migration", () => {
  it("grants full DML on notification_types to afaq_backend_app without changing afaq_ai_app", () => {
    const grantsSql = readFileSync(
      resolve(REPO_ROOT, "sql/roles/02_grants_and_revokes.sql"),
      "utf8",
    );

    const backendDmlMatch = grantsSql.match(
      /GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE([\s\S]*?)TO afaq_backend_app;/,
    );
    expect(backendDmlMatch).not.toBeNull();
    expect(backendDmlMatch![1]).toMatch(/\bnotification_types\b/);

    const backendSelectMatch = grantsSql.match(
      /GRANT SELECT ON TABLE([\s\S]*?)TO afaq_backend_app;/,
    );
    expect(backendSelectMatch).not.toBeNull();
    expect(backendSelectMatch![1]).not.toMatch(/\bnotification_types\b/);

    const aiSection = grantsSql.split("-- 4. afaq_ai_app")[1] ?? "";
    expect(aiSection).not.toMatch(/\bnotification_types\b/);
  });

  it("defines all 3 opportunities performance-parity indexes in migration 20261216000004", () => {
    const migrationSql = readFileSync(
      resolve(
        REPO_ROOT,
        "prisma/migrations/20261216000004_opportunities_perf_indexes/migration.sql",
      ),
      "utf8",
    );

    expect(migrationSql).toContain(
      "CREATE INDEX IF NOT EXISTS idx_opp_pub_created_at ON opportunities (publication_status, created_at DESC);",
    );
    expect(migrationSql).toContain(
      "CREATE INDEX IF NOT EXISTS idx_opp_is_remote ON opportunities (is_remote);",
    );
    expect(migrationSql).toContain(
      "CREATE INDEX IF NOT EXISTS idx_opp_type_id ON opportunities (opportunity_type_id);",
    );
  });
});
