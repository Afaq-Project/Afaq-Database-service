#!/usr/bin/env bash
set -euo pipefail

# Never enable xtrace (`set -x`) in this script so credentials/URLs are never logged.

SOURCE_URL="${DATABASE_URL:-${DIRECT_URL:-}}"
if [[ -z "${SOURCE_URL}" ]]; then
  echo "ERR_RESTORE_VERIFY_FAILED: DATABASE_URL (or DIRECT_URL) must be set." >&2
  exit 1
fi

for cmd in pg_dump pg_restore psql node; do
  if ! command -v "${cmd}" >/dev/null 2>&1; then
    echo "ERR_RESTORE_VERIFY_FAILED: Required command '${cmd}' not found." >&2
    exit 1
  fi
done

TMP_DIR="$(mktemp -d)"
DUMP_FILE="${TMP_DIR}/backup.dump"
SCRATCH_DB="afaq_restore_verify_$$_$(date +%s)"

# Build admin (postgres) and scratch DB URLs safely in Node without echoing credentials.
ADMIN_URL="$(node -e '
  const u = new URL(process.argv[1]);
  u.pathname = "/postgres";
  process.stdout.write(u.toString());
' "${SOURCE_URL}")"

SCRATCH_URL="$(node -e '
  const u = new URL(process.argv[1]);
  u.pathname = "/" + process.argv[2];
  process.stdout.write(u.toString());
' "${SOURCE_URL}" "${SCRATCH_DB}")"

cleanup() {
  rm -rf "${TMP_DIR}" || true
  psql "${ADMIN_URL}" -v ON_ERROR_STOP=0 -c "DROP DATABASE IF EXISTS \"${SCRATCH_DB}\" WITH (FORCE);" >/dev/null 2>&1 || true
}
trap cleanup EXIT

fail_restore() {
  local msg="$1"
  echo "ERR_RESTORE_VERIFY_FAILED: ${msg}" >&2
  exit 1
}

echo "Creating custom-format backup..."
if ! pg_dump --format=custom --no-owner --no-acl --file="${DUMP_FILE}" "${SOURCE_URL}" >/dev/null 2>&1; then
  fail_restore "pg_dump failed."
fi

if [[ ! -s "${DUMP_FILE}" ]]; then
  fail_restore "Backup file is empty."
fi

echo "Creating scratch database '${SCRATCH_DB}' for restore verification..."
if ! psql "${ADMIN_URL}" -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"${SCRATCH_DB}\";" >/dev/null 2>&1; then
  fail_restore "Failed to create scratch database."
fi

echo "Restoring backup into scratch database..."
if ! pg_restore --no-owner --no-acl --exit-on-error --dbname="${SCRATCH_URL}" "${DUMP_FILE}" >/dev/null 2>&1; then
  fail_restore "pg_restore failed."
fi

TABLE_COUNT_SQL="SELECT COUNT(*)::int FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE';"

SOURCE_COUNT="$(psql "${SOURCE_URL}" -tAc "${TABLE_COUNT_SQL}" 2>/dev/null || echo "")"
SCRATCH_COUNT="$(psql "${SCRATCH_URL}" -tAc "${TABLE_COUNT_SQL}" 2>/dev/null || echo "")"

if [[ -z "${SOURCE_COUNT}" || -z "${SCRATCH_COUNT}" ]]; then
  fail_restore "Could not query table counts for verification."
fi

if [[ "${SCRATCH_COUNT}" -le 0 || "${SCRATCH_COUNT}" -ne "${SOURCE_COUNT}" ]]; then
  fail_restore "Table count mismatch (source=${SOURCE_COUNT}, restored=${SCRATCH_COUNT})."
fi

echo "Backup and restore verification passed (tables=${SCRATCH_COUNT})."
