import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

/**
 * Fail-closed guard ensuring dev/test fixture seeding can only target a
 * loopback PostgreSQL instance whose database name ends with `_test`.
 * Throws `ERR_DB_ENV_UNSAFE` before any database connection is opened.
 */
export function assertSafeTestDatabaseUrl(url: string | undefined): void {
  if (!url || url.trim().length === 0) {
    throw new Error(
      "ERR_DB_ENV_UNSAFE: DATABASE_URL is missing or empty.",
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(
      "ERR_DB_ENV_UNSAFE: DATABASE_URL is not a valid URL.",
    );
  }

  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error(
      `ERR_DB_ENV_UNSAFE: Unsupported database protocol "${parsed.protocol}".`,
    );
  }

  const host = parsed.hostname.toLowerCase();
  if (!LOOPBACK_HOSTS.has(host)) {
    throw new Error(
      `ERR_DB_ENV_UNSAFE: Host "${parsed.hostname}" is not a loopback address (localhost, 127.0.0.1, ::1).`,
    );
  }

  const dbName = parsed.pathname.replace(/^\/+/, "");
  if (!dbName || dbName === "_test" || !dbName.endsWith("_test")) {
    throw new Error(
      `ERR_DB_ENV_UNSAFE: Database name "${dbName}" must end with "_test".`,
    );
  }
}

// Pre-computed dev-only placeholder hash (never used in production)
const DEV_ONLY_PASSWORD_HASH =
  "$2b$12$devonlyplaceholderhash00000000000000000000000000000000";

const DEV_TEST_USERS = [
  {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-000000000001",
    email: "admin@levora.app",
    firstName: "System",
    lastName: "Admin",
    roleId: 3,
    isMatchable: false,
    completionPct: 0,
  },
  {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-000000000002",
    email: "user1@levora.app",
    firstName: "Alice",
    lastName: "Smith",
    roleId: 1,
    isMatchable: true,
    completionPct: 100,
  },
] as const;

/**
 * Seeds deterministic dev/test user fixtures into a validated `*_test` DB.
 */
export async function seedDevFixtures(prisma: PrismaClient): Promise<void> {
  for (const fixture of DEV_TEST_USERS) {
    const user = await prisma.users.upsert({
      where: { email: fixture.email },
      update: {
        firstName: fixture.firstName,
        lastName: fixture.lastName,
        isEmailVerified: true,
        isActive: true,
      },
      create: {
        id: fixture.id,
        email: fixture.email,
        password: DEV_ONLY_PASSWORD_HASH,
        firstName: fixture.firstName,
        lastName: fixture.lastName,
        isEmailVerified: true,
        isActive: true,
        userProfile: {
          create: {
            isMatchable: fixture.isMatchable,
            completionPct: fixture.completionPct,
          },
        },
      },
      select: { id: true },
    });

    const existingRole = await prisma.userRoles.findFirst({
      where: { userId: user.id, roleId: fixture.roleId },
      select: { id: true },
    });

    if (!existingRole) {
      await prisma.userRoles.create({
        data: { userId: user.id, roleId: fixture.roleId },
      });
    }
  }
}

async function main(): Promise<void> {
  assertSafeTestDatabaseUrl(process.env.DATABASE_URL);

  const prisma = new PrismaClient();
  try {
    console.log("Running dev/test fixture seed...");
    await seedDevFixtures(prisma);
    console.log("Dev/test fixture seed completed successfully.");
  } finally {
    await prisma.$disconnect();
  }
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
