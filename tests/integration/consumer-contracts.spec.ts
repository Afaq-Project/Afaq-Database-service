import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  OpportunityCleaningStatus,
  OpportunityPublicationStatus,
  Prisma,
  PrismaClient,
} from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getRoleDatabaseUrls } from "../fixtures/env-guard.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, "../..");

describe("consumer contracts (TS @prisma/client & Python prisma-client-py + asyncpg)", () => {
  let migratorPrisma: PrismaClient;
  let backendPrisma: PrismaClient;
  let aiUrl: string;

  // Test fixture IDs tracked for deterministic cleanup
  const userId = randomUUID();
  const sourceId = randomUUID();
  const operationId = randomUUID();
  const rawDetail1Id = randomUUID();
  const rawDetail2Id = randomUUID();
  const opp1Id = randomUUID();
  const opp2Id = randomUUID();
  const pySourceId = randomUUID();
  const pyOperationId = randomUUID();
  const pyRawDetailId = randomUUID();
  let countryId: string;

  beforeAll(async () => {
    const urls = getRoleDatabaseUrls();
    aiUrl = urls.afaq_ai_app;

    migratorPrisma = new PrismaClient({
      datasources: { db: { url: urls.afaq_migrator } },
    });
    backendPrisma = new PrismaClient({
      datasources: { db: { url: urls.afaq_backend_app } },
    });

    await Promise.all([migratorPrisma.$connect(), backendPrisma.$connect()]);

    // Ensure at least one country exists for junction filter tests
    let country = await migratorPrisma.countries.findFirst({
      select: { id: true },
    });
    if (!country) {
      country = await migratorPrisma.countries.create({
        data: {
          isoCode: "ZZ",
          nameEn: "Contract Test Country",
          nameAr: "دولة اختبار",
        },
        select: { id: true },
      });
    }
    countryId = country.id;

    // Seed fixtures via migrator for backend read/write contract assertions
    await migratorPrisma.users.create({
      data: {
        id: userId,
        email: `contract-user-${userId}@example.test`,
        firstName: "Contract",
        lastName: "Tester",
      },
    });

    await migratorPrisma.source.create({
      data: {
        id: sourceId,
        url: `https://contract-ts.example.test/${sourceId}`,
        name: "TS Contract Source",
      },
    });

    await migratorPrisma.scrapeOperation.create({
      data: {
        id: operationId,
        status: "completed",
        triggered_by: "contract_test",
      },
    });

    await migratorPrisma.rawGrantDetail.createMany({
      data: [
        {
          id: rawDetail1Id,
          operation_id: operationId,
          source_id: sourceId,
          source_url: `https://contract-ts.example.test/grant/${rawDetail1Id}`,
        },
        {
          id: rawDetail2Id,
          operation_id: operationId,
          source_id: sourceId,
          source_url: `https://contract-ts.example.test/grant/${rawDetail2Id}`,
        },
      ],
    });

    await migratorPrisma.opportunity.create({
      data: {
        id: opp1Id,
        rawGrantDetailId: rawDetail1Id,
        sourceId,
        sourceUrl: `https://contract-ts.example.test/opp/${opp1Id}`,
        title: "High Score Scholarship",
        cleaningStatus: OpportunityCleaningStatus.COMPLETE,
        publicationStatus: OpportunityPublicationStatus.PUBLISHED,
        countries: {
          create: { countryId },
        },
      },
    });

    await migratorPrisma.opportunity.create({
      data: {
        id: opp2Id,
        rawGrantDetailId: rawDetail2Id,
        sourceId,
        sourceUrl: `https://contract-ts.example.test/opp/${opp2Id}`,
        title: "Lower Score Scholarship",
        cleaningStatus: OpportunityCleaningStatus.COMPLETE,
        publicationStatus: OpportunityPublicationStatus.PUBLISHED,
      },
    });

    await migratorPrisma.matchScore.createMany({
      data: [
        {
          userId,
          opportunityId: opp2Id,
          scorePct: 65,
          scoreBreakdown: { academic: 65 },
        },
        {
          userId,
          opportunityId: opp1Id,
          scorePct: 95,
          scoreBreakdown: { academic: 95 },
        },
      ],
    });
  });

  afterAll(async () => {
    try {
      // Clean up TS contract fixtures
      await migratorPrisma.savedOpportunities.deleteMany({
        where: { userId },
      });
      await migratorPrisma.matchScore.deleteMany({
        where: { userId },
      });
      await migratorPrisma.opportunity.deleteMany({
        where: { id: { in: [opp1Id, opp2Id] } },
      });
      await migratorPrisma.rawGrantDetail.deleteMany({
        where: { id: { in: [rawDetail1Id, rawDetail2Id] } },
      });
      await migratorPrisma.scrapeOperation.deleteMany({
        where: { id: operationId },
      });
      await migratorPrisma.source.deleteMany({
        where: { id: sourceId },
      });
      await migratorPrisma.users.deleteMany({
        where: { id: userId },
      });

      // Clean up Python contract fixtures (respecting ON DELETE RESTRICT)
      await migratorPrisma.cleaningResult.deleteMany({
        where: { rawGrantDetailId: pyRawDetailId },
      });
      await migratorPrisma.opportunityCleaningState.deleteMany({
        where: { rawGrantDetailId: pyRawDetailId },
      });
      await migratorPrisma.opportunity.deleteMany({
        where: { rawGrantDetailId: pyRawDetailId },
      });
      await migratorPrisma.rawGrantDetail.deleteMany({
        where: { id: pyRawDetailId },
      });
      await migratorPrisma.scrapeOperation.deleteMany({
        where: { id: pyOperationId },
      });
      await migratorPrisma.source.deleteMany({
        where: { id: pySourceId },
      });
    } finally {
      await Promise.all([
        backendPrisma?.$disconnect(),
        migratorPrisma?.$disconnect(),
      ]);
    }
  });

  it("executes Afaq-backend TS @prisma/client queries as afaq_backend_app", async () => {
    // 1. opportunities + junction filter
    const filteredOpps = await backendPrisma.opportunity.findMany({
      where: {
        id: { in: [opp1Id, opp2Id] },
        publicationStatus: OpportunityPublicationStatus.PUBLISHED,
        countries: { some: { countryId } },
      },
      include: {
        countries: true,
      },
    });

    expect(filteredOpps).toHaveLength(1);
    expect(filteredOpps[0].id).toBe(opp1Id);
    expect(filteredOpps[0].countries[0].countryId).toBe(countryId);

    // 2. match_scores sorted by scorePct DESC
    const rankedScores = await backendPrisma.matchScore.findMany({
      where: { userId },
      orderBy: { scorePct: "desc" },
      include: { opportunity: { select: { id: true, title: true } } },
    });

    expect(rankedScores.map((s) => s.scorePct)).toEqual([95, 65]);
    expect(rankedScores[0].opportunity.id).toBe(opp1Id);

    // 3. saved_opportunities valid upsert + FK enforcement on missing opportunityId
    const saved = await backendPrisma.savedOpportunities.upsert({
      where: {
        userId_opportunityId: { userId, opportunityId: opp1Id },
      },
      update: { externalSource: "contract_test" },
      create: {
        userId,
        opportunityId: opp1Id,
        externalSource: "contract_test",
      },
    });
    expect(saved.opportunityId).toBe(opp1Id);

    let fkError: unknown;
    try {
      await backendPrisma.savedOpportunities.create({
        data: {
          userId,
          opportunityId: randomUUID(),
          externalSource: "invalid_fk_test",
        },
      });
    } catch (err) {
      fkError = err;
    }
    expect(fkError).toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
    expect((fkError as Prisma.PrismaClientKnownRequestError).code).toBe("P2003");
  });

  it("executes Afaq-AI-Service prisma-client-py and raw asyncpg Feature 3 SKIP LOCKED claim as afaq_ai_app", () => {
    const pyScript = `
import asyncio
import json
import os
import uuid
import asyncpg
from prisma import Prisma

async def main():
    db_url = os.environ["AI_DATABASE_URL"]
    source_id = os.environ["PY_SOURCE_ID"]
    operation_id = os.environ["PY_OPERATION_ID"]
    raw_detail_id = os.environ["PY_RAW_DETAIL_ID"]
    claim_token = str(uuid.uuid4())
    opp_id = str(uuid.uuid4())
    result_id = str(uuid.uuid4())

    # 1. Exercise prisma-client-py models as afaq_ai_app
    prisma = Prisma()
    await prisma.connect()
    try:
        src = await prisma.source.create(
            data={
                "id": source_id,
                "url": f"https://contract-py.example.test/{source_id}",
                "name": "Python Contract Source",
            }
        )
        op = await prisma.scrapeoperation.create(
            data={
                "id": operation_id,
                "status": "completed",
                "triggered_by": "py_contract_test",
            }
        )
        raw = await prisma.rawgrantdetail.create(
            data={
                "id": raw_detail_id,
                "operation_id": op.id,
                "source_id": src.id,
                "source_url": f"https://contract-py.example.test/grant/{raw_detail_id}",
            }
        )
        state = await prisma.opportunitycleaningstate.create(
            data={
                "rawGrantDetailId": raw.id,
                "processingStatus": "PENDING",
            }
        )
    finally:
        await prisma.disconnect()

    # 2. Exercise raw asyncpg Feature 3 atomic SKIP LOCKED claim + fencing update + cleaning_results insert
    conn = await asyncpg.connect(db_url)
    try:
        async with conn.transaction():
            claimed = await conn.fetchrow(
                """
                SELECT ocs.id, ocs.raw_grant_detail_id, ocs.fencing_version
                FROM opportunity_cleaning_states ocs
                WHERE ocs.raw_grant_detail_id = $1::uuid
                  AND ocs.processing_status = 'PENDING'
                ORDER BY ocs.created_at ASC
                LIMIT 1
                FOR UPDATE OF ocs SKIP LOCKED
                """,
                raw_detail_id,
            )
            assert claimed is not None, "Expected PENDING cleaning state row to be claimed"

            new_version = await conn.fetchval(
                """
                UPDATE opportunity_cleaning_states
                SET processing_status = 'PROCESSING',
                    claim_token = $1::uuid,
                    fencing_version = fencing_version + 1,
                    lease_owner = 'py-contract-worker',
                    lease_expires_at = NOW() + INTERVAL '5 minutes',
                    started_at = NOW(),
                    updated_at = NOW()
                WHERE id = $2::uuid
                  AND fencing_version = $3
                RETURNING fencing_version
                """,
                claim_token,
                str(claimed["id"]),
                claimed["fencing_version"],
            )
            assert new_version == 1, f"Expected fencing_version 1, got {new_version}"

        async with conn.transaction():
            await conn.execute(
                """
                INSERT INTO opportunities (
                    id, raw_grant_detail_id, source_id, source_url, title, cleaning_status
                ) VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, 'COMPLETE')
                """,
                opp_id,
                raw_detail_id,
                source_id,
                f"https://contract-py.example.test/opp/{opp_id}",
                "Python Cleaned Opportunity",
            )
            await conn.execute(
                """
                INSERT INTO cleaning_results (
                    id, raw_grant_detail_id, completed_opportunity_id, outcome, completed_at
                ) VALUES ($1::uuid, $2::uuid, $3::uuid, 'COMPLETE', NOW())
                """,
                result_id,
                raw_detail_id,
                opp_id,
            )
            await conn.execute(
                """
                UPDATE opportunity_cleaning_states
                SET processing_status = 'COMPLETED',
                    completed_at = NOW(),
                    updated_at = NOW()
                WHERE id = $1::uuid
                  AND fencing_version = $2
                """,
                str(claimed["id"]),
                new_version,
            )

        print(json.dumps({
            "claimed_id": str(claimed["id"]),
            "fencing_version": new_version,
            "opportunity_id": opp_id,
            "cleaning_result_id": result_id,
        }))
    finally:
        await conn.close()

asyncio.run(main())
`;

    const stdout = execFileSync("uv", ["run", "python", "-c", pyScript], {
      cwd: REPO_ROOT,
      encoding: "utf8",
      env: {
        ...process.env,
        DATABASE_URL: aiUrl,
        AI_DATABASE_URL: aiUrl,
        PY_SOURCE_ID: pySourceId,
        PY_OPERATION_ID: pyOperationId,
        PY_RAW_DETAIL_ID: pyRawDetailId,
      },
      timeout: 60_000,
    });

    const parsed = JSON.parse(stdout.trim()) as {
      claimed_id: string;
      fencing_version: number;
      opportunity_id: string;
      cleaning_result_id: string;
    };

    expect(parsed.claimed_id).toBeTruthy();
    expect(parsed.fencing_version).toBe(1);
    expect(parsed.opportunity_id).toBeTruthy();
    expect(parsed.cleaning_result_id).toBeTruthy();
  });
});
