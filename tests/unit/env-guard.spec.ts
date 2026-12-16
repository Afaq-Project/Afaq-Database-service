import { describe, expect, it } from "vitest";
import { assertSafeTestDatabaseUrl as assertSeedEnvGuard } from "../../prisma/seeds/seed-dev-fixtures.js";
import {
  assertSafeTestDatabaseUrl as assertTestEnvGuard,
  getRoleDatabaseUrl,
  getRoleDatabaseUrls,
} from "../fixtures/env-guard.js";

const VALID_URLS = [
  "postgresql://user:pass@127.0.0.1:5432/afaq_test",
  "postgres://user:pass@localhost:5432/afaq_test",
  "postgresql://user:pass@[::1]:5432/afaq_integration_test",
  "postgresql://afaq_migrator:secret@127.0.0.1:5432/afaq_test?schema=public",
];

const UNSAFE_REMOTE_URLS = [
  "postgresql://user:pass@db.prod.afaq.io:5432/afaq_test",
  "postgresql://user:pass@10.0.0.15:5432/afaq_test",
  "postgresql://user:pass@192.168.1.20:5432/afaq_test",
  "postgresql://user:pass@rds.amazonaws.com:5432/afaq_test",
];

const UNSAFE_DB_NAME_URLS = [
  "postgresql://user:pass@127.0.0.1:5432/afaq",
  "postgresql://user:pass@127.0.0.1:5432/afaq_prod",
  "postgresql://user:pass@localhost:5432/afaq_staging",
  "postgresql://user:pass@127.0.0.1:5432/_test",
  "postgresql://user:pass@127.0.0.1:5432/",
];

const MALFORMED_OR_UNSUPPORTED_URLS = [
  undefined,
  "",
  "   ",
  "not-a-valid-url",
  "mysql://user:pass@127.0.0.1:3306/afaq_test",
  "http://127.0.0.1:5432/afaq_test",
];

describe("env-guard (fail-closed *_test & loopback enforcement)", () => {
  describe.each([
    { name: "prisma/seeds/seed-dev-fixtures.ts", guard: assertSeedEnvGuard },
    { name: "tests/fixtures/env-guard.ts", guard: assertTestEnvGuard },
  ])("$name", ({ guard }) => {
    it.each(VALID_URLS)("accepts safe loopback *_test URL: %s", (url) => {
      expect(() => guard(url)).not.toThrow();
    });

    it.each(UNSAFE_REMOTE_URLS)(
      "rejects remote host with ERR_DB_ENV_UNSAFE: %s",
      (url) => {
        expect(() => guard(url)).toThrow(/ERR_DB_ENV_UNSAFE/);
      },
    );

    it.each(UNSAFE_DB_NAME_URLS)(
      "rejects non-_test database name with ERR_DB_ENV_UNSAFE: %s",
      (url) => {
        expect(() => guard(url)).toThrow(/ERR_DB_ENV_UNSAFE/);
      },
    );

    it.each(MALFORMED_OR_UNSUPPORTED_URLS)(
      "rejects missing/malformed/non-postgres URL with ERR_DB_ENV_UNSAFE: %s",
      (url) => {
        expect(() => guard(url)).toThrow(/ERR_DB_ENV_UNSAFE/);
      },
    );
  });

  describe("role URL resolution helpers (tests/fixtures/env-guard.ts)", () => {
    it("resolves and validates all role URLs from env vars", () => {
      const env: NodeJS.ProcessEnv = {
        MIGRATOR_DATABASE_URL:
          "postgresql://afaq_migrator:pw@127.0.0.1:5432/afaq_test",
        BACKEND_DATABASE_URL:
          "postgresql://afaq_backend_app:pw@127.0.0.1:5432/afaq_test",
        AI_DATABASE_URL:
          "postgresql://afaq_ai_app:pw@127.0.0.1:5432/afaq_test",
      };

      const urls = getRoleDatabaseUrls(env);
      expect(urls.afaq_migrator).toBe(env.MIGRATOR_DATABASE_URL);
      expect(urls.afaq_backend_app).toBe(env.BACKEND_DATABASE_URL);
      expect(urls.afaq_ai_app).toBe(env.AI_DATABASE_URL);
    });

    it("falls back to DATABASE_URL for afaq_migrator when MIGRATOR_DATABASE_URL is unset", () => {
      const env: NodeJS.ProcessEnv = {
        DATABASE_URL: "postgresql://postgres:pw@127.0.0.1:5432/afaq_test",
      };
      expect(getRoleDatabaseUrl("afaq_migrator", env)).toBe(env.DATABASE_URL);
    });

    it("rejects missing or unsafe role URLs with ERR_DB_ENV_UNSAFE", () => {
      expect(() =>
        getRoleDatabaseUrl("afaq_backend_app", {
          BACKEND_DATABASE_URL:
            "postgresql://afaq_backend_app:pw@prod.internal:5432/afaq_test",
        }),
      ).toThrow(/ERR_DB_ENV_UNSAFE/);

      expect(() =>
        getRoleDatabaseUrl("afaq_ai_app", {
          AI_DATABASE_URL:
            "postgresql://afaq_ai_app:pw@127.0.0.1:5432/afaq_production",
        }),
      ).toThrow(/ERR_DB_ENV_UNSAFE/);

      expect(() => getRoleDatabaseUrl("afaq_ai_app", {})).toThrow(
        /ERR_DB_ENV_UNSAFE/,
      );
    });
  });
});
