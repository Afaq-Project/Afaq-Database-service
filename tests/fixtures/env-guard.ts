export const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export type DatabaseRole = "afaq_migrator" | "afaq_backend_app" | "afaq_ai_app";

const ROLE_ENV_VARS: Record<DatabaseRole, string> = {
  afaq_migrator: "MIGRATOR_DATABASE_URL",
  afaq_backend_app: "BACKEND_DATABASE_URL",
  afaq_ai_app: "AI_DATABASE_URL",
};

/**
 * Fail-closed guard verifying a PostgreSQL connection URL targets a loopback
 * host (`localhost`, `127.0.0.1`, `::1`) and a database name ending in `_test`.
 * Throws `ERR_DB_ENV_UNSAFE` before any connection is opened.
 */
export function assertSafeTestDatabaseUrl(
  url: string | undefined,
  label = "DATABASE_URL",
): string {
  if (!url || url.trim().length === 0) {
    throw new Error(`ERR_DB_ENV_UNSAFE: ${label} is missing or empty.`);
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`ERR_DB_ENV_UNSAFE: ${label} is not a valid URL.`);
  }

  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error(
      `ERR_DB_ENV_UNSAFE: ${label} has unsupported protocol "${parsed.protocol}".`,
    );
  }

  const host = parsed.hostname.toLowerCase();
  if (!LOOPBACK_HOSTS.has(host)) {
    throw new Error(
      `ERR_DB_ENV_UNSAFE: ${label} host "${parsed.hostname}" is not a loopback address (localhost, 127.0.0.1, ::1).`,
    );
  }

  const dbName = parsed.pathname.replace(/^\/+/, "");
  if (!dbName || dbName === "_test" || !dbName.endsWith("_test")) {
    throw new Error(
      `ERR_DB_ENV_UNSAFE: ${label} database name "${dbName}" must end with "_test".`,
    );
  }

  return url;
}

/**
 * Resolves and validates a role-specific test database URL from environment
 * variables (`MIGRATOR_DATABASE_URL`, `BACKEND_DATABASE_URL`, `AI_DATABASE_URL`).
 * For `afaq_migrator`, falls back to `DATABASE_URL` when `MIGRATOR_DATABASE_URL` is unset.
 */
export function getRoleDatabaseUrl(
  role: DatabaseRole,
  env: NodeJS.ProcessEnv = process.env,
): string {
  const envVar = ROLE_ENV_VARS[role];
  const rawUrl =
    role === "afaq_migrator"
      ? env[envVar] ?? env.DATABASE_URL
      : env[envVar];

  const label =
    role === "afaq_migrator" && !env[envVar] ? "DATABASE_URL" : envVar;

  return assertSafeTestDatabaseUrl(rawUrl, label);
}

/**
 * Resolves and validates all three least-privilege role URLs at once.
 */
export function getRoleDatabaseUrls(
  env: NodeJS.ProcessEnv = process.env,
): Record<DatabaseRole, string> {
  return {
    afaq_migrator: getRoleDatabaseUrl("afaq_migrator", env),
    afaq_backend_app: getRoleDatabaseUrl("afaq_backend_app", env),
    afaq_ai_app: getRoleDatabaseUrl("afaq_ai_app", env),
  };
}
