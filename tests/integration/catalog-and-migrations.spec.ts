import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getRoleDatabaseUrl } from "../fixtures/env-guard.js";

const EXPECTED_EXTENSIONS = ["citext", "vector", "pg_trgm"] as const;

const EXPECTED_TABLES = [
  "ai_configs",
  "ai_conversations",
  "ai_edit_proposals",
  "ai_message_embeddings",
  "ai_messages",
  "api_keys",
  "change_log",
  "cities",
  "cleaning_results",
  "countries",
  "document_types",
  "documents",
  "draft_attachments",
  "draft_page_tags",
  "draft_page_versions",
  "draft_pages",
  "draft_spaces",
  "draft_tags",
  "draft_templates",
  "education_levels",
  "institutions",
  "invitations",
  "languages_master",
  "major_categories",
  "majors",
  "marital_statuses",
  "match_scores",
  "notification_types",
  "notifications",
  "oauth_identities",
  "opportunities",
  "opportunity_cities",
  "opportunity_cleaning_states",
  "opportunity_countries",
  "opportunity_education_levels",
  "opportunity_majors",
  "opportunity_special_statuses",
  "opportunity_types",
  "payments",
  "proficiency_levels",
  "raw_grant_details",
  "raw_listings",
  "roles",
  "saved_opportunities",
  "scrape_operations",
  "scraping_templates",
  "source_configs",
  "sources",
  "special_statuses",
  "standardized_tests",
  "subscriptions",
  "system_settings",
  "user_educations",
  "user_experiences",
  "user_languages",
  "user_profiles",
  "user_roles",
  "user_special_statuses",
  "user_target_degrees",
  "user_target_institutions",
  "user_target_majors",
  "user_test_results",
  "users",
] as const;

const EXPECTED_FEATURE3_CHECKS = [
  { table: "opportunity_cleaning_states", name: "chk_ocs_retry_count" },
  { table: "opportunity_cleaning_states", name: "chk_ocs_max_retries" },
  { table: "opportunity_cleaning_states", name: "chk_ocs_fencing_version" },
  { table: "opportunities", name: "chk_opp_funding_amount" },
  { table: "opportunities", name: "chk_opp_funding_currency_code" },
  { table: "cleaning_results", name: "chk_cleaning_results_outcome_opportunity" },
] as const;

const FORBIDDEN_PII_COLUMNS = [
  "email",
  "phone",
  "date_of_birth",
  "first_name",
  "last_name",
  "profile_photo_url",
  "bio",
] as const;

const EXPECTED_VIEW_COLUMNS = [
  "user_id",
  "education_level_id",
  "country_of_residence_id",
  "current_city_id",
  "nationality_id",
  "marital_status_id",
  "gender",
  "is_matchable",
  "matching_version",
  "age_years",
] as const;

function getPgErrorCode(err: unknown): string | undefined {
  if (typeof err === "object" && err !== null && "code" in err) {
    const code = (err as { code?: unknown }).code;
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
}

describe("catalog and migrations integrity (pg_catalog / information_schema)", () => {
  let client: Client;

  beforeAll(async () => {
    const connectionString = getRoleDatabaseUrl("afaq_migrator");
    client = new Client({ connectionString });
    await client.connect();
  });

  afterAll(async () => {
    await client?.end();
  });

  it("installs all 3 required PostgreSQL extensions (citext, vector, pg_trgm)", async () => {
    const res = await client.query<{ extname: string }>(
      `SELECT extname FROM pg_extension WHERE extname = ANY($1::text[])`,
      [EXPECTED_EXTENSIONS],
    );
    const installed = res.rows.map((r) => r.extname).sort();
    expect(installed).toEqual([...EXPECTED_EXTENSIONS].sort());
  });

  it("contains all 63 domain tables and excludes legacy cleaned_opportunities", async () => {
    const res = await client.query<{ table_name: string }>(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_type = 'BASE TABLE'
        AND table_name <> '_prisma_migrations'
      ORDER BY table_name
    `);

    const actualTables = res.rows.map((r) => r.table_name);
    expect(actualTables).toHaveLength(EXPECTED_TABLES.length);
    expect(actualTables).toEqual([...EXPECTED_TABLES]);
    expect(actualTables).not.toContain("cleaned_opportunities");
    expect(actualTables).not.toContain("raw_opportunities");
  });

  it("defines all 6 Feature 3 CHECK constraints in pg_constraint", async () => {
    const res = await client.query<{ table_name: string; conname: string }>(`
      SELECT c.relname AS table_name, con.conname
      FROM pg_constraint con
      JOIN pg_class c ON c.oid = con.conrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND con.contype = 'c'
    `);

    const found = new Set(res.rows.map((r) => `${r.table_name}.${r.conname}`));
    for (const chk of EXPECTED_FEATURE3_CHECKS) {
      expect(found.has(`${chk.table}.${chk.name}`)).toBe(true);
    }
  });

  it("enforces Feature 3 CHECK constraints with PostgreSQL SQLSTATE 23514 on invalid inserts", async () => {
    const sourceId = randomUUID();
    const operationId = randomUUID();
    const rawDetailId = randomUUID();
    const validOppId = randomUUID();

    await client.query("BEGIN");
    try {
      await client.query(
        `INSERT INTO sources (id, url, name, updated_at) VALUES ($1, $2, $3, NOW())`,
        [sourceId, `https://check-test.example.org/${sourceId}`, "Check Test Source"],
      );
      await client.query(
        `INSERT INTO scrape_operations (id, status, triggered_by) VALUES ($1, 'completed', 'test')`,
        [operationId],
      );
      await client.query(
        `INSERT INTO raw_grant_details (id, operation_id, source_id, source_url) VALUES ($1, $2, $3, $4)`,
        [
          rawDetailId,
          operationId,
          sourceId,
          `https://check-test.example.org/grant/${rawDetailId}`,
        ],
      );

      const expectCheckViolation = async (
        savepoint: string,
        sql: string,
        params: unknown[],
      ) => {
        await client.query(`SAVEPOINT ${savepoint}`);
        let caughtCode: string | undefined;
        try {
          await client.query(sql, params);
        } catch (err) {
          caughtCode = getPgErrorCode(err);
        } finally {
          await client.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
        }
        expect(caughtCode).toBe("23514");
      };

      // 1. Negative funding_amount
      await expectCheckViolation(
        "sp_neg_funding",
        `INSERT INTO opportunities (id, raw_grant_detail_id, source_id, source_url, funding_amount, cleaning_status)
         VALUES ($1, $2, $3, 'https://example.org/neg', -1, 'COMPLETE')`,
        [randomUUID(), rawDetailId, sourceId],
      );

      // 2. Lowercase funding_currency_code
      await expectCheckViolation(
        "sp_lower_currency",
        `INSERT INTO opportunities (id, raw_grant_detail_id, source_id, source_url, funding_currency_code, cleaning_status)
         VALUES ($1, $2, $3, 'https://example.org/cur', 'usd', 'COMPLETE')`,
        [randomUUID(), rawDetailId, sourceId],
      );

      // 3. Invalid opportunity_cleaning_states counters
      await expectCheckViolation(
        "sp_neg_retry",
        `INSERT INTO opportunity_cleaning_states (id, raw_grant_detail_id, retry_count)
         VALUES ($1, $2, -1)`,
        [randomUUID(), rawDetailId],
      );

      await expectCheckViolation(
        "sp_zero_max_retries",
        `INSERT INTO opportunity_cleaning_states (id, raw_grant_detail_id, max_retries)
         VALUES ($1, $2, 0)`,
        [randomUUID(), rawDetailId],
      );

      await expectCheckViolation(
        "sp_neg_fencing",
        `INSERT INTO opportunity_cleaning_states (id, raw_grant_detail_id, fencing_version)
         VALUES ($1, $2, -1)`,
        [randomUUID(), rawDetailId],
      );

      // Insert a valid opportunity to test cleaning_results outcome constraint
      await client.query(
        `INSERT INTO opportunities (id, raw_grant_detail_id, source_id, source_url, funding_amount, funding_currency_code, cleaning_status)
         VALUES ($1, $2, $3, 'https://example.org/valid', 1000.00, 'USD', 'COMPLETE')`,
        [validOppId, rawDetailId, sourceId],
      );

      // 4. cleaning_results with outcome = 'FAILURE' and non-null completed_opportunity_id
      await expectCheckViolation(
        "sp_failure_with_opp",
        `INSERT INTO cleaning_results (id, raw_grant_detail_id, completed_opportunity_id, outcome, completed_at)
         VALUES ($1, $2, $3, 'FAILURE', NOW())`,
        [randomUUID(), rawDetailId, validOppId],
      );

      // 5. cleaning_results with outcome = 'COMPLETE' and null completed_opportunity_id
      await expectCheckViolation(
        "sp_complete_without_opp",
        `INSERT INTO cleaning_results (id, raw_grant_detail_id, completed_opportunity_id, outcome, completed_at)
         VALUES ($1, $2, NULL, 'COMPLETE', NOW())`,
        [randomUUID(), rawDetailId],
      );
    } finally {
      await client.query("ROLLBACK");
    }
  });

  it("defines all 7 custom partial, GIN trigram, and HNSW indexes with exact methods and predicates", async () => {
    const res = await client.query<{
      indexname: string;
      tablename: string;
      method: string;
      is_unique: boolean;
      predicate: string | null;
      indexdef: string;
    }>(`
      SELECT
        i.relname AS indexname,
        t.relname AS tablename,
        am.amname AS method,
        ix.indisunique AS is_unique,
        pg_get_expr(ix.indpred, ix.indrelid) AS predicate,
        pg_get_indexdef(ix.indexrelid) AS indexdef
      FROM pg_index ix
      JOIN pg_class i ON i.oid = ix.indexrelid
      JOIN pg_class t ON t.oid = ix.indrelid
      JOIN pg_am am ON am.oid = i.relam
      JOIN pg_namespace n ON n.oid = t.relnamespace
      WHERE n.nspname = 'public'
        AND i.relname = ANY($1::text[])
    `, [
      [
        "idx_ocs_claim_eligible",
        "idx_so_completed_reconciliation",
        "idx_opp_group_id",
        "idx_opp_content_hash",
        "idx_opp_title_trgm",
        "idx_opp_desc_trgm",
        "idx_ai_message_embeddings_hnsw",
      ],
    ]);

    const byName = new Map(res.rows.map((r) => [r.indexname, r]));
    expect(byName.size).toBe(7);

    const claimEligible = byName.get("idx_ocs_claim_eligible")!;
    expect(claimEligible.tablename).toBe("opportunity_cleaning_states");
    expect(claimEligible.method).toBe("btree");
    expect(claimEligible.predicate).toContain("PENDING");
    expect(claimEligible.predicate).toContain("PROCESSING");

    const reconciliation = byName.get("idx_so_completed_reconciliation")!;
    expect(reconciliation.tablename).toBe("scrape_operations");
    expect(reconciliation.method).toBe("btree");
    expect(reconciliation.predicate).toContain("completed");
    expect(reconciliation.predicate).toContain("partial");

    const groupId = byName.get("idx_opp_group_id")!;
    expect(groupId.tablename).toBe("opportunities");
    expect(groupId.method).toBe("btree");
    expect(groupId.predicate).toMatch(/opportunity_group_id IS NOT NULL/i);

    const contentHash = byName.get("idx_opp_content_hash")!;
    expect(contentHash.tablename).toBe("opportunities");
    expect(contentHash.method).toBe("btree");
    expect(contentHash.is_unique).toBe(false);
    expect(contentHash.predicate).toMatch(/content_hash IS NOT NULL/i);

    const titleTrgm = byName.get("idx_opp_title_trgm")!;
    expect(titleTrgm.tablename).toBe("opportunities");
    expect(titleTrgm.method).toBe("gin");
    expect(titleTrgm.indexdef).toContain("gin_trgm_ops");

    const descTrgm = byName.get("idx_opp_desc_trgm")!;
    expect(descTrgm.tablename).toBe("opportunities");
    expect(descTrgm.method).toBe("gin");
    expect(descTrgm.indexdef).toContain("gin_trgm_ops");

    const hnsw = byName.get("idx_ai_message_embeddings_hnsw")!;
    expect(hnsw.tablename).toBe("ai_message_embeddings");
    expect(hnsw.method).toBe("hnsw");
    expect(hnsw.indexdef).toContain("vector_cosine_ops");
  });

  it("defines all 3 opportunities performance-parity indexes in pg_indexes", async () => {
    const res = await client.query<{
      indexname: string;
      tablename: string;
      indexdef: string;
    }>(
      `
      SELECT indexname, tablename, indexdef
      FROM pg_indexes
      WHERE schemaname = 'public'
        AND tablename = 'opportunities'
        AND indexname = ANY($1::text[])
    `,
      [["idx_opp_pub_created_at", "idx_opp_is_remote", "idx_opp_type_id"]],
    );

    const byName = new Map(res.rows.map((r) => [r.indexname, r]));
    expect(byName.size).toBe(3);

    expect(byName.get("idx_opp_pub_created_at")!.indexdef).toMatch(
      /publication_status,\s*created_at DESC/i,
    );
    expect(byName.get("idx_opp_is_remote")!.indexdef).toMatch(/\bis_remote\b/);
    expect(byName.get("idx_opp_type_id")!.indexdef).toMatch(
      /\bopportunity_type_id\b/,
    );
  });

  it("defines all 5 opportunity_* junction reverse indexes in pg_indexes", async () => {
    const expected = [
      { indexname: "idx_opp_countries_country_id", tablename: "opportunity_countries", col: "country_id" },
      { indexname: "idx_opp_cities_city_id", tablename: "opportunity_cities", col: "city_id" },
      { indexname: "idx_opp_edu_levels_level_id", tablename: "opportunity_education_levels", col: "education_level_id" },
      { indexname: "idx_opp_majors_major_id", tablename: "opportunity_majors", col: "major_id" },
      { indexname: "idx_opp_special_statuses_status_id", tablename: "opportunity_special_statuses", col: "special_status_id" },
    ];

    const res = await client.query<{
      indexname: string;
      tablename: string;
      indexdef: string;
    }>(
      `
      SELECT indexname, tablename, indexdef
      FROM pg_indexes
      WHERE schemaname = 'public'
        AND indexname = ANY($1::text[])
    `,
      [expected.map((e) => e.indexname)],
    );

    const byName = new Map(res.rows.map((r) => [r.indexname, r]));
    expect(byName.size).toBe(5);

    for (const item of expected) {
      const row = byName.get(item.indexname)!;
      expect(row.tablename).toBe(item.tablename);
      expect(row.indexdef).toContain(`(${item.col})`);
    }
  });

  it("exposes v_user_profiles_matching view with ZERO PII columns", async () => {
    const viewRes = await client.query<{ table_name: string }>(`
      SELECT table_name
      FROM information_schema.views
      WHERE table_schema = 'public'
        AND table_name = 'v_user_profiles_matching'
    `);
    expect(viewRes.rows).toHaveLength(1);

    const colRes = await client.query<{ column_name: string }>(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'v_user_profiles_matching'
      ORDER BY ordinal_position
    `);

    const columns = colRes.rows.map((r) => r.column_name);
    expect(columns).toEqual([...EXPECTED_VIEW_COLUMNS]);

    for (const piiCol of FORBIDDEN_PII_COLUMNS) {
      expect(columns).not.toContain(piiCol);
    }
  });

  it("enforces matching prep CHECK constraints and computes age_years in v_user_profiles_matching", async () => {
    const userId = randomUUID();
    const sourceId = randomUUID();
    const opId = randomUUID();
    const rawId = randomUUID();
    const oppId = randomUUID();

    try {
      await client.query(
        `INSERT INTO users (id, email, first_name, last_name, is_active)
         VALUES ($1, $2, 'Age', 'Check', true)`,
        [userId, `age-view-${userId}@example.test`],
      );
      await client.query(
        `INSERT INTO user_profiles (user_id, date_of_birth, is_matchable)
         VALUES ($1, '2000-01-01', true)`,
        [userId],
      );

      const viewRow = await client.query<{ age_years: number | null }>(
        `SELECT age_years FROM v_user_profiles_matching WHERE user_id = $1`,
        [userId],
      );
      expect(viewRow.rows).toHaveLength(1);
      expect(viewRow.rows[0].age_years).toBeGreaterThanOrEqual(25);

      await client.query(
        `INSERT INTO sources (id, name, domain, base_url, updated_at)
         VALUES ($1, 'Check Source', $2, 'https://check.example.test', NOW())`,
        [sourceId, `check-${sourceId}.example.test`],
      );
      await client.query(
        `INSERT INTO scrape_operations (id, source_id, status)
         VALUES ($1, $2, 'completed')`,
        [opId, sourceId],
      );
      await client.query(
        `INSERT INTO raw_grant_details (id, source_id, operation_id, source_url, raw_payload)
         VALUES ($1, $2, $3, 'https://check.example.test/g/1', '{"schema_version":"1.1"}'::jsonb)`,
        [rawId, sourceId, opId],
      );

      // Reject incomplete GPA triplet (normalized missing)
      let errCode: string | undefined;
      try {
        await client.query(
          `INSERT INTO opportunities (id, raw_grant_detail_id, source_id, source_url, title, cleaning_status, min_gpa_raw, min_gpa_scale, updated_at)
           VALUES ($1, $2, $3, 'https://check.example.test/g/1', 'Bad GPA', 'COMPLETE', 3.50, 'OUT_OF_4', NOW())`,
          [oppId, rawId, sourceId],
        );
      } catch (e) {
        errCode = getPgErrorCode(e);
      }
      expect(errCode).toBe("23514");

      // Reject out-of-scale GPA (90 on OUT_OF_4)
      errCode = undefined;
      try {
        await client.query(
          `INSERT INTO opportunities (id, raw_grant_detail_id, source_id, source_url, title, cleaning_status, min_gpa_raw, min_gpa_scale, min_gpa_normalized, updated_at)
           VALUES ($1, $2, $3, 'https://check.example.test/g/1', 'Out of Scale', 'COMPLETE', 90.00, 'OUT_OF_4', 90.00, NOW())`,
          [oppId, rawId, sourceId],
        );
      } catch (e) {
        errCode = getPgErrorCode(e);
      }
      expect(errCode).toBe("23514");

      // Reject inverted age bounds (min_age > max_age)
      errCode = undefined;
      try {
        await client.query(
          `INSERT INTO opportunities (id, raw_grant_detail_id, source_id, source_url, title, cleaning_status, min_age, max_age, updated_at)
           VALUES ($1, $2, $3, 'https://check.example.test/g/1', 'Bad Age', 'COMPLETE', 30, 20, NOW())`,
          [oppId, rawId, sourceId],
        );
      } catch (e) {
        errCode = getPgErrorCode(e);
      }
      expect(errCode).toBe("23514");

      // Accept valid GPA triplet and age bounds
      await client.query(
        `INSERT INTO opportunities (id, raw_grant_detail_id, source_id, source_url, title, cleaning_status, min_gpa_raw, min_gpa_scale, min_gpa_normalized, min_age, max_age, updated_at)
         VALUES ($1, $2, $3, 'https://check.example.test/g/1', 'Valid Opp', 'COMPLETE', 3.50, 'OUT_OF_4', 87.50, 18, 30, NOW())`,
        [oppId, rawId, sourceId],
      );

      // Reject out-of-range stage1_score on match_scores
      errCode = undefined;
      try {
        await client.query(
          `INSERT INTO match_scores (id, user_id, opportunity_id, score_pct, stage1_score, updated_at)
           VALUES ($1, $2, $3, 80, 105.0, NOW())`,
          [randomUUID(), userId, oppId],
        );
      } catch (e) {
        errCode = getPgErrorCode(e);
      }
      expect(errCode).toBe("23514");
    } finally {
      await client.query(`DELETE FROM match_scores WHERE user_id = $1`, [userId]).catch(() => {});
      await client.query(`DELETE FROM opportunities WHERE id = $1`, [oppId]).catch(() => {});
      await client.query(`DELETE FROM raw_grant_details WHERE id = $1`, [rawId]).catch(() => {});
      await client.query(`DELETE FROM scrape_operations WHERE id = $1`, [opId]).catch(() => {});
      await client.query(`DELETE FROM sources WHERE id = $1`, [sourceId]).catch(() => {});
      await client.query(`DELETE FROM users WHERE id = $1`, [userId]).catch(() => {});
    }
  });
});
