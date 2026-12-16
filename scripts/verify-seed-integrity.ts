import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";

interface CountRow {
  cnt: number;
}

/**
 * Verifies referential integrity and baseline reference rows after seeding:
 * - Zero orphan FKs on `cities.country_id`, `institutions.city_id`, `majors.category_id`
 * - Roles 1..3 exist
 * - `cleaning_worker_concurrency` exists in `system_settings`
 * - At least 1 active row exists in `opportunity_types`
 */
export async function verifySeedIntegrity(prisma: PrismaClient): Promise<void> {
  const [orphanCities] = await prisma.$queryRaw<CountRow[]>`
    SELECT COUNT(*)::int AS cnt
    FROM cities c
    LEFT JOIN countries co ON c.country_id = co.id
    WHERE co.id IS NULL
  `;
  if ((orphanCities?.cnt ?? 0) > 0) {
    throw new Error(
      `ERR_SEED_INTEGRITY: Found ${orphanCities.cnt} orphan cities.country_id rows.`,
    );
  }

  const [orphanInstitutions] = await prisma.$queryRaw<CountRow[]>`
    SELECT COUNT(*)::int AS cnt
    FROM institutions i
    LEFT JOIN cities c ON i.city_id = c.id
    WHERE i.city_id IS NOT NULL AND c.id IS NULL
  `;
  if ((orphanInstitutions?.cnt ?? 0) > 0) {
    throw new Error(
      `ERR_SEED_INTEGRITY: Found ${orphanInstitutions.cnt} orphan institutions.city_id rows.`,
    );
  }

  const [orphanMajors] = await prisma.$queryRaw<CountRow[]>`
    SELECT COUNT(*)::int AS cnt
    FROM majors m
    LEFT JOIN major_categories mc ON m.category_id = mc.id
    WHERE m.category_id IS NOT NULL AND mc.id IS NULL
  `;
  if ((orphanMajors?.cnt ?? 0) > 0) {
    throw new Error(
      `ERR_SEED_INTEGRITY: Found ${orphanMajors.cnt} orphan majors.category_id rows.`,
    );
  }

  const rolesCount = await prisma.roles.count({
    where: { id: { in: [1, 2, 3] } },
  });
  if (rolesCount !== 3) {
    throw new Error(
      `ERR_SEED_INTEGRITY: Expected roles 1..3 to exist, found ${rolesCount}.`,
    );
  }

  const concurrencySetting = await prisma.systemSettings.findUnique({
    where: { key: "cleaning_worker_concurrency" },
    select: { key: true, value: true },
  });
  if (!concurrencySetting) {
    throw new Error(
      "ERR_SEED_INTEGRITY: Missing required system_settings key 'cleaning_worker_concurrency'.",
    );
  }

  const activeOppTypes = await prisma.opportunityType.count({
    where: { isActive: true },
  });
  if (activeOppTypes < 1) {
    throw new Error(
      "ERR_SEED_INTEGRITY: Expected at least 1 active opportunity_types row.",
    );
  }
}

async function main(): Promise<void> {
  const prisma = new PrismaClient();
  try {
    await verifySeedIntegrity(prisma);
    console.log("Seed integrity verification passed.");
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
