import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseModels } from "../../scripts/lint-schema.js";
import { projectPythonSchema } from "../../scripts/project-python-schema.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, "../..");
const CANONICAL_SCHEMA_PATH = resolve(REPO_ROOT, "prisma/schema.prisma");
const PYTHON_SCHEMA_PATH = resolve(REPO_ROOT, "prisma/schema.python.prisma");

const canonicalSchema = readFileSync(CANONICAL_SCHEMA_PATH, "utf8");
const committedPythonSchema = readFileSync(PYTHON_SCHEMA_PATH, "utf8");

describe("project-python-schema", () => {
  const projected = projectPythonSchema(canonicalSchema);

  describe("generator rewriting", () => {
    it("rewrites generator client to prisma-client-py with recursive_type_depth = 5", () => {
      const generatorBlock = /generator\s+client\s*\{[\s\S]*?\n\}/.exec(projected);
      expect(generatorBlock).not.toBeNull();

      const block = generatorBlock![0];
      expect(block).toContain('provider                    = "prisma-client-py"');
      expect(block).toContain("recursive_type_depth        = 5");
      expect(block).toContain("enable_experimental_decimal = true");
      expect(block).not.toContain("prisma-client-js");
    });

    it("prepends the generated-file warning header", () => {
      expect(projected.startsWith("// GENERATED FILE — DO NOT EDIT MANUALLY.")).toBe(true);
      expect(projected).toContain("Projected from prisma/schema.prisma by scripts/project-python-schema.ts.");
    });
  });

  describe("PostgreSQL extensions stripping", () => {
    it("strips previewFeatures and extensions from the projected schema", () => {
      expect(projected).not.toMatch(/previewFeatures\s*=\s*\[/);
      expect(projected).not.toContain('["postgresqlExtensions"]');
      expect(projected).not.toMatch(/^\s*extensions\s*=\s*\[/m);
    });

    it("retains datasource db provider and connection URLs", () => {
      const datasourceBlock = /datasource\s+db\s*\{[\s\S]*?\n\}/.exec(projected);
      expect(datasourceBlock).not.toBeNull();

      const block = datasourceBlock![0];
      expect(block).toContain('provider   = "postgresql"');
      expect(block).toContain('url        = env("DATABASE_URL")');
      expect(block).toContain('directUrl  = env("DIRECT_URL")');
      expect(block).not.toContain("extensions");
    });
  });

  describe("AiMessageEmbeddings removal and model preservation", () => {
    it("removes AiMessageEmbeddings model and Unsupported vector column", () => {
      expect(projected).not.toMatch(/model\s+AiMessageEmbeddings\b/);
      expect(projected).not.toContain('Unsupported("vector(384)")');
      expect(projected).not.toContain('Unsupported("halfvec(384)")');
      expect(projected).not.toContain("AiMessageEmbeddings");
    });

    it("removes AiMessageEmbeddings reverse relation fields on Users, AiConversations, and AiMessages", () => {
      const models = parseModels(projected);
      const byName = new Map(models.map((m) => [m.name, m]));

      for (const parentModelName of ["Users", "AiConversations", "AiMessages"]) {
        const model = byName.get(parentModelName);
        expect(model, `Expected model ${parentModelName} to remain in projected schema`).toBeDefined();
        expect(
          model!.fields.some((f) => f.baseType === "AiMessageEmbeddings"),
          `${parentModelName} should not retain any AiMessageEmbeddings relation field`
        ).toBe(false);
      }

      expect(byName.has("AiMessageEmbeddings")).toBe(false);
    });

    it("keeps all scraping, Feature 3, and MatchScore models intact", () => {
      const canonicalModels = new Map(parseModels(canonicalSchema).map((m) => [m.name, m]));
      const projectedModels = new Map(parseModels(projected).map((m) => [m.name, m]));

      const requiredModels = [
        // Scraping-only models
        "Source",
        "SourceConfig",
        "ScrapingTemplate",
        "ScrapeOperation",
        "RawListing",
        "RawGrantDetail",
        "ApiKey",
        // Feature 3 models
        "OpportunityCleaningState",
        "Opportunity",
        "CleaningResult",
        "OpportunityType",
        "OpportunityCountry",
        "OpportunityCity",
        "OpportunityEducationLevel",
        "OpportunityMajor",
        "OpportunitySpecialStatus",
        // Matching model
        "MatchScore",
      ];

      for (const modelName of requiredModels) {
        const expected = canonicalModels.get(modelName);
        const actual = projectedModels.get(modelName);

        expect(actual, `Expected model ${modelName} to exist in projected schema`).toBeDefined();
        expect(actual!.tableName).toBe(expected!.tableName);
        expect(actual!.fields.map((f) => f.rawLine)).toEqual(
          expected!.fields
            .filter((f) => !f.baseType.startsWith("Unsupported("))
            .map((f) => f.rawLine)
        );
      }

      // Total model count should drop by exactly 1 (AiMessageEmbeddings)
      expect(projectedModels.size).toBe(canonicalModels.size - 1);
    });
  });

  describe("determinism and committed schema sync", () => {
    it("is deterministic across repeated invocations", () => {
      const first = projectPythonSchema(canonicalSchema);
      const second = projectPythonSchema(canonicalSchema);
      expect(first).toBe(second);
    });

    it("matches committed prisma/schema.python.prisma byte-for-byte", () => {
      const projectedBuf = Buffer.from(projected, "utf8");
      const committedBuf = Buffer.from(committedPythonSchema, "utf8");

      expect(projected).toBe(committedPythonSchema);
      expect(Buffer.compare(projectedBuf, committedBuf)).toBe(0);
    });
  });
});
