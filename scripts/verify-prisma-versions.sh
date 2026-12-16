#!/usr/bin/env bash
set -euo pipefail

EXPECTED_TS_PRISMA="6.19.2"
EXPECTED_PY_PRISMA="0.15.0"

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PKG_JSON="${ROOT_DIR}/package.json"
PYPROJECT="${ROOT_DIR}/pyproject.toml"

if [[ ! -f "${PKG_JSON}" ]]; then
  echo "ERR_PRISMA_VERSION_MISMATCH: Missing ${PKG_JSON}" >&2
  exit 1
fi

if [[ ! -f "${PYPROJECT}" ]]; then
  echo "ERR_PRISMA_VERSION_MISMATCH: Missing ${PYPROJECT}" >&2
  exit 1
fi

NODE_CHECK="$(node -e '
  const fs = require("fs");
  const pkg = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
  const prismaCli = pkg.devDependencies?.prisma || pkg.dependencies?.prisma;
  const prismaClient = pkg.dependencies?.["@prisma/client"] || pkg.devDependencies?.["@prisma/client"];
  const expected = process.argv[2];
  if (prismaCli !== expected || prismaClient !== expected) {
    console.error(`ERR_PRISMA_VERSION_MISMATCH: Expected prisma=${expected} and @prisma/client=${expected} in package.json, got prisma=${prismaCli}, @prisma/client=${prismaClient}`);
    process.exit(1);
  }
  console.log(`TS Prisma pin OK: prisma=${prismaCli}, @prisma/client=${prismaClient}`);
' "${PKG_JSON}" "${EXPECTED_TS_PRISMA}")"
echo "${NODE_CHECK}"

if ! grep -Eq "^[[:space:]]*\"prisma==${EXPECTED_PY_PRISMA}\"" "${PYPROJECT}"; then
  echo "ERR_PRISMA_VERSION_MISMATCH: Expected \"prisma==${EXPECTED_PY_PRISMA}\" in pyproject.toml" >&2
  exit 1
fi
echo "Python Prisma pin OK: prisma==${EXPECTED_PY_PRISMA}"
