#!/usr/bin/env bash
set -euo pipefail
umask 077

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
PGPASS_FILE="${TMP_DIR}/pgpass"
CONN_ENV_FILE="${TMP_DIR}/conn.env"
SCRATCH_DB="afaq_restore_verify_$$_$(date +%s)"

cleanup() {
  if [[ -n "${PGHOST:-}" ]]; then
    psql --dbname="postgres" -v ON_ERROR_STOP=0 -c "DROP DATABASE IF EXISTS \"${SCRATCH_DB}\" WITH (FORCE);" >/dev/null 2>&1 || true
  fi
  rm -rf "${TMP_DIR}" || true
}
trap cleanup EXIT

fail_restore() {
  local msg="$1"
  echo "ERR_RESTORE_VERIFY_FAILED: ${msg}" >&2
  exit 1
}

# Parse SOURCE_URL via environment (never CLI argv) and write a 0600 PGPASSFILE
# plus non-secret connection parameters so credentials never appear in ps/cmdline.
if ! SOURCE_URL="${SOURCE_URL}" PGPASS_FILE="${PGPASS_FILE}" CONN_ENV_FILE="${CONN_ENV_FILE}" node <<'NODE'
const fs = require("node:fs");

const u = new URL(process.env.SOURCE_URL);
if (u.protocol !== "postgres:" && u.protocol !== "postgresql:") {
  throw new Error("Unsupported protocol");
}

const host = u.hostname || "localhost";
const port = u.port || "5432";
const db = decodeURIComponent(u.pathname.replace(/^\//, ""));
if (!db) {
  throw new Error("Missing database name in connection URL");
}

const user = decodeURIComponent(u.username || "");
const password = decodeURIComponent(u.password || "");

const escapePgpass = (s) => s.replace(/\\/g, "\\\\").replace(/:/g, "\\:");
const shellQuote = (s) => "'" + s.replace(/'/g, "'\"'\"'") + "'";

const lines = [
  `export PGHOST=${shellQuote(host)}`,
  `export PGPORT=${shellQuote(port)}`,
  `export SOURCE_DB=${shellQuote(db)}`,
];

if (user) {
  lines.push(`export PGUSER=${shellQuote(user)}`);
}

const sslmode = u.searchParams.get("sslmode");
if (sslmode) {
  lines.push(`export PGSSLMODE=${shellQuote(sslmode)}`);
}

const sslrootcert = u.searchParams.get("sslrootcert");
if (sslrootcert) {
  lines.push(`export PGSSLROOTCERT=${shellQuote(sslrootcert)}`);
}

const channelBinding = u.searchParams.get("channel_binding");
if (channelBinding) {
  lines.push(`export PGCHANNELBINDING=${shellQuote(channelBinding)}`);
}

fs.writeFileSync(process.env.CONN_ENV_FILE, lines.join("\n") + "\n", { mode: 0o600 });

if (password) {
  const pgpassLine = `${escapePgpass(host)}:${escapePgpass(port)}:*:${escapePgpass(user || "*")}:${escapePgpass(password)}\n`;
  fs.writeFileSync(process.env.PGPASS_FILE, pgpassLine, { mode: 0o600 });
}
NODE
then
  fail_restore "Failed to parse database connection URL."
fi

# shellcheck disable=SC1090
source "${CONN_ENV_FILE}"
unset PGPASSWORD
if [[ -f "${PGPASS_FILE}" ]]; then
  chmod 0600 "${PGPASS_FILE}"
  export PGPASSFILE="${PGPASS_FILE}"
fi

echo "Creating custom-format backup..."
if ! pg_dump --format=custom --no-owner --no-acl --file="${DUMP_FILE}" --dbname="${SOURCE_DB}" >/dev/null 2>&1; then
  fail_restore "pg_dump failed."
fi

if [[ ! -s "${DUMP_FILE}" ]]; then
  fail_restore "Backup file is empty."
fi

echo "Creating scratch database '${SCRATCH_DB}' for restore verification..."
if ! psql --dbname="postgres" -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"${SCRATCH_DB}\";" >/dev/null 2>&1; then
  fail_restore "Failed to create scratch database."
fi

echo "Restoring backup into scratch database..."
if ! pg_restore --no-owner --no-acl --exit-on-error --dbname="${SCRATCH_DB}" "${DUMP_FILE}" >/dev/null 2>&1; then
  fail_restore "pg_restore failed."
fi

TABLE_COUNT_SQL="SELECT COUNT(*)::int FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE';"

SOURCE_COUNT="$(psql --dbname="${SOURCE_DB}" -tAc "${TABLE_COUNT_SQL}" 2>/dev/null || echo "")"
SCRATCH_COUNT="$(psql --dbname="${SCRATCH_DB}" -tAc "${TABLE_COUNT_SQL}" 2>/dev/null || echo "")"

if [[ -z "${SOURCE_COUNT}" || -z "${SCRATCH_COUNT}" ]]; then
  fail_restore "Could not query table counts for verification."
fi

if [[ "${SCRATCH_COUNT}" -le 0 || "${SCRATCH_COUNT}" -ne "${SOURCE_COUNT}" ]]; then
  fail_restore "Table count mismatch (source=${SOURCE_COUNT}, restored=${SCRATCH_COUNT})."
fi

echo "Backup and restore verification passed (tables=${SCRATCH_COUNT})."
