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

  it("defines all 3 opportunities performance-parity indexes in migration 20261216000004 and schema.prisma", () => {
    const migrationSql = readFileSync(
      resolve(
        REPO_ROOT,
        "prisma/migrations/20261216000004_opportunities_perf_indexes/migration.sql",
      ),
      "utf8",
    );
    const schemaPrisma = readFileSync(
      resolve(REPO_ROOT, "prisma/schema.prisma"),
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

    expect(schemaPrisma).toContain(
      '@@index([publicationStatus, createdAt(sort: Desc)], map: "idx_opp_pub_created_at")',
    );
    expect(schemaPrisma).toContain(
      '@@index([isRemote], map: "idx_opp_is_remote")',
    );
    expect(schemaPrisma).toContain(
      '@@index([opportunityTypeId], map: "idx_opp_type_id")',
    );
  });

  it("defines reverse indexes on all 5 opportunity_* junction tables in migration 20261216000005 and schema.prisma", () => {
    const migrationSql = readFileSync(
      resolve(
        REPO_ROOT,
        "prisma/migrations/20261216000005_junction_reverse_indexes/migration.sql",
      ),
      "utf8",
    );
    const schemaPrisma = readFileSync(
      resolve(REPO_ROOT, "prisma/schema.prisma"),
      "utf8",
    );

    const expected = [
      {
        sql: "CREATE INDEX IF NOT EXISTS idx_opp_countries_country_id ON opportunity_countries (country_id);",
        prisma: '@@index([countryId], map: "idx_opp_countries_country_id")',
      },
      {
        sql: "CREATE INDEX IF NOT EXISTS idx_opp_cities_city_id ON opportunity_cities (city_id);",
        prisma: '@@index([cityId], map: "idx_opp_cities_city_id")',
      },
      {
        sql: "CREATE INDEX IF NOT EXISTS idx_opp_edu_levels_level_id ON opportunity_education_levels (education_level_id);",
        prisma: '@@index([educationLevelId], map: "idx_opp_edu_levels_level_id")',
      },
      {
        sql: "CREATE INDEX IF NOT EXISTS idx_opp_majors_major_id ON opportunity_majors (major_id);",
        prisma: '@@index([majorId], map: "idx_opp_majors_major_id")',
      },
      {
        sql: "CREATE INDEX IF NOT EXISTS idx_opp_special_statuses_status_id ON opportunity_special_statuses (special_status_id);",
        prisma:
          '@@index([specialStatusId], map: "idx_opp_special_statuses_status_id")',
      },
    ];

    for (const item of expected) {
      expect(migrationSql).toContain(item.sql);
      expect(schemaPrisma).toContain(item.prisma);
    }
  });

  it("enforces explicit idempotent PostgreSQL role connection limits in 01_create_roles.sql", () => {
    const rolesSql = readFileSync(
      resolve(REPO_ROOT, "sql/roles/01_create_roles.sql"),
      "utf8",
    );

    expect(rolesSql).toMatch(/ALTER ROLE afaq_migrator\s+CONNECTION LIMIT 10;/);
    expect(rolesSql).toMatch(
      /ALTER ROLE afaq_backend_app\s+CONNECTION LIMIT 40;/,
    );
    expect(rolesSql).toMatch(/ALTER ROLE afaq_ai_app\s+CONNECTION LIMIT 20;/);
  });

  it("hardens scripts/backup-and-verify.sh with umask 077 and PGPASSFILE (no URLs in CLI argv)", () => {
    const script = readFileSync(
      resolve(REPO_ROOT, "scripts/backup-and-verify.sh"),
      "utf8",
    );

    expect(script).toMatch(/^umask 077$/m);
    expect(script).toContain("export PGPASSFILE=");
    expect(script).toContain("chmod 0600");
    expect(script).not.toMatch(/pg_dump[^\n]*SOURCE_URL/);
    expect(script).not.toMatch(/psql[^\n]*(SOURCE_URL|ADMIN_URL|SCRATCH_URL)/);
    expect(script).not.toMatch(/pg_restore[^\n]*SCRATCH_URL/);
    expect(script).not.toMatch(/node -e[\s\S]*SOURCE_URL/);
  });

  it("grants DML on user_experiences to afaq_backend_app and SELECT to afaq_ai_app", () => {
    const grantsSql = readFileSync(
      resolve(REPO_ROOT, "sql/roles/02_grants_and_revokes.sql"),
      "utf8",
    );

    const backendDmlMatch = grantsSql.match(
      /GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE([\s\S]*?)TO afaq_backend_app;/,
    );
    expect(backendDmlMatch).not.toBeNull();
    expect(backendDmlMatch![1]).toMatch(/\buser_experiences\b/);

    const aiSection = grantsSql.split("-- 4. afaq_ai_app")[1] ?? "";
    const aiSelectMatches = [...aiSection.matchAll(
      /GRANT SELECT ON TABLE([\s\S]*?)TO afaq_ai_app;/g,
    )];
    expect(aiSelectMatches.some((m) => /\buser_experiences\b/.test(m[1]))).toBe(true);
  });

  it("grants scoped UPDATE(embedding) on user_experiences to afaq_ai_app and defines matching prep migration", () => {
    const grantsSql = readFileSync(
      resolve(REPO_ROOT, "sql/roles/02_grants_and_revokes.sql"),
      "utf8",
    );
    const aiSection = grantsSql.split("-- 4. afaq_ai_app")[1] ?? "";
    expect(aiSection).toMatch(
      /GRANT UPDATE \(embedding\) ON TABLE user_experiences TO afaq_ai_app;/,
    );

    const migrationSql = readFileSync(
      resolve(
        REPO_ROOT,
        "prisma/migrations/20261226000001_matching_prep_opp_reqs_and_embeddings/migration.sql",
      ),
      "utf8",
    );
    expect(migrationSql).toContain('ADD COLUMN "min_gpa_normalized" DECIMAL(5, 2)');
    expect(migrationSql).toContain('ADD COLUMN "ideal_student_embedding" halfvec(384)');
    expect(migrationSql).toContain('ADD COLUMN "embedding" halfvec(384)');
    expect(migrationSql).toContain('EXTRACT(YEAR FROM AGE(date_of_birth))::SMALLINT AS age_years');
  });
});
