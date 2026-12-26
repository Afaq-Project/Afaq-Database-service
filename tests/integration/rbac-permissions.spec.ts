import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getRoleDatabaseUrls } from "../fixtures/env-guard.js";

function getPgErrorCode(err: unknown): string | undefined {
  if (typeof err === "object" && err !== null && "code" in err) {
    const code = (err as { code?: unknown }).code;
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
}

async function expectPermissionDenied(
  client: Client,
  sql: string,
  params: unknown[] = [],
): Promise<void> {
  let caughtCode: string | undefined;
  try {
    await client.query(sql, params);
  } catch (err) {
    caughtCode = getPgErrorCode(err);
  }
  expect(caughtCode, `Expected 42501 permission denied for: ${sql}`).toBe(
    "42501",
  );
}

describe("least-privilege RBAC enforcement (ADR 0003)", () => {
  let migratorClient: Client;
  let backendClient: Client;
  let aiClient: Client;

  // Seeded fixture IDs owned by migrator for cross-role FK / api_keys tests
  const seededUserId = randomUUID();
  const seededApiKeyId = randomUUID();

  beforeAll(async () => {
    const urls = getRoleDatabaseUrls();
    migratorClient = new Client({ connectionString: urls.afaq_migrator });
    backendClient = new Client({ connectionString: urls.afaq_backend_app });
    aiClient = new Client({ connectionString: urls.afaq_ai_app });

    await Promise.all([
      migratorClient.connect(),
      backendClient.connect(),
      aiClient.connect(),
    ]);

    await migratorClient.query(
      `INSERT INTO users (id, email, first_name, last_name, is_active)
       VALUES ($1, $2, 'RBAC', 'Fixture', true)`,
      [seededUserId, `rbac-fixture-${seededUserId}@example.test`],
    );
    await migratorClient.query(
      `INSERT INTO api_keys (id, key, name, is_active)
       VALUES ($1, $2, 'rbac-test-key', true)`,
      [seededApiKeyId, `rbac_key_${seededApiKeyId}`],
    );
  });

  afterAll(async () => {
    try {
      await migratorClient.query(`DELETE FROM match_scores WHERE user_id = $1`, [
        seededUserId,
      ]);
      await migratorClient.query(`DELETE FROM users WHERE id = $1`, [
        seededUserId,
      ]);
      await migratorClient.query(`DELETE FROM api_keys WHERE id = $1`, [
        seededApiKeyId,
      ]);
    } finally {
      await Promise.all([
        aiClient?.end(),
        backendClient?.end(),
        migratorClient?.end(),
      ]);
    }
  });

  it("enforces explicit non-negative connection limits for all 3 roles (SEC-LOW-7)", async () => {
    const res = await migratorClient.query<{ rolname: string; rolconnlimit: number }>(
      `
      SELECT rolname, rolconnlimit
      FROM pg_roles
      WHERE rolname = ANY($1::text[])
      ORDER BY rolname
    `,
      [["afaq_ai_app", "afaq_backend_app", "afaq_migrator"]],
    );

    expect(res.rows).toEqual([
      { rolname: "afaq_ai_app", rolconnlimit: 20 },
      { rolname: "afaq_backend_app", rolconnlimit: 40 },
      { rolname: "afaq_migrator", rolconnlimit: 10 },
    ]);
  });

  describe("afaq_backend_app", () => {
    it("allows SELECT on opportunities, match_scores, and countries", async () => {
      await expect(
        backendClient.query(`SELECT id FROM opportunities LIMIT 1`),
      ).resolves.toBeDefined();
      await expect(
        backendClient.query(`SELECT id FROM match_scores LIMIT 1`),
      ).resolves.toBeDefined();
      await expect(
        backendClient.query(`SELECT id FROM countries LIMIT 1`),
      ).resolves.toBeDefined();
    });

    it("allows INSERT and DELETE on users and system_settings", async () => {
      const tempUserId = randomUUID();
      const tempSettingKey = `rbac_backend_test_${randomUUID().slice(0, 8)}`;

      try {
        await backendClient.query(
          `INSERT INTO users (id, email, first_name, last_name)
           VALUES ($1, $2, 'Backend', 'Test')`,
          [tempUserId, `backend-${tempUserId}@example.test`],
        );
        const delUser = await backendClient.query(
          `DELETE FROM users WHERE id = $1`,
          [tempUserId],
        );
        expect(delUser.rowCount).toBe(1);

        await backendClient.query(
          `INSERT INTO system_settings (key, value, description, updated_at)
           VALUES ($1, '"ok"'::jsonb, 'rbac test', NOW())`,
          [tempSettingKey],
        );
        const delSetting = await backendClient.query(
          `DELETE FROM system_settings WHERE key = $1`,
          [tempSettingKey],
        );
        expect(delSetting.rowCount).toBe(1);
      } finally {
        await backendClient
          .query(`DELETE FROM users WHERE id = $1`, [tempUserId])
          .catch(() => {});
        await backendClient
          .query(`DELETE FROM system_settings WHERE key = $1`, [tempSettingKey])
          .catch(() => {});
      }
    });

    it("allows INSERT, UPDATE, and DELETE on notification_types", async () => {
      const tempTypeId = randomUUID();
      const tempCode = `rbac_nt_${randomUUID().slice(0, 8)}`;

      try {
        await backendClient.query(
          `INSERT INTO notification_types (id, code, name_en, name_ar, is_active, sort_order)
           VALUES ($1, $2, 'RBAC Notification Type', 'نوع إشعار اختباري', true, 999)`,
          [tempTypeId, tempCode],
        );

        const updType = await backendClient.query(
          `UPDATE notification_types SET name_en = 'RBAC Notification Type Updated' WHERE id = $1`,
          [tempTypeId],
        );
        expect(updType.rowCount).toBe(1);

        const delType = await backendClient.query(
          `DELETE FROM notification_types WHERE id = $1`,
          [tempTypeId],
        );
        expect(delType.rowCount).toBe(1);
      } finally {
        await backendClient
          .query(`DELETE FROM notification_types WHERE id = $1`, [tempTypeId])
          .catch(() => {});
      }
    });

    it("denies SELECT on AI/scraping tables and api_keys with 42501", async () => {
      const forbiddenTables = [
        "sources",
        "raw_grant_details",
        "opportunity_cleaning_states",
        "cleaning_results",
        "api_keys",
      ];

      for (const table of forbiddenTables) {
        await expectPermissionDenied(
          backendClient,
          `SELECT 1 FROM "${table}" LIMIT 1`,
        );
      }
    });

    it("denies DDL (CREATE TABLE) with 42501", async () => {
      await expectPermissionDenied(
        backendClient,
        `CREATE TABLE public.rbac_backend_illegal_ddl (id INT)`,
      );
    });
  });

  describe("afaq_ai_app", () => {
    it("allows SELECT on v_user_profiles_matching, countries, and system_settings", async () => {
      await expect(
        aiClient.query(`SELECT user_id, is_matchable FROM v_user_profiles_matching LIMIT 1`),
      ).resolves.toBeDefined();
      await expect(
        aiClient.query(`SELECT id FROM countries LIMIT 1`),
      ).resolves.toBeDefined();
      await expect(
        aiClient.query(`SELECT key, value FROM system_settings LIMIT 1`),
      ).resolves.toBeDefined();
    });

    it("allows INSERT, UPDATE, and DELETE on scraping, Feature 3, and match_scores tables", async () => {
      const sourceId = randomUUID();
      const opId = randomUUID();
      const rawId = randomUUID();
      const stateId = randomUUID();
      const oppId = randomUUID();
      const resultId = randomUUID();
      const scoreId = randomUUID();

      try {
        // INSERT chain
        await aiClient.query(
          `INSERT INTO sources (id, url, name, updated_at) VALUES ($1, $2, 'AI RBAC Source', NOW())`,
          [sourceId, `https://ai-rbac.example.test/${sourceId}`],
        );
        await aiClient.query(
          `INSERT INTO scrape_operations (id, status, triggered_by) VALUES ($1, 'running', 'rbac_test')`,
          [opId],
        );
        await aiClient.query(
          `INSERT INTO raw_grant_details (id, operation_id, source_id, source_url) VALUES ($1, $2, $3, $4)`,
          [rawId, opId, sourceId, `https://ai-rbac.example.test/grant/${rawId}`],
        );
        await aiClient.query(
          `INSERT INTO opportunity_cleaning_states (id, raw_grant_detail_id, processing_status) VALUES ($1, $2, 'PENDING')`,
          [stateId, rawId],
        );
        await aiClient.query(
          `INSERT INTO opportunities (id, raw_grant_detail_id, source_id, source_url, title, cleaning_status)
           VALUES ($1, $2, $3, $4, 'AI RBAC Opp', 'COMPLETE')`,
          [oppId, rawId, sourceId, `https://ai-rbac.example.test/opp/${oppId}`],
        );
        await aiClient.query(
          `INSERT INTO cleaning_results (id, raw_grant_detail_id, completed_opportunity_id, outcome, completed_at)
           VALUES ($1, $2, $3, 'COMPLETE', NOW())`,
          [resultId, rawId, oppId],
        );
        await aiClient.query(
          `INSERT INTO match_scores (id, user_id, opportunity_id, score_pct, updated_at)
           VALUES ($1, $2, $3, 88, NOW())`,
          [scoreId, seededUserId, oppId],
        );

        // UPDATE checks
        await aiClient.query(
          `UPDATE sources SET name = 'AI RBAC Source Updated', updated_at = NOW() WHERE id = $1`,
          [sourceId],
        );
        await aiClient.query(
          `UPDATE scrape_operations SET status = 'completed', completed_at = NOW() WHERE id = $1`,
          [opId],
        );
        await aiClient.query(
          `UPDATE raw_grant_details SET status = 'cleaned' WHERE id = $1`,
          [rawId],
        );
        await aiClient.query(
          `UPDATE opportunity_cleaning_states SET processing_status = 'COMPLETED', updated_at = NOW() WHERE id = $1`,
          [stateId],
        );
        await aiClient.query(
          `UPDATE opportunities SET title = 'AI RBAC Opp Updated', updated_at = NOW() WHERE id = $1`,
          [oppId],
        );
        await aiClient.query(
          `UPDATE cleaning_results SET input_contract_version = 'v1' WHERE id = $1`,
          [resultId],
        );
        await aiClient.query(
          `UPDATE match_scores SET score_pct = 92, updated_at = NOW() WHERE id = $1`,
          [scoreId],
        );

        // DELETE chain (respecting ON DELETE RESTRICT provenance FKs)
        expect(
          (await aiClient.query(`DELETE FROM match_scores WHERE id = $1`, [scoreId]))
            .rowCount,
        ).toBe(1);
        expect(
          (await aiClient.query(`DELETE FROM cleaning_results WHERE id = $1`, [resultId]))
            .rowCount,
        ).toBe(1);
        expect(
          (
            await aiClient.query(
              `DELETE FROM opportunity_cleaning_states WHERE id = $1`,
              [stateId],
            )
          ).rowCount,
        ).toBe(1);
        expect(
          (await aiClient.query(`DELETE FROM opportunities WHERE id = $1`, [oppId]))
            .rowCount,
        ).toBe(1);
        expect(
          (await aiClient.query(`DELETE FROM raw_grant_details WHERE id = $1`, [rawId]))
            .rowCount,
        ).toBe(1);
        expect(
          (await aiClient.query(`DELETE FROM scrape_operations WHERE id = $1`, [opId]))
            .rowCount,
        ).toBe(1);
        expect(
          (await aiClient.query(`DELETE FROM sources WHERE id = $1`, [sourceId]))
            .rowCount,
        ).toBe(1);
      } finally {
        await aiClient.query(`DELETE FROM match_scores WHERE id = $1`, [scoreId]).catch(() => {});
        await aiClient.query(`DELETE FROM cleaning_results WHERE id = $1`, [resultId]).catch(() => {});
        await aiClient.query(`DELETE FROM opportunity_cleaning_states WHERE id = $1`, [stateId]).catch(() => {});
        await aiClient.query(`DELETE FROM opportunities WHERE id = $1`, [oppId]).catch(() => {});
        await aiClient.query(`DELETE FROM raw_grant_details WHERE id = $1`, [rawId]).catch(() => {});
        await aiClient.query(`DELETE FROM scrape_operations WHERE id = $1`, [opId]).catch(() => {});
        await aiClient.query(`DELETE FROM sources WHERE id = $1`, [sourceId]).catch(() => {});
      }
    });

    it("allows SELECT and UPDATE(last_used_at) on api_keys, but denies UPDATE(key) with 42501", async () => {
      const sel = await aiClient.query<{ id: string }>(
        `SELECT id, name, is_active FROM api_keys WHERE id = $1`,
        [seededApiKeyId],
      );
      expect(sel.rows).toHaveLength(1);

      const upd = await aiClient.query(
        `UPDATE api_keys SET last_used_at = NOW() WHERE id = $1`,
        [seededApiKeyId],
      );
      expect(upd.rowCount).toBe(1);

      await expectPermissionDenied(
        aiClient,
        `UPDATE api_keys SET key = 'tampered' WHERE id = $1`,
        [seededApiKeyId],
      );
    });

    it("allows SELECT and UPDATE(embedding) on user_experiences, but denies UPDATE(title), INSERT, and DELETE with 42501", async () => {
      const expId = randomUUID();
      try {
        await migratorClient.query(
          `INSERT INTO user_profiles (user_id, is_matchable)
           VALUES ($1, true)
           ON CONFLICT (user_id) DO NOTHING`,
          [seededUserId],
        );
        await migratorClient.query(
          `INSERT INTO user_experiences (id, user_id, title, organization, start_date)
           VALUES ($1, $2, 'Research Assistant', 'Afaq Lab', '2024-01-01')`,
          [expId, seededUserId],
        );

        const sel = await aiClient.query<{ id: string }>(
          `SELECT id, title, embedding FROM user_experiences WHERE id = $1`,
          [expId],
        );
        expect(sel.rows).toHaveLength(1);

        const upd = await aiClient.query(
          `UPDATE user_experiences
           SET embedding = ('[' || repeat('0,', 383) || '0]')::halfvec(384)
           WHERE id = $1`,
          [expId],
        );
        expect(upd.rowCount).toBe(1);

        await expectPermissionDenied(
          aiClient,
          `UPDATE user_experiences SET title = 'Tampered' WHERE id = $1`,
          [expId],
        );
        await expectPermissionDenied(
          aiClient,
          `INSERT INTO user_experiences (id, user_id, title, organization, start_date)
           VALUES ($1, $2, 'Injected', 'Bad Org', '2024-01-01')`,
          [randomUUID(), seededUserId],
        );
        await expectPermissionDenied(
          aiClient,
          `DELETE FROM user_experiences WHERE id = $1`,
          [expId],
        );
      } finally {
        await migratorClient.query(`DELETE FROM user_experiences WHERE id = $1`, [expId]).catch(() => {});
        await migratorClient.query(`DELETE FROM user_profiles WHERE user_id = $1`, [seededUserId]).catch(() => {});
      }
    });

    it("denies SELECT on PII, auth, billing, document, and saved_opportunities tables with 42501", async () => {
      const forbiddenTables = [
        "users",
        "user_profiles",
        "oauth_identities",
        "ai_configs",
        "payments",
        "subscriptions",
        "documents",
        "saved_opportunities",
      ];

      for (const table of forbiddenTables) {
        await expectPermissionDenied(
          aiClient,
          `SELECT 1 FROM "${table}" LIMIT 1`,
        );
      }
    });

    it("denies DDL (CREATE TABLE) with 42501", async () => {
      await expectPermissionDenied(
        aiClient,
        `CREATE TABLE public.rbac_ai_illegal_ddl (id INT)`,
      );
    });
  });
});
