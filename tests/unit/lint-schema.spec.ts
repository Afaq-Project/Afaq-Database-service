import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  BANNED_LEGACY_NAMES,
  SCRAPING_ONLY_MODELS,
  parseModels,
  validateConventions,
} from "../../scripts/lint-schema.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, "../..");
const REAL_SCHEMA_PATH = resolve(REPO_ROOT, "prisma/schema.prisma");

function lint(schemaSource: string) {
  const models = parseModels(schemaSource);
  return validateConventions(models, schemaSource);
}

function buildValidMinimalSchema(overrides?: {
  extensionsLine?: string;
  extraModels?: string;
  rawGrantDetailExtraField?: string;
  rawGrantDetailSourceOnDelete?: string;
  rawGrantDetailOperationOnDelete?: string;
  opportunityExtraField?: string;
  opportunityRawGrantOnDelete?: string;
}): string {
  const extensionsLine =
    overrides?.extensionsLine ?? "  extensions = [citext, vector, pg_trgm]";
  const sourceOnDelete = overrides?.rawGrantDetailSourceOnDelete ?? "onDelete: Restrict";
  const opOnDelete = overrides?.rawGrantDetailOperationOnDelete ?? "onDelete: Restrict";
  const oppRawOnDelete = overrides?.opportunityRawGrantOnDelete ?? "onDelete: Restrict";

  return `
generator client {
  provider        = "prisma-client-js"
  previewFeatures = ["postgresqlExtensions"]
}

datasource db {
  provider   = "postgresql"
  url        = env("DATABASE_URL")
  directUrl  = env("DIRECT_URL")
${extensionsLine}
}

model Source {
  id                String           @id @db.Uuid
  url               String           @unique @db.Text
  is_active         Boolean          @default(true)
  raw_grant_details RawGrantDetail[]
  opportunities     Opportunity[]

  @@map("sources")
}

model ScrapeOperation {
  id                String           @id @db.Uuid
  status            String           @default("running") @db.Text
  raw_grant_details RawGrantDetail[]

  @@map("scrape_operations")
}

model RawGrantDetail {
  id           String          @id @db.Uuid
  source_id    String          @map("source_id") @db.Uuid
  source       Source          @relation(fields: [source_id], references: [id]${sourceOnDelete ? `, ${sourceOnDelete}` : ""})
  operation_id String          @map("operation_id") @db.Uuid
  operation    ScrapeOperation @relation(fields: [operation_id], references: [id]${opOnDelete ? `, ${opOnDelete}` : ""})
  source_url   String          @db.Text
${overrides?.rawGrantDetailExtraField ? `  ${overrides.rawGrantDetailExtraField}\n` : ""}  opportunity  Opportunity?

  @@map("raw_grant_details")
}

model Opportunity {
  id               String         @id @db.Uuid
  rawGrantDetailId String         @unique @map("raw_grant_detail_id") @db.Uuid
  sourceId         String         @map("source_id") @db.Uuid
  sourceUrl        String         @map("source_url") @db.Text
${overrides?.opportunityExtraField ? `  ${overrides.opportunityExtraField}\n` : ""}  rawGrantDetail   RawGrantDetail @relation(fields: [rawGrantDetailId], references: [id]${oppRawOnDelete ? `, ${oppRawOnDelete}` : ""})
  source           Source         @relation(fields: [sourceId], references: [id], onDelete: Restrict)

  @@map("opportunities")
}
${overrides?.extraModels ?? ""}
`;
}

describe("lint-schema", () => {
  describe("real prisma/schema.prisma", () => {
    it("passes with zero convention violations on the real canonical schema", () => {
      const schemaSource = readFileSync(REAL_SCHEMA_PATH, "utf8");
      const models = parseModels(schemaSource);

      expect(models.length).toBeGreaterThan(20);
      for (const scrapingModel of SCRAPING_ONLY_MODELS) {
        expect(models.some((m) => m.name === scrapingModel)).toBe(true);
      }

      const violations = validateConventions(models, schemaSource);
      expect(violations).toEqual([]);
    });

    it("baseline minimal fixture passes with zero violations", () => {
      expect(lint(buildValidMinimalSchema())).toEqual([]);
    });
  });

  describe("banned legacy models and tables", () => {
    it("rejects CleanedOpportunity model name", () => {
      const schema = buildValidMinimalSchema({
        extraModels: `
model CleanedOpportunity {
  id String @id @db.Uuid

  @@map("legacy_opps")
}
`,
      });

      const violations = lint(schema);
      expect(violations.length).toBeGreaterThan(0);
      expect(violations.every((v) => v.code === "ERR_SCHEMA_CONVENTION_VIOLATION")).toBe(true);
      expect(violations.some((v) => v.message.includes("CleanedOpportunity"))).toBe(true);
    });

    it("rejects cleaned_opportunities table name", () => {
      const schema = buildValidMinimalSchema({
        extraModels: `
model LegacyOpportunity {
  id String @id @db.Uuid

  @@map("cleaned_opportunities")
}
`,
      });

      const violations = lint(schema);
      expect(violations.length).toBeGreaterThan(0);
      expect(violations.some((v) => v.message.includes("cleaned_opportunities"))).toBe(true);
    });

    it("rejects raw_opportunities table name", () => {
      const schema = buildValidMinimalSchema({
        extraModels: `
model LegacyRawOpportunity {
  id String @id @db.Uuid

  @@map("raw_opportunities")
}
`,
      });

      const violations = lint(schema);
      expect(violations.length).toBeGreaterThan(0);
      expect(violations.some((v) => v.message.includes("raw_opportunities"))).toBe(true);
    });

    it("covers all configured BANNED_LEGACY_NAMES", () => {
      expect(BANNED_LEGACY_NAMES).toEqual(
        expect.arrayContaining([
          "CleanedOpportunity",
          "cleaned_opportunities",
          "raw_opportunities",
        ])
      );
    });

    it("ignores banned names when they appear only in comments", () => {
      const schema = `${buildValidMinimalSchema()}\n// Replaces CleanedOpportunity, cleaned_opportunities, and raw_opportunities\n`;
      expect(lint(schema)).toEqual([]);
    });
  });

  describe("field casing conventions", () => {
    it("rejects camelCase fields inside scraping-only models (e.g. RawGrantDetail.sourceId)", () => {
      const schema = buildValidMinimalSchema({
        rawGrantDetailExtraField: `sourceId String @map("source_id") @db.Uuid`,
      });

      const violations = lint(schema);
      expect(violations).toContainEqual(
        expect.objectContaining({
          code: "ERR_SCHEMA_CONVENTION_VIOLATION",
          model: "RawGrantDetail",
          field: "sourceId",
          message: expect.stringContaining("must be snake_case"),
        })
      );
    });

    it("rejects snake_case fields inside core/Feature 3 models (e.g. Opportunity.source_url)", () => {
      const schema = buildValidMinimalSchema({
        opportunityExtraField: `source_url String @db.Text`,
      });

      const violations = lint(schema);
      expect(violations).toContainEqual(
        expect.objectContaining({
          code: "ERR_SCHEMA_CONVENTION_VIOLATION",
          model: "Opportunity",
          field: "source_url",
          message: expect.stringContaining("must be camelCase"),
        })
      );
    });

    it("rejects multi-word camelCase scalar fields without @map in core/Feature 3 models", () => {
      const schema = buildValidMinimalSchema({
        opportunityExtraField: `applicationDeadline DateTime? @db.Timestamptz(6)`,
      });

      const violations = lint(schema);
      expect(violations).toContainEqual(
        expect.objectContaining({
          code: "ERR_SCHEMA_CONVENTION_VIOLATION",
          model: "Opportunity",
          field: "applicationDeadline",
          message: expect.stringContaining('@map("snake_case")'),
        })
      );
    });

    it("rejects models missing @@map or using non-snake_case @@map", () => {
      const schema = buildValidMinimalSchema({
        extraModels: `
model UnmappedModel {
  id String @id @db.Uuid
}

model BadlyMappedModel {
  id String @id @db.Uuid

  @@map("BadlyMapped")
}
`,
      });

      const violations = lint(schema);
      expect(violations).toContainEqual(
        expect.objectContaining({
          code: "ERR_SCHEMA_CONVENTION_VIOLATION",
          model: "UnmappedModel",
        })
      );
      expect(violations).toContainEqual(
        expect.objectContaining({
          code: "ERR_SCHEMA_CONVENTION_VIOLATION",
          model: "BadlyMappedModel",
        })
      );
    });
  });

  describe("onDelete: Restrict provenance protection on RawGrantDetail", () => {
    it("rejects onDelete: Cascade on Opportunity -> RawGrantDetail", () => {
      const schema = buildValidMinimalSchema({
        opportunityRawGrantOnDelete: "onDelete: Cascade",
      });

      const violations = lint(schema);
      expect(violations).toContainEqual(
        expect.objectContaining({
          code: "ERR_SCHEMA_CONVENTION_VIOLATION",
          model: "Opportunity",
          field: "rawGrantDetail",
          message: expect.stringContaining("must not use onDelete: Cascade"),
        })
      );
    });

    it("rejects missing onDelete on relations targeting RawGrantDetail", () => {
      const schema = buildValidMinimalSchema({
        opportunityRawGrantOnDelete: "",
      });

      const violations = lint(schema);
      expect(violations).toContainEqual(
        expect.objectContaining({
          code: "ERR_SCHEMA_CONVENTION_VIOLATION",
          model: "Opportunity",
          field: "rawGrantDetail",
          message: expect.stringContaining("must explicitly set onDelete: Restrict"),
        })
      );
    });

    it("rejects onDelete: Cascade on Source -> RawGrantDetail", () => {
      const schema = buildValidMinimalSchema({
        rawGrantDetailSourceOnDelete: "onDelete: Cascade",
      });

      const violations = lint(schema);
      expect(violations).toContainEqual(
        expect.objectContaining({
          code: "ERR_SCHEMA_CONVENTION_VIOLATION",
          model: "RawGrantDetail",
          field: "source",
          message: expect.stringContaining("must not use onDelete: Cascade"),
        })
      );
    });

    it("rejects onDelete: Cascade on ScrapeOperation -> RawGrantDetail", () => {
      const schema = buildValidMinimalSchema({
        rawGrantDetailOperationOnDelete: "onDelete: Cascade",
      });

      const violations = lint(schema);
      expect(violations).toContainEqual(
        expect.objectContaining({
          code: "ERR_SCHEMA_CONVENTION_VIOLATION",
          model: "RawGrantDetail",
          field: "operation",
          message: expect.stringContaining("must not use onDelete: Cascade"),
        })
      );
    });

    it("rejects missing onDelete on Source/ScrapeOperation -> RawGrantDetail", () => {
      const schema = buildValidMinimalSchema({
        rawGrantDetailSourceOnDelete: "",
        rawGrantDetailOperationOnDelete: "",
      });

      const violations = lint(schema);
      expect(violations).toContainEqual(
        expect.objectContaining({
          model: "RawGrantDetail",
          field: "source",
          message: expect.stringContaining("must explicitly set onDelete: Restrict"),
        })
      );
      expect(violations).toContainEqual(
        expect.objectContaining({
          model: "RawGrantDetail",
          field: "operation",
          message: expect.stringContaining("must explicitly set onDelete: Restrict"),
        })
      );
    });
  });

  describe("required PostgreSQL extensions", () => {
    it.each([
      { missing: "citext", extensionsLine: "  extensions = [vector, pg_trgm]" },
      { missing: "vector", extensionsLine: "  extensions = [citext, pg_trgm]" },
      { missing: "pg_trgm", extensionsLine: "  extensions = [citext, vector]" },
    ])("rejects schema missing required extension $missing", ({ missing, extensionsLine }) => {
      const schema = buildValidMinimalSchema({ extensionsLine });
      const violations = lint(schema);

      expect(violations).toContainEqual(
        expect.objectContaining({
          code: "ERR_SCHEMA_CONVENTION_VIOLATION",
          message: expect.stringContaining(`"${missing}"`),
        })
      );
    });

    it("rejects schema when datasource db.extensions is omitted entirely", () => {
      const schema = buildValidMinimalSchema({ extensionsLine: "" });
      const violations = lint(schema);

      for (const ext of ["citext", "vector", "pg_trgm"]) {
        expect(violations).toContainEqual(
          expect.objectContaining({
            code: "ERR_SCHEMA_CONVENTION_VIOLATION",
            message: expect.stringContaining(`"${ext}"`),
          })
        );
      }
    });
  });
});
