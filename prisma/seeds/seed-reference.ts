import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import { seedGeoAcademic } from "./loaders/geo-academic.js";
import { seedSystemSettings } from "./loaders/system-settings.js";
import { seedTaxonomies } from "./loaders/taxonomies.js";

/**
 * Orchestrates all idempotent reference-data seeders.
 * Safe to invoke multiple times in any environment (does not seed test users).
 */
export async function runReferenceSeed(prisma: PrismaClient): Promise<void> {
  await seedTaxonomies(prisma);
  await seedSystemSettings(prisma);
  await seedGeoAcademic(prisma);
}

async function main(): Promise<void> {
  const prisma = new PrismaClient();
  try {
    console.log("Running central reference seed...");
    await runReferenceSeed(prisma);
    console.log("Central reference seed completed successfully.");
  } finally {
    await prisma.$disconnect();
  }
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  main().catch((err: unknown) => {
    console.error("Reference seed failed:", err);
    process.exit(1);
  });
}
