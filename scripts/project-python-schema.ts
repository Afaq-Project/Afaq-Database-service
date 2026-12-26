import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const PYTHON_HEADER = `// GENERATED FILE — DO NOT EDIT MANUALLY.
// Projected from prisma/schema.prisma by scripts/project-python-schema.ts.
// Re-generate with: npm run db:py:sync
`;

export function projectPythonSchema(canonical: string): string {
  let out = canonical;

  // 1. Rewrite generator client block to prisma-client-py with recursive_type_depth = 5
  out = out.replace(
    /generator\s+client\s*\{[\s\S]*?\n\}/,
    `generator client {\n  provider                    = "prisma-client-py"\n  recursive_type_depth        = 5\n  enable_experimental_decimal = true\n}`
  );

  // 2. Strip extensions = [...] from datasource db (and previewFeatures if any remained)
  out = out.replace(/^[ \t]*previewFeatures\s*=\s*\[[^\]]*\]\r?\n/gm, "");
  out = out.replace(/^[ \t]*extensions\s*=\s*\[[^\]]*\]\r?\n/gm, "");

  // 3. Remove AiMessageEmbeddings model (contains Unsupported("vector(384)"))
  out = out.replace(/\r?\nmodel\s+AiMessageEmbeddings\s*\{[\s\S]*?\n\}\r?\n/, "\n");

  // 4. Remove reverse relation fields referencing AiMessageEmbeddings
  out = out.replace(/^[ \t]*[A-Za-z_][A-Za-z0-9_]*\s+AiMessageEmbeddings(?:\[\]|\?)?.*\r?\n/gm, "");

  // 5. Strip Unsupported("...") vector/halfvec fields (unsupported by prisma-client-py)
  out = out.replace(/^[ \t]*[A-Za-z_][A-Za-z0-9_]*\s+Unsupported\("[^"]*"\)\??.*\r?\n/gm, "");

  // Normalize excessive blank lines created by removals
  out = out.replace(/\n{3,}/g, "\n\n").trimEnd() + "\n";

  // Strip leading canonical comment lines and prepend generated header
  const lines = out.split("\n");
  while (lines.length > 0 && (lines[0].startsWith("//") || lines[0].trim() === "")) {
    lines.shift();
  }

  return `${PYTHON_HEADER}\n${lines.join("\n")}`;
}

function main(): void {
  const isCheck = process.argv.includes("--check");
  const canonicalPath = resolve(process.cwd(), "prisma/schema.prisma");
  const pythonPath = resolve(process.cwd(), "prisma/schema.python.prisma");

  const canonical = readFileSync(canonicalPath, "utf8");
  const projected = projectPythonSchema(canonical);

  if (isCheck) {
    if (!existsSync(pythonPath)) {
      console.error(
        "ERR_PY_SCHEMA_DRIFT: prisma/schema.python.prisma does not exist. Run `npm run db:py:sync`."
      );
      process.exit(1);
    }
    const existing = readFileSync(pythonPath, "utf8");
    if (existing !== projected) {
      console.error(
        "ERR_PY_SCHEMA_DRIFT: prisma/schema.python.prisma is out of sync with prisma/schema.prisma. Run `npm run db:py:sync`."
      );
      process.exit(1);
    }
    console.log("Python schema projection check passed (prisma/schema.python.prisma is in sync).");
    return;
  }

  writeFileSync(pythonPath, projected, "utf8");
  console.log("Generated prisma/schema.python.prisma from prisma/schema.prisma.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main();
}
