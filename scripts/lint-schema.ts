import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export interface ParsedField {
  name: string;
  rawType: string;
  baseType: string;
  isList: boolean;
  isOptional: boolean;
  mapName: string | null;
  onDelete: string | null;
  relationTarget: string | null;
  rawLine: string;
  lineNumber: number;
}

export interface ParsedModel {
  name: string;
  tableName: string | null;
  fields: ParsedField[];
  lineNumber: number;
}

export interface LintViolation {
  code: "ERR_SCHEMA_CONVENTION_VIOLATION";
  model?: string;
  field?: string;
  line?: number;
  message: string;
}

export const SCRAPING_ONLY_MODELS = new Set([
  "Source",
  "SourceConfig",
  "ScrapingTemplate",
  "ScrapeOperation",
  "RawListing",
  "RawGrantDetail",
  "ApiKey",
]);

export const BANNED_LEGACY_NAMES = [
  "CleanedOpportunity",
  "cleaned_opportunities",
  "raw_opportunities",
];

const PRISMA_SCALAR_TYPES = new Set([
  "String",
  "Boolean",
  "Int",
  "BigInt",
  "Float",
  "Decimal",
  "DateTime",
  "Json",
  "Bytes",
]);

const SNAKE_CASE_RE = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/;
const CAMEL_CASE_RE = /^[a-z][a-zA-Z0-9]*$/;

export function parseModels(schemaSource: string): ParsedModel[] {
  const lines = schemaSource.split(/\r?\n/);
  const models: ParsedModel[] = [];
  let current: ParsedModel | null = null;

  for (let i = 0; i < lines.length; i++) {
    const lineNumber = i + 1;
    const trimmed = lines[i].trim();

    if (!current) {
      const modelMatch = /^model\s+([A-Za-z_][A-Za-z0-9_]*)\s*\{/.exec(trimmed);
      if (modelMatch) {
        current = {
          name: modelMatch[1],
          tableName: null,
          fields: [],
          lineNumber,
        };
      }
      continue;
    }

    if (trimmed === "}") {
      models.push(current);
      current = null;
      continue;
    }

    if (!trimmed || trimmed.startsWith("//")) {
      continue;
    }

    if (trimmed.startsWith("@@map(")) {
      const mapMatch = /@@map\(\s*"([^"]+)"\s*\)/.exec(trimmed);
      if (mapMatch) {
        current.tableName = mapMatch[1];
      }
      continue;
    }

    if (trimmed.startsWith("@@")) {
      continue;
    }

    const fieldMatch = /^([A-Za-z_][A-Za-z0-9_]*)\s+([^\s]+)(.*)$/.exec(trimmed);
    if (!fieldMatch) {
      continue;
    }

    const [, name, rawType, rest] = fieldMatch;
    const isList = rawType.endsWith("[]");
    const isOptional = rawType.endsWith("?");
    const baseType = rawType.replace(/(\[\]|\?)$/, "");

    const mapMatch = /@map\(\s*"([^"]+)"\s*\)/.exec(rest);
    const onDeleteMatch = /onDelete:\s*([A-Za-z]+)/.exec(rest);
    const hasRelation = /@relation\(/.test(rest);

    current.fields.push({
      name,
      rawType,
      baseType,
      isList,
      isOptional,
      mapName: mapMatch ? mapMatch[1] : null,
      onDelete: onDeleteMatch ? onDeleteMatch[1] : null,
      relationTarget:
        hasRelation || (!PRISMA_SCALAR_TYPES.has(baseType) && !baseType.startsWith("Unsupported("))
          ? baseType
          : null,
      rawLine: trimmed,
      lineNumber,
    });
  }

  return models;
}

function stripComments(schemaSource: string): string {
  return schemaSource
    .split(/\r?\n/)
    .map((line) => line.replace(/\/\/.*$/, ""))
    .join("\n");
}

export function validateConventions(
  models: ParsedModel[],
  schemaSource?: string
): LintViolation[] {
  const violations: LintViolation[] = [];
  const modelNames = new Set(models.map((m) => m.name));

  // 1. Check banned legacy names across non-comment schema text and parsed models/tables
  if (schemaSource !== undefined) {
    const codeOnly = stripComments(schemaSource);
    for (const banned of BANNED_LEGACY_NAMES) {
      const re = new RegExp(`\\b${banned}\\b`);
      if (re.test(codeOnly)) {
        violations.push({
          code: "ERR_SCHEMA_CONVENTION_VIOLATION",
          message: `Banned legacy identifier "${banned}" found in schema.`,
        });
      }
    }

    // 2. Check required PostgreSQL extensions
    const extMatch = /extensions\s*=\s*\[([^\]]*)\]/.exec(codeOnly);
    const declaredExts = extMatch
      ? extMatch[1]
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
    for (const requiredExt of ["citext", "vector", "pg_trgm"]) {
      if (!declaredExts.includes(requiredExt)) {
        violations.push({
          code: "ERR_SCHEMA_CONVENTION_VIOLATION",
          message: `datasource db.extensions must include "${requiredExt}".`,
        });
      }
    }
  }

  for (const model of models) {
    for (const banned of BANNED_LEGACY_NAMES) {
      if (model.name === banned || model.tableName === banned) {
        violations.push({
          code: "ERR_SCHEMA_CONVENTION_VIOLATION",
          model: model.name,
          line: model.lineNumber,
          message: `Banned legacy model/table "${banned}" is not allowed.`,
        });
      }
    }

    // 3. Enforce snake_case @@map on every model
    if (!model.tableName) {
      violations.push({
        code: "ERR_SCHEMA_CONVENTION_VIOLATION",
        model: model.name,
        line: model.lineNumber,
        message: `Model "${model.name}" must declare @@map("snake_case_table_name").`,
      });
    } else if (!SNAKE_CASE_RE.test(model.tableName)) {
      violations.push({
        code: "ERR_SCHEMA_CONVENTION_VIOLATION",
        model: model.name,
        line: model.lineNumber,
        message: `Model "${model.name}" @@map("${model.tableName}") must be snake_case.`,
      });
    }

    const isScrapingModel = SCRAPING_ONLY_MODELS.has(model.name);

    for (const field of model.fields) {
      const isScalarColumn =
        PRISMA_SCALAR_TYPES.has(field.baseType) ||
        field.baseType.startsWith("Unsupported(") ||
        !modelNames.has(field.baseType);

      // 4. Enforce @map("snake_case")
      if (field.mapName !== null && !SNAKE_CASE_RE.test(field.mapName)) {
        violations.push({
          code: "ERR_SCHEMA_CONVENTION_VIOLATION",
          model: model.name,
          field: field.name,
          line: field.lineNumber,
          message: `Field "${model.name}.${field.name}" @map("${field.mapName}") must be snake_case.`,
        });
      }

      // 5. Enforce field casing per domain
      if (isScrapingModel) {
        const isNonScrapingReverseRelation =
          !isScalarColumn && !SCRAPING_ONLY_MODELS.has(field.baseType);

        if (!isNonScrapingReverseRelation && !SNAKE_CASE_RE.test(field.name)) {
          violations.push({
            code: "ERR_SCHEMA_CONVENTION_VIOLATION",
            model: model.name,
            field: field.name,
            line: field.lineNumber,
            message: `Scraping-only model field "${model.name}.${field.name}" must be snake_case (ADR 0002).`,
          });
        }
      } else {
        if (!CAMEL_CASE_RE.test(field.name)) {
          violations.push({
            code: "ERR_SCHEMA_CONVENTION_VIOLATION",
            model: model.name,
            field: field.name,
            line: field.lineNumber,
            message: `Model field "${model.name}.${field.name}" must be camelCase.`,
          });
        }
        if (isScalarColumn && /[A-Z]/.test(field.name) && !field.mapName) {
          violations.push({
            code: "ERR_SCHEMA_CONVENTION_VIOLATION",
            model: model.name,
            field: field.name,
            line: field.lineNumber,
            message: `Multi-word field "${model.name}.${field.name}" must declare @map("snake_case").`,
          });
        }
      }

      // 6. Enforce onDelete: Restrict (reject Cascade) on relations targeting RawGrantDetail
      //    or Source / ScrapeOperation -> RawGrantDetail.
      if (field.baseType === "RawGrantDetail" && !field.isList && /@relation\(/.test(field.rawLine)) {
        if (field.onDelete === "Cascade") {
          violations.push({
            code: "ERR_SCHEMA_CONVENTION_VIOLATION",
            model: model.name,
            field: field.name,
            line: field.lineNumber,
            message: `Relation "${model.name}.${field.name}" referencing RawGrantDetail must not use onDelete: Cascade; use onDelete: Restrict.`,
          });
        } else if (field.onDelete !== "Restrict") {
          violations.push({
            code: "ERR_SCHEMA_CONVENTION_VIOLATION",
            model: model.name,
            field: field.name,
            line: field.lineNumber,
            message: `Relation "${model.name}.${field.name}" referencing RawGrantDetail must explicitly set onDelete: Restrict.`,
          });
        }
      }

      if (
        model.name === "RawGrantDetail" &&
        (field.baseType === "Source" || field.baseType === "ScrapeOperation") &&
        /@relation\(/.test(field.rawLine)
      ) {
        if (field.onDelete === "Cascade") {
          violations.push({
            code: "ERR_SCHEMA_CONVENTION_VIOLATION",
            model: model.name,
            field: field.name,
            line: field.lineNumber,
            message: `Relation "RawGrantDetail.${field.name}" (${field.baseType} -> RawGrantDetail) must not use onDelete: Cascade; use onDelete: Restrict (ADR 0002 / ADR 0004).`,
          });
        } else if (field.onDelete !== "Restrict") {
          violations.push({
            code: "ERR_SCHEMA_CONVENTION_VIOLATION",
            model: model.name,
            field: field.name,
            line: field.lineNumber,
            message: `Relation "RawGrantDetail.${field.name}" (${field.baseType} -> RawGrantDetail) must explicitly set onDelete: Restrict.`,
          });
        }
      }
    }
  }

  return violations;
}

function main(): void {
  const schemaPath = resolve(process.cwd(), "prisma/schema.prisma");
  const source = readFileSync(schemaPath, "utf8");
  const models = parseModels(source);
  const violations = validateConventions(models, source);

  if (violations.length > 0) {
    console.error(
      `ERR_SCHEMA_CONVENTION_VIOLATION: Found ${violations.length} violation(s) in prisma/schema.prisma:`
    );
    for (const v of violations) {
      const loc = [v.model, v.field].filter(Boolean).join(".");
      const lineInfo = v.line ? ` (line ${v.line})` : "";
      console.error(`  - [${v.code}]${loc ? ` ${loc}` : ""}${lineInfo}: ${v.message}`);
    }
    process.exit(1);
  }

  console.log(
    `Schema lint passed: ${models.length} models verified with zero convention violations.`
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main();
}
