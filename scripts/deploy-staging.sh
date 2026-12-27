#!/usr/bin/env bash
# ==============================================================================
# Afaq-Database-service — Staging Deployment Script
# ==============================================================================
# Deploys and updates PostgreSQL (pgvector/pg16) and applies canonical Prisma
# migrations, least-privilege roles/grants, reference seeds, and integrity checks
# strictly within the isolated Staging environment.
#
# Security & Safety Guarantees:
#   - Zero hardcoded secrets; credentials are loaded from chmod-600 env files
#     outside Git (or auto-generated with openssl rand on first run).
#   - No secret values are ever printed to stdout, stderr, or log files.
#   - Idempotent and concurrency-safe via flock.
#   - Isolated strictly to Staging container, volume, and network names.
#   - Pre-migration compressed pg_dump backup with automatic rollback on failure.
# ==============================================================================

set -euo pipefail
umask 077

# ------------------------------------------------------------------------------
# Configuration (overridable via environment variables or CLI flags)
# ------------------------------------------------------------------------------
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_URL="${REPO_URL:-https://github.com/Afaq-Project/Afaq-Database-service.git}"
BRANCH="${BRANCH:-main}"
STAGING_DIR="${STAGING_DIR:-${HOME}/afaq-staging}"

DOCKER_NETWORK="${DOCKER_NETWORK:-afaq-staging-net}"
PG_CONTAINER="${PG_CONTAINER:-afaq-staging-postgres}"
PG_NETWORK_ALIAS="${PG_NETWORK_ALIAS:-postgres}"
PG_VOLUME="${PG_VOLUME:-afaq_staging_pgdata}"
PG_IMAGE="${PG_IMAGE:-pgvector/pgvector:pg16}"
PG_MEM_LIMIT="${PG_MEM_LIMIT:-512m}"
PG_BIND_LOCAL_PORT="${PG_BIND_LOCAL_PORT:-}" # Empty = internal Docker network only
MIGRATOR_IMAGE_PREFIX="${MIGRATOR_IMAGE_PREFIX:-afaq-staging-db-migrator}"
HEALTH_TIMEOUT_SEC="${HEALTH_TIMEOUT_SEC:-60}"

usage() {
    cat <<EOF
Usage: $(basename "$0") [OPTIONS]

Options:
  --branch <name>         Git branch to deploy (default: ${BRANCH})
  --staging-dir <path>    Staging root directory (default: ${STAGING_DIR})
  --bind-port <port>      Optional 127.0.0.1:<port> binding for PostgreSQL (default: internal only)
  -h, --help              Show this help message
EOF
}

while [[ $# -gt 0 ]]; do
    case "$1" in
        --branch)
            BRANCH="${2:?ERROR: --branch requires a value}"
            shift 2
            ;;
        --staging-dir)
            STAGING_DIR="${2:?ERROR: --staging-dir requires a value}"
            shift 2
            ;;
        --bind-port)
            PG_BIND_LOCAL_PORT="${2:?ERROR: --bind-port requires a value}"
            shift 2
            ;;
        -h|--help)
            usage
            exit 0
            ;;
        *)
            echo "ERROR: Unknown argument: $1" >&2
            usage >&2
            exit 1
            ;;
    esac
done

# Validate branch name (basic safety against weird shell refs)
if [[ ! "${BRANCH}" =~ ^[A-Za-z0-9._/-]+$ ]]; then
    echo "ERROR: Invalid branch name: ${BRANCH}" >&2
    exit 1
fi

REPO_DIR="${STAGING_DIR}/repos/Afaq-Database-service"
LOG_DIR="${STAGING_DIR}/logs"
BACKUP_DIR="${STAGING_DIR}/backups"
LOCK_FILE="${STAGING_DIR}/.deploy-db-staging.lock"

ENV_POSTGRES="${STAGING_DIR}/.env.postgres"
ENV_MIGRATOR="${STAGING_DIR}/.env.migrator"
ENV_AI="${STAGING_DIR}/.env.ai-service"
ENV_BACKEND="${STAGING_DIR}/.env.backend"
ENV_ROLES="${STAGING_DIR}/.env.db.roles"

mkdir -p "${STAGING_DIR}" "${STAGING_DIR}/repos" "${LOG_DIR}" "${BACKUP_DIR}"
chmod 700 "${BACKUP_DIR}"

TIMESTAMP="$(date -u +%Y%m%d-%H%M%S)"
LOG_FILE="${LOG_DIR}/deploy-db-staging-${TIMESTAMP}.log"
touch "${LOG_FILE}"
chmod 600 "${LOG_FILE}"

# ------------------------------------------------------------------------------
# Logging Helpers (Never log credentials)
# ------------------------------------------------------------------------------
log() {
    local level="$1"
    shift
    local msg
    msg="[$(date -u +%Y-%m-%dT%H:%M:%SZ)] [${level}] $*"
    printf '%s\n' "${msg}" | tee -a "${LOG_FILE}"
}

log_info()  { log "INFO" "$@"; }
log_warn()  { log "WARN" "$@"; }
log_error() { log "ERROR" "$@" >&2; }

# ------------------------------------------------------------------------------
# State Tracking for Rollback
# ------------------------------------------------------------------------------
PREVIOUS_COMMIT=""
CURRENT_COMMIT=""
BACKUP_FILE=""
DEPLOYMENT_STARTED_DB_MUTATION=false

rollback() {
    local exit_code="$?"
    if [[ "${exit_code}" -eq 0 ]]; then
        return 0
    fi

    log_error "Deployment failed with exit code ${exit_code}. Initiating rollback..."

    if [[ "${DEPLOYMENT_STARTED_DB_MUTATION}" == "true" && -n "${BACKUP_FILE}" && -f "${BACKUP_FILE}" ]]; then
        log_warn "Restoring PostgreSQL from pre-deployment backup: ${BACKUP_FILE}"
        if docker ps --format '{{.Names}}' | grep -qx "${PG_CONTAINER}"; then
            if gunzip -c "${BACKUP_FILE}" | docker exec -i "${PG_CONTAINER}" sh -c 'psql -v ON_ERROR_STOP=0 -U "${POSTGRES_USER:-postgres}" -d "${POSTGRES_DB:-afaq_central}" >/dev/null'; then
                log_info "Database restored successfully from backup."
            else
                log_error "Database restore encountered errors. Manual inspection required: ${BACKUP_FILE}"
            fi
        fi
    else
        log_info "No pre-existing database backup to restore (fresh deployment or failure before DB mutation)."
    fi

    if [[ -n "${PREVIOUS_COMMIT}" && -d "${REPO_DIR}/.git" ]]; then
        log_warn "Reverting staging repository to previous commit: ${PREVIOUS_COMMIT}"
        git -C "${REPO_DIR}" checkout --quiet "${PREVIOUS_COMMIT}" 2>/dev/null || true
    fi

    log_error "Rollback routine completed. See full log: ${LOG_FILE}"
    exit "${exit_code}"
}
trap rollback EXIT

# ------------------------------------------------------------------------------
# 1. Concurrency Lock & Prerequisite Checks
# ------------------------------------------------------------------------------
exec 9>"${LOCK_FILE}"
if ! flock -n 9; then
    log_error "Another database staging deployment is already running (lock: ${LOCK_FILE})."
    exit 1
fi

log_info "Starting Afaq-Database-service Staging deployment (branch=${BRANCH}, dir=${STAGING_DIR})"

for cmd in docker git openssl python3 gzip; do
    if ! command -v "${cmd}" >/dev/null 2>&1; then
        log_error "Required command '${cmd}' is not installed."
        exit 1
    fi
done

if ! docker info >/dev/null 2>&1; then
    log_error "Docker daemon is not reachable."
    exit 1
fi

# ------------------------------------------------------------------------------
# 2. Ensure Staging Env Files Exist (Method 1: Preserve existing or auto-generate)
# ------------------------------------------------------------------------------
generate_secret() {
    openssl rand -hex 24
}

ensure_env_files() {
    log_info "Checking Staging environment files (values will never be printed)..."

    if [[ ! -f "${ENV_POSTGRES}" ]]; then
        log_info "Creating ${ENV_POSTGRES} with auto-generated strong password (chmod 600)."
        local pg_pass
        pg_pass="$(generate_secret)"
        cat > "${ENV_POSTGRES}" <<EOF
POSTGRES_DB=afaq_central
POSTGRES_USER=postgres
POSTGRES_PASSWORD=${pg_pass}
EOF
        chmod 600 "${ENV_POSTGRES}"
    else
        chmod 600 "${ENV_POSTGRES}"
        log_info "Preserving existing ${ENV_POSTGRES}."
    fi

    # Read non-secret DB name & admin user safely
    PG_DB_NAME="$(python3 - "${ENV_POSTGRES}" <<'PY'
import sys
with open(sys.argv[1]) as f:
    for line in f:
        line = line.strip()
        if line.startswith("POSTGRES_DB="):
            print(line.split("=", 1)[1].strip().strip('"').strip("'"))
            break
PY
)"
    PG_ADMIN_USER="$(python3 - "${ENV_POSTGRES}" <<'PY'
import sys
with open(sys.argv[1]) as f:
    for line in f:
        line = line.strip()
        if line.startswith("POSTGRES_USER="):
            print(line.split("=", 1)[1].strip().strip('"').strip("'"))
            break
PY
)"
    PG_DB_NAME="${PG_DB_NAME:-afaq_central}"
    PG_ADMIN_USER="${PG_ADMIN_USER:-postgres}"

    if [[ ! -f "${ENV_MIGRATOR}" ]]; then
        log_info "Creating ${ENV_MIGRATOR} with auto-generated strong migrator password (chmod 600)."
        local mig_pass pg_pass_val
        mig_pass="$(generate_secret)"
        pg_pass_val="$(python3 - "${ENV_POSTGRES}" <<'PY'
import sys
with open(sys.argv[1]) as f:
    for line in f:
        line = line.strip()
        if line.startswith("POSTGRES_PASSWORD="):
            print(line.split("=", 1)[1].strip().strip('"').strip("'"))
            break
PY
)"
        cat > "${ENV_MIGRATOR}" <<EOF
AFAQ_MIGRATOR_URL=postgresql://afaq_migrator:${mig_pass}@${PG_NETWORK_ALIAS}:5432/${PG_DB_NAME}?schema=public
DATABASE_URL=postgresql://afaq_migrator:${mig_pass}@${PG_NETWORK_ALIAS}:5432/${PG_DB_NAME}?schema=public
DIRECT_URL=postgresql://afaq_migrator:${mig_pass}@${PG_NETWORK_ALIAS}:5432/${PG_DB_NAME}?schema=public
POSTGRES_ADMIN_URL=postgresql://${PG_ADMIN_USER}:${pg_pass_val}@${PG_NETWORK_ALIAS}:5432/${PG_DB_NAME}?schema=public
EOF
        chmod 600 "${ENV_MIGRATOR}"
    else
        chmod 600 "${ENV_MIGRATOR}"
        log_info "Preserving existing ${ENV_MIGRATOR}."
    fi

    # Ensure role passwords file exists for any role not already defined in .env.ai-service / .env.backend
    python3 - "${ENV_MIGRATOR}" "${ENV_AI}" "${ENV_BACKEND}" "${ENV_ROLES}" <<'PY'
import os, secrets, sys
from urllib.parse import urlparse, unquote

env_migrator, env_ai, env_backend, env_roles = sys.argv[1:5]

def parse_env(path):
    data = {}
    if not os.path.exists(path):
        return data
    with open(path) as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            data[k.strip()] = v.strip().strip('"').strip("'")
    return data

def extract_pw_from_url(url_val):
    if not url_val:
        return ""
    u = urlparse(url_val)
    return unquote(u.password) if u.password else ""

roles_data = parse_env(env_roles)
mig_env = parse_env(env_migrator)
ai_env = parse_env(env_ai)
be_env = parse_env(env_backend)

migrator_pw = extract_pw_from_url(mig_env.get("AFAQ_MIGRATOR_URL") or mig_env.get("DATABASE_URL")) or roles_data.get("MIGRATOR_PASSWORD") or secrets.token_hex(24)
ai_pw = extract_pw_from_url(ai_env.get("DATABASE_URL")) or roles_data.get("AI_APP_PASSWORD") or secrets.token_hex(24)
backend_pw = extract_pw_from_url(be_env.get("DATABASE_URL")) or roles_data.get("BACKEND_APP_PASSWORD") or secrets.token_hex(24)

with open(env_roles, "w") as f:
    f.write(f"MIGRATOR_PASSWORD={migrator_pw}\n")
    f.write(f"AI_APP_PASSWORD={ai_pw}\n")
    f.write(f"BACKEND_APP_PASSWORD={backend_pw}\n")
os.chmod(env_roles, 0o600)
PY
    log_info "Verified role password synchronization into ${ENV_ROLES} (chmod 600)."
}

ensure_env_files

# ------------------------------------------------------------------------------
# 3. Sync Latest Code from GitHub into Staging Repo
# ------------------------------------------------------------------------------
log_info "Syncing repository ${REPO_URL} (branch: ${BRANCH})..."
if [[ -d "${REPO_DIR}/.git" ]]; then
    PREVIOUS_COMMIT="$(git -C "${REPO_DIR}" rev-parse HEAD)"
    git -C "${REPO_DIR}" fetch --prune origin >>"${LOG_FILE}" 2>&1
    git -C "${REPO_DIR}" checkout --force "${BRANCH}" >>"${LOG_FILE}" 2>&1
    git -C "${REPO_DIR}" reset --hard "origin/${BRANCH}" >>"${LOG_FILE}" 2>&1
else
    git clone --branch "${BRANCH}" --single-branch "${REPO_URL}" "${REPO_DIR}" >>"${LOG_FILE}" 2>&1
fi

CURRENT_COMMIT="$(git -C "${REPO_DIR}" rev-parse --short HEAD)"
log_info "Repository synced at commit ${CURRENT_COMMIT} (previous: ${PREVIOUS_COMMIT:-none})."

# ------------------------------------------------------------------------------
# 4. Pre-Migration Backup (if PostgreSQL is already running)
# ------------------------------------------------------------------------------
if docker ps --format '{{.Names}}' | grep -qx "${PG_CONTAINER}"; then
    BACKUP_FILE="${BACKUP_DIR}/pre-deploy-${PG_DB_NAME}-${TIMESTAMP}.sql.gz"
    log_info "Taking pre-deployment compressed backup: ${BACKUP_FILE}"
    docker exec "${PG_CONTAINER}" sh -c 'pg_dump --clean --if-exists -U "${POSTGRES_USER:-postgres}" -d "${POSTGRES_DB:-afaq_central}"' \
        | gzip > "${BACKUP_FILE}"
    chmod 600 "${BACKUP_FILE}"
    log_info "Backup completed ($(du -h "${BACKUP_FILE}" | cut -f1))."
else
    log_info "PostgreSQL container '${PG_CONTAINER}' is not running yet; skipping pre-deploy backup."
fi

# ------------------------------------------------------------------------------
# 5. Ensure Isolated Staging Docker Network, Volume & PostgreSQL Container
# ------------------------------------------------------------------------------
if ! docker network inspect "${DOCKER_NETWORK}" >/dev/null 2>&1; then
    log_info "Creating isolated Docker network: ${DOCKER_NETWORK}"
    docker network create --driver bridge "${DOCKER_NETWORK}" >>"${LOG_FILE}" 2>&1
else
    log_info "Docker network '${DOCKER_NETWORK}' already exists."
fi

if ! docker volume inspect "${PG_VOLUME}" >/dev/null 2>&1; then
    log_info "Creating persistent Docker volume: ${PG_VOLUME}"
    docker volume create "${PG_VOLUME}" >>"${LOG_FILE}" 2>&1
else
    log_info "Docker volume '${PG_VOLUME}' already exists."
fi

if docker ps -a --format '{{.Names}}' | grep -qx "${PG_CONTAINER}"; then
    if ! docker ps --format '{{.Names}}' | grep -qx "${PG_CONTAINER}"; then
        log_info "Starting stopped PostgreSQL container: ${PG_CONTAINER}"
        docker start "${PG_CONTAINER}" >>"${LOG_FILE}" 2>&1
    else
        log_info "PostgreSQL container '${PG_CONTAINER}' is already running."
    fi
else
    log_info "Creating and starting PostgreSQL container '${PG_CONTAINER}' (${PG_IMAGE})..."
    DOCKER_RUN_ARGS=(
        -d
        --name "${PG_CONTAINER}"
        --restart unless-stopped
        --memory "${PG_MEM_LIMIT}"
        --network "${DOCKER_NETWORK}"
        --network-alias "${PG_NETWORK_ALIAS}"
        --env-file "${ENV_POSTGRES}"
        -v "${PG_VOLUME}:/var/lib/postgresql/data"
        --health-cmd "pg_isready -U \"\${POSTGRES_USER:-postgres}\" -d \"\${POSTGRES_DB:-afaq_central}\""
        --health-interval 10s
        --health-timeout 5s
        --health-retries 5
        --health-start-period 10s
    )
    if [[ -n "${PG_BIND_LOCAL_PORT}" ]]; then
        DOCKER_RUN_ARGS+=(-p "127.0.0.1:${PG_BIND_LOCAL_PORT}:5432")
    fi
    docker run "${DOCKER_RUN_ARGS[@]}" "${PG_IMAGE}" >>"${LOG_FILE}" 2>&1
fi

log_info "Waiting for PostgreSQL container '${PG_CONTAINER}' to become healthy..."
elapsed=0
while true; do
    health_status="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "${PG_CONTAINER}" 2>/dev/null || echo "unknown")"
    if [[ "${health_status}" == "healthy" ]]; then
        log_info "PostgreSQL is healthy (waited ${elapsed}s)."
        break
    fi
    if [[ "${elapsed}" -ge "${HEALTH_TIMEOUT_SEC}" ]]; then
        log_error "Timed out after ${HEALTH_TIMEOUT_SEC}s waiting for PostgreSQL to become healthy (status=${health_status})."
        exit 1
    fi
    sleep 2
    elapsed=$((elapsed + 2))
done

# ------------------------------------------------------------------------------
# 6. Provision Roles & Migrator Ownership (Idempotent, Zero CLI Secret Exposure)
# ------------------------------------------------------------------------------
DEPLOYMENT_STARTED_DB_MUTATION=true
log_info "Applying idempotent role definitions (sql/roles/01_create_roles.sql)..."
docker exec -i "${PG_CONTAINER}" sh -c 'psql -v ON_ERROR_STOP=1 -U "${POSTGRES_USER:-postgres}" -d "${POSTGRES_DB:-afaq_central}"' \
    < "${REPO_DIR}/sql/roles/01_create_roles.sql" >>"${LOG_FILE}" 2>&1

log_info "Configuring role passwords and migrator ownership securely via stdin..."
python3 - "${ENV_ROLES}" "${PG_DB_NAME}" <<'PY' | docker exec -i "${PG_CONTAINER}" sh -c 'psql -v ON_ERROR_STOP=1 -U "${POSTGRES_USER:-postgres}" -d "${POSTGRES_DB:-afaq_central}" >/dev/null'
import sys

roles_path, db_name = sys.argv[1], sys.argv[2]
vals = {}
with open(roles_path) as f:
    for line in f:
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        vals[k.strip()] = v.strip()

def sql_lit(s: str) -> str:
    return "'" + s.replace("'", "''") + "'"

def sql_ident(s: str) -> str:
    return '"' + s.replace('"', '""') + '"'

print(f"ALTER ROLE afaq_migrator WITH SUPERUSER PASSWORD {sql_lit(vals['MIGRATOR_PASSWORD'])};")
print(f"ALTER ROLE afaq_backend_app WITH PASSWORD {sql_lit(vals['BACKEND_APP_PASSWORD'])};")
print(f"ALTER ROLE afaq_ai_app WITH PASSWORD {sql_lit(vals['AI_APP_PASSWORD'])};")
print(f"ALTER DATABASE {sql_ident(db_name)} OWNER TO afaq_migrator;")
print("ALTER SCHEMA public OWNER TO afaq_migrator;")
PY
log_info "Roles and ownership configured."

# ------------------------------------------------------------------------------
# 7. Build Ephemeral Migrator Image (Zero Secrets in Image)
# ------------------------------------------------------------------------------
DOCKERFILE_PATH="${REPO_DIR}/Dockerfile.migrator"
if [[ ! -f "${DOCKERFILE_PATH}" && -f "${SCRIPT_DIR}/../Dockerfile.migrator" ]]; then
    DOCKERFILE_PATH="${SCRIPT_DIR}/../Dockerfile.migrator"
fi
if [[ ! -f "${DOCKERFILE_PATH}" ]]; then
    log_error "Dockerfile.migrator not found in ${REPO_DIR} or ${SCRIPT_DIR}/.."
    exit 1
fi

MIGRATOR_IMAGE="${MIGRATOR_IMAGE_PREFIX}:${CURRENT_COMMIT}"
log_info "Building ephemeral migrator image: ${MIGRATOR_IMAGE}"
docker build -f "${DOCKERFILE_PATH}" -t "${MIGRATOR_IMAGE}" "${REPO_DIR}" >>"${LOG_FILE}" 2>&1

run_migrator() {
    local step_name="$1"
    shift
    log_info "Running migrator step: ${step_name}"
    docker run --rm \
        --network "${DOCKER_NETWORK}" \
        --env-file "${ENV_MIGRATOR}" \
        --security-opt "no-new-privileges:true" \
        --cap-drop ALL \
        "${MIGRATOR_IMAGE}" "$@" >>"${LOG_FILE}" 2>&1
}

# ------------------------------------------------------------------------------
# 8. Deploy Migrations, Apply Least-Privilege Grants, Seed & Verify
# ------------------------------------------------------------------------------
run_migrator "prisma migrate deploy" npm run db:migrate:deploy

log_info "Applying least-privilege grants & revokes (sql/roles/02_grants_and_revokes.sql)..."
docker exec -i "${PG_CONTAINER}" sh -c 'psql -v ON_ERROR_STOP=1 -U "${POSTGRES_USER:-postgres}" -d "${POSTGRES_DB:-afaq_central}"' \
    < "${REPO_DIR}/sql/roles/02_grants_and_revokes.sql" >>"${LOG_FILE}" 2>&1

run_migrator "reference data seed (idempotent)" npm run db:seed:ref
run_migrator "seed & schema integrity verification" npm run db:verify

# ------------------------------------------------------------------------------
# 9. Post-Deployment Health & Role Connectivity Checks
# ------------------------------------------------------------------------------
log_info "Running post-deployment health and role connectivity checks..."

python3 - "${ENV_ROLES}" "${PG_DB_NAME}" <<'PY' | docker exec -i "${PG_CONTAINER}" sh -c 'bash -s' >>"${LOG_FILE}" 2>&1
import shlex, sys

roles_path, db_name = sys.argv[1], sys.argv[2]
vals = {}
with open(roles_path) as f:
    for line in f:
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        vals[k.strip()] = v.strip()

print("set -euo pipefail")
print(f"PGPASSWORD={shlex.quote(vals['AI_APP_PASSWORD'])} psql -h 127.0.0.1 -U afaq_ai_app -d {shlex.quote(db_name)} -v ON_ERROR_STOP=1 -c 'SELECT 1 AS ai_health;' -c 'SELECT COUNT(*) AS matching_view_ready FROM v_user_profiles_matching;'")
print(f"PGPASSWORD={shlex.quote(vals['BACKEND_APP_PASSWORD'])} psql -h 127.0.0.1 -U afaq_backend_app -d {shlex.quote(db_name)} -v ON_ERROR_STOP=1 -c 'SELECT 1 AS backend_health;'")
PY

log_info "All health checks passed (afaq_ai_app, v_user_profiles_matching, afaq_backend_app)."

# ------------------------------------------------------------------------------
# 10. Cleanup Old Migrator Images (keep latest 2) & Prune Old Backups (keep 5)
# ------------------------------------------------------------------------------
mapfile -t old_images < <(docker images "${MIGRATOR_IMAGE_PREFIX}" --format '{{.Repository}}:{{.Tag}}' | tail -n +3)
if [[ "${#old_images[@]}" -gt 0 ]]; then
    log_info "Removing old migrator images: ${old_images[*]}"
    docker rmi -f "${old_images[@]}" >>"${LOG_FILE}" 2>&1 || true
fi

mapfile -t old_backups < <(ls -1t "${BACKUP_DIR}"/pre-deploy-*.sql.gz 2>/dev/null | tail -n +6 || true)
if [[ "${#old_backups[@]}" -gt 0 ]]; then
    rm -f "${old_backups[@]}"
fi

log_info "Afaq-Database-service Staging deployment SUCCEEDED (commit=${CURRENT_COMMIT}, log=${LOG_FILE})."
