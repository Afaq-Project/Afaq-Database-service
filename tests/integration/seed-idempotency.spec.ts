import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runReferenceSeed } from "../../prisma/seeds/seed-reference.js";
import { verifySeedIntegrity } from "../../scripts/verify-seed-integrity.js";
import { getRoleDatabaseUrl } from "../fixtures/env-guard.js";

interface CountSnapshot {
  roles: number;
  system_settings: number;
  opportunity_types: number;
  countries: number;
  cities: number;
  institutions: number;
  major_categories: number;
  majors: number;
  education_levels: number;
  languages_master: number;
  special_statuses: number;
}

async function captureReferenceCounts(
  prisma: PrismaClient,
): Promise<CountSnapshot> {
  const [
    roles,
    system_settings,
    opportunity_types,
    countries,
    cities,
    institutions,
    major_categories,
    majors,
    education_levels,
    languages_master,
    special_statuses,
  ] = await Promise.all([
    prisma.roles.count(),
    prisma.systemSettings.count(),
    prisma.opportunityType.count(),
    prisma.countries.count(),
    prisma.cities.count(),
    prisma.institutions.count(),
    prisma.majorCategories.count(),
    prisma.majors.count(),
    prisma.educationLevel.count(),
    prisma.languagesMaster.count(),
    prisma.specialStatuses.count(),
  ]);

  return {
    roles,
    system_settings,
    opportunity_types,
    countries,
    cities,
    institutions,
    major_categories,
    majors,
    education_levels,
    languages_master,
    special_statuses,
  };
}

describe("reference seed idempotency and integrity", () => {
  let prisma: PrismaClient;

  beforeAll(async () => {
    const url = getRoleDatabaseUrl("afaq_migrator");
    prisma = new PrismaClient({
      datasources: { db: { url } },
    });
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it("produces identical row counts across two consecutive runReferenceSeed runs with zero orphan FKs", async () => {
    await runReferenceSeed(prisma);
    const firstRunCounts = await captureReferenceCounts(prisma);

    await runReferenceSeed(prisma);
    const secondRunCounts = await captureReferenceCounts(prisma);

    expect(secondRunCounts).toEqual(firstRunCounts);

    // Every reference table must be populated
    for (const [table, count] of Object.entries(secondRunCounts)) {
      expect(count, `Expected ${table} to be seeded with >= 1 row`).toBeGreaterThan(0);
    }

    // Verify required baseline system setting
    const concurrency = await prisma.systemSettings.findUnique({
      where: { key: "cleaning_worker_concurrency" },
    });
    expect(concurrency).not.toBeNull();
    expect(concurrency?.key).toBe("cleaning_worker_concurrency");

    // Verify zero orphan FKs & baseline invariants via canonical verifier
    await expect(verifySeedIntegrity(prisma)).resolves.toBeUndefined();
  });
});
