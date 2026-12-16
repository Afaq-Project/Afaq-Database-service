# Low-Level Design: Central Database Service (`feature/central-database-foundation`)

- **Branch:** `feature/central-database-foundation`
- **Status:** Draft — Ready for Review
- **Target Repository:** `Afaq-Database-service` (Greenfield infrastructure & schema-stewardship repository)

---

## 1. Context, Scope, and Architecture Link

### Parent References
- [Requirements](./requirements.md)
- [High-Level Design](./high-level-design.md)
- [ADR 0001: Central Database Ownership, Conflict Resolution, and Schema Conventions](https://github.com/Afaq-Project/Afaq-Architecture/blob/main/adr/0002-database-ownership-and-schema-conventions.md)
- [ADR 0002: Least-Privilege Database Roles and Seed Separation](https://github.com/Afaq-Project/Afaq-Architecture/blob/main/adr/0003-least-privilege-roles-and-seed-separation.md)

### Scope and Boundaries
`Afaq-Database-service` is the sole authority for the unified PostgreSQL 15+/16 schema, Prisma migrations, reference-data seeds, database role/view provisioning, backup/restore verification, and CI/CD validation & client publishing for:
1. **`Afaq-backend`** (NestJS / TypeScript, `prisma` / `@prisma/client` pinned at `6.19.2`)
2. **`Afaq-AI-Service`** (FastAPI / Python 3.12, `prisma` / `prisma-client-py` `0.15.0` + `asyncpg` `0.31.x`)

**Explicit Non-Goals:** No HTTP server, no business domain services, no scraping/cleaning runtime workers, and no legacy `cleaned_opportunities` / `ai-schema.prisma` tables.

### Living Artifacts Map

| Artifact | Target Repository Path | Role |
| :--- | :--- | :--- |
| Canonical Prisma Schema | `prisma/schema.prisma` | Single source of truth for all models, enums, relations, and TS client generation |
| Python-Scoped Prisma Schema | `prisma/schema.python.prisma` | Build-generated projection from canonical schema compatible with `prisma-client-py 0.15.0` |
| Ordered SQL Migrations | `prisma/migrations/` | Sequential DDL, PostgreSQL extensions (`citext`, `vector`, `pg_trgm`), partial/GIN/HNSW indexes |
| Reference Seed Runner & Data | `prisma/seeds/` & `prisma/data/` | Idempotent reference taxonomies, `system_settings`, and pinned geographic/academic snapshots |
| Role & View DDL Scripts | `sql/roles/` & `sql/views/` | Idempotent roles (`afaq_migrator`, `afaq_backend_app`, `afaq_ai_app`), grants, and `v_user_profiles_matching` |
| Tooling & Verification Scripts | `scripts/` | Schema convention linter, Python schema projector, backup/restore verifier, TS/Py smoke scripts |
| Published Client Packages | `packages/ts-client/` & `packages/py-client/` | Wrapper/build outputs for `@afaq/db-client` and `afaq-db-client` `(Afaq-Prisma-Clients: dist/ts & dist/py — see ADR 0004)` |
| Automated Test Suite | `tests/` | Schema lint unit tests, migration/drift, seed idempotency, RBAC security, and consumer contract tests |
| CI/CD Pipelines | `.github/workflows/pr-validation.yml`, `release-publish.yml` | Automated schema integrity, Prisma compatibility, component tests, and client publishing |

---

## 2. Target Directory and File Structure

```text
Afaq-Database-service/
├── .github/
│   └── workflows/
│       ├── pr-validation.yml              # PR gate: lint, Prisma version/schema checks, dual-client gen, Postgres tests
│       └── release-publish.yml            # Main/tag gate: deploy migrations to test/staging, backup verify, publish clients
├── docs/
│   └── wiki/
│       └── central-database-foundation/   # Requirements, HLD, LLD, and ADRs
├── prisma/
│   ├── schema.prisma                      # Canonical schema (TypeScript Prisma 6.19.2 target)
│   ├── schema.python.prisma               # Generated/checked Python-compatible projection (prisma-client-py 0.15.0)
│   ├── migrations/
│   │   ├── migration_lock.toml            # provider = "postgresql"
│   │   ├── 20261213000001_baseline_extensions_and_core/migration.sql
│   │   ├── 20261213000002_scraping_and_feature3_cleaning/migration.sql
│   │   └── 20261213000003_views_and_least_privilege_roles/migration.sql
│   ├── data/                              # Pinned JSON/CSV snapshots for countries, cities, institutions, majors
│   └── seeds/
│       ├── seed-reference.ts              # Orchestrates idempotent reference-data upserts
│       ├── seed-dev-fixtures.ts           # Strictly gated (*_test / loopback) dev/test users & fixtures
│       └── loaders/                       # Modular upserters (taxonomies, settings, geo, academic)
├── sql/
│   ├── views/
│   │   └── v_user_profiles_matching.sql   # Non-PII read-only view for Afaq-AI-Service matching
│   └── roles/
│       ├── 01_create_roles.sql            # Idempotent role creation (afaq_migrator, afaq_backend_app, afaq_ai_app)
│       └── 02_grants_and_revokes.sql      # Explicit least-privilege DML grants + REVOKE CREATE + DEFAULT PRIVILEGES
├── scripts/
│   ├── lint-schema.ts                     # AST/text validator for casing, FK delete rules, banned legacy models
│   ├── project-python-schema.ts           # Generates prisma/schema.python.prisma from canonical schema.prisma
│   ├── verify-prisma-versions.sh          # Enforces exact Prisma CLI/client version pins across TS and Python
│   ├── verify-seed-integrity.ts           # Post-seed orphan FK and required baseline key checks
│   ├── backup-and-verify.sh               # pg_dump + restore into ephemeral DB + table/rowcount verification
│   └── smoke/
│       ├── smoke-ts-client.ts             # Compiles & runs typed queries against core + Feature 3 models
│       └── smoke-py-client.py             # Generates/imports prisma-client-py + exercises scraping & asyncpg SQL
├── packages/
│   ├── ts-client/                         # Build config for publishing @afaq/db-client (published to Afaq-Prisma-Clients dist/ts)
│   └── py-client/                         # Build config (pyproject.toml) for Python schema/client artifact
├── tests/
│   ├── unit/
│   │   ├── lint-schema.spec.ts            # Tests schema rules (casing, cascade bans, legacy table bans)
│   │   └── project-python-schema.spec.ts  # Tests stripping of Unsupported("vector") & extensions for Python
│   ├── integration/
│   │   ├── migration-and-drift.spec.ts    # Verifies fresh migration apply + zero drift against schema.prisma
│   │   ├── seed-idempotency.spec.ts       # Runs seed-reference twice and verifies exact counts & zero duplicates
│   │   ├── rbac-permissions.spec.ts       # Positive/negative SQL privilege tests per DB role
│   │   └── consumer-contracts.spec.ts     # Validates Afaq-backend Prisma queries & Feature 3 SKIP LOCKED SQL
│   └── fixtures/
│       └── env-guard.ts                   # Fail-closed *_test DB guard for integration test harness
├── package.json                           # npm, prisma@6.19.2, @prisma/client@6.19.2, tsx/vitest
├── package-lock.json
├── pyproject.toml                         # uv / Python 3.12 + prisma==0.15.0 + asyncpg>=0.31.0 for CI verification
└── prisma.config.ts                       # Prisma 6 config pointing to prisma/schema.prisma & prisma/migrations
```

---

## 3. Structural Code Design (Components, Interfaces, and Patterns)

### Component Diagram

```mermaid
flowchart TB
    subgraph BuildAndValidate["Build & Validation Tooling (TypeScript / Bash)"]
        VersionGuard["PrismaVersionGuard\n(scripts/verify-prisma-versions.sh)"]
        SchemaLinter["SchemaConventionLinter\n(scripts/lint-schema.ts)"]
        PyProjector["PythonSchemaProjector\n(scripts/project-python-schema.ts)"]
        ClientBuilder["ClientArtifactBuilder\n(TS + Py generators)"]
    end

    subgraph RuntimeStewardship["Database Stewardship Modules"]
        SeedOrchestrator["ReferenceSeedOrchestrator\n(prisma/seeds/seed-reference.ts)"]
        SnapshotLoader["SnapshotDataLoader\n(prisma/seeds/loaders/*)"]
        SeedVerifier["SeedIntegrityVerifier\n(scripts/verify-seed-integrity.ts)"]
        RoleProvisioner["RoleAndViewProvisioner\n(sql/roles/*, sql/views/*)"]
        BackupVerifier["BackupRestoreVerifier\n(scripts/backup-and-verify.sh)"]
    end

    subgraph CIGates["CI/CD Pipeline (GitHub Actions)"]
        PRGate["PRValidationWorkflow\n(pr-validation.yml)"]
        ReleaseGate["ReleasePublishWorkflow\n(release-publish.yml)"]
    end

    PRGate --> VersionGuard
    PRGate --> SchemaLinter
    PRGate --> PyProjector
    PRGate --> ClientBuilder
    PRGate --> SeedOrchestrator
    PRGate --> RoleProvisioner
    PRGate --> SeedVerifier

    ReleaseGate --> PRGate
    ReleaseGate --> BackupVerifier
    ReleaseGate --> ClientBuilder
    SeedOrchestrator --> SnapshotLoader
```

### Core Module Interfaces & Signatures

1. **`SchemaConventionLinter` (`scripts/lint-schema.ts`)**
   - `parseModels(schemaSource: string): ParsedModel[]`
   - `validateConventions(models: ParsedModel[]): LintViolation[]`
     - Enforces banned legacy model/table names (`CleanedOpportunity`, `cleaned_opportunities`, `raw_opportunities`).
     - Enforces `snake_case` PostgreSQL `@@map` and `@map` on all multi-word columns.
     - Enforces `camelCase` Prisma fields on `CORE` and `FEATURE3` models, and `snake_case` Prisma fields on `SCRAPING_ONLY` models (`Source`, `SourceConfig`, `ScrapingTemplate`, `ScrapeOperation`, `RawListing`, `RawGrantDetail`, `ApiKey`).
     - Enforces `onDelete: Restrict` (rejects `onDelete: Cascade`) on relations targeting `RawGrantDetail` or `Source -> RawGrantDetail` / `ScrapeOperation -> RawGrantDetail`.
     - Verifies `extensions` block includes `vector` and `citext` (or migration parity).

2. **`PythonSchemaProjector` (`scripts/project-python-schema.ts`)**
   - `projectPythonSchema(canonicalSchema: string): string`
     - Rewrites `generator client` to `provider = "prisma-client-py"`, `recursive_type_depth = 5`.
     - Strips `previewFeatures = ["postgresqlExtensions"]` and `extensions = [...]` from `datasource db` if unsupported by `prisma-client-py 0.15.0`.
     - Excludes or comments out models containing `Unsupported("vector(...)")` (`AiMessageEmbeddings`) and updates reverse relation fields on `Users`, `AiConversations`, `AiMessages` so `prisma-client-py 0.15.0` generates cleanly without touching the tables `Afaq-AI-Service` consumes.
     - Validates via deterministic diff (`--check` mode in CI) that committed `prisma/schema.python.prisma` matches `projectPythonSchema(prisma/schema.prisma)`.

3. **`ReferenceSeedOrchestrator` (`prisma/seeds/seed-reference.ts`)**
   - `runReferenceSeed(prisma: PrismaClient, options: { mode: 'snapshot' | 'refresh'; dryRun?: boolean }): Promise<SeedReport>`
   - All loaders implement `upsert` / `ON CONFLICT DO UPDATE` (or `DO NOTHING` where user-editable) inside bounded batch transactions:
     - `seedTaxonomies(tx)` (`Roles`, `MaritalStatuses`, `EducationLevel`, `SpecialStatuses`, `StandardizedTests`, `LanguagesMaster`, `ProficiencyLevels`, `DocumentTypes`, `NotificationTypes`, `OpportunityType`)
     - `seedSystemSettings(tx)` (includes `cleaning_worker_concurrency = 4` and all `Afaq-backend` settings using `ON CONFLICT DO NOTHING` for mutable runtime values or explicit baseline keys)
     - `seedGeoAndAcademicSnapshots(tx, dataDir)` (`Countries`, `Cities`, `MajorCategories`, `Majors`, `Institutions` from pinned `prisma/data/*.json` so CI never depends on external internet fetches)

4. **`SeedIntegrityVerifier` (`scripts/verify-seed-integrity.ts`)**
   - `verifySeedIntegrity(prisma: PrismaClient): Promise<VerificationSummary>`
     - Checks zero orphan FKs (`cities.country_id`, `institutions.city_id`, `majors.category_id`).
     - Verifies required baseline records exist (`roles` 1..3, `cleaning_worker_concurrency` in `system_settings`, at least 1 active `opportunity_types` row).

### Design Patterns Applied
- **Single Canonical Source + Projection Adapter:** `prisma/schema.prisma` is the single hand-edited schema; `schema.python.prisma` is deterministically derived and verified in CI (`--check`), preventing dual-maintenance drift while isolating `prisma-client-py 0.15.0` engine limitations.
- **Idempotent Upsert & Pinned Snapshots:** Reference seeders read local committed JSON snapshots in `prisma/data/` rather than live external HTTP endpoints during CI/deploy, guaranteeing deterministic offline reproducibility.
- **Fail-Closed Environment Guard:** Any dev/test fixture runner (`seed-dev-fixtures.ts`, integration tests) aborts immediately unless `DATABASE_URL` resolves to loopback (`localhost`/`127.0.0.1`/`::1`) and targets a database name ending in `_test`.

---

## 4. Physical Database Schema and Migration Plan

### Consolidated Table Inventory

The canonical schema unifies **4 domain groups** in PostgreSQL 16 (`pgvector/pgvector:pg16`):

1. **Core Application & Reference Tables (from `Afaq-backend/prisma/schema.prisma`):**
   - `users`, `roles`, `user_roles`, `oauth_identities`, `invitations`, `subscriptions`, `payments`, `notifications`
   - `user_profiles`, `user_special_statuses`, `user_target_degrees`, `user_target_majors`, `user_target_institutions`, `user_educations`, `user_languages`, `user_test_results`, `documents`
   - `countries`, `cities`, `institutions`, `major_categories`, `majors`, `education_levels`, `marital_statuses`, `special_statuses`, `standardized_tests`, `languages_master`, `proficiency_levels`, `document_types`, `notification_types`
   - `system_settings`, `change_log`, `saved_opportunities`
   - `draft_spaces`, `draft_pages`, `draft_page_versions`, `draft_attachments`, `draft_tags`, `draft_page_tags`, `draft_templates`, `ai_conversations`, `ai_messages`, `ai_configs`, `ai_message_embeddings` (`vector(384)`), `ai_edit_proposals`
   - **Required Delta on Core Models:**
     - Add reverse relation lists on `LanguagesMaster`, `Institutions`, `Countries`, `Cities`, `EducationLevel`, `Majors`, `SpecialStatuses`, and `Users` (`reviewedOpportunities`, `matchScores`).
     - Update `SavedOpportunities.opportunityId` (`UUID`, `NOT NULL`) with FK -> `opportunities(id)` (`ON DELETE CASCADE`) after legacy data audit.

2. **Scraping & Service Auth Tables (from `Afaq-AI-Service/prisma/schema.prisma`, preserving `snake_case` fields):**
   - `sources`, `source_configs`, `scraping_templates`, `scrape_operations`, `raw_listings`, `raw_grant_details`, `api_keys`
   - **Required Delta on Scraping Models:**
     - Change `Source -> RawGrantDetail` and `ScrapeOperation -> RawGrantDetail` from `ON DELETE CASCADE` to `ON DELETE RESTRICT` ([ADR 0001](https://github.com/Afaq-Project/Afaq-Architecture/blob/main/adr/0002-database-ownership-and-schema-conventions.md)).

3. **Feature 3 Cleaning & Canonical Opportunities (from `central_db_pr_schema_delta.prisma` & `central_db_migration_draft.sql`):**
   - Enums: `cleaning_processing_status` (`PENDING`, `PROCESSING`, `COMPLETED`, `FAILED`), `input_classification` (`COMPLETE`, `INCOMPLETE`, `INVALID`), `opportunity_cleaning_status` (`COMPLETE`, `INCOMPLETE`), `cleaning_result_outcome` (`COMPLETE`, `INCOMPLETE`, `FAILURE`), `opportunity_publication_status` (`DRAFT`, `PUBLISHED`, `ARCHIVED`).
   - `opportunity_types`: `id UUID PK`, `code VARCHAR(50) UNIQUE NOT NULL`, `name_en VARCHAR(100) NOT NULL`, `name_ar VARCHAR(100) NOT NULL`, `is_active BOOLEAN NOT NULL DEFAULT TRUE`.
   - `opportunity_cleaning_states`: `id UUID PK`, `raw_grant_detail_id UUID UNIQUE NOT NULL REFERENCES raw_grant_details(id) ON DELETE RESTRICT`, `processing_status`, `input_classification`, `missing_fields TEXT[]`, `classification_diagnostics JSONB`, `retry_count INT CHECK (retry_count >= 0)`, `max_retries INT CHECK (max_retries > 0)`, `claim_token UUID`, `fencing_version BIGINT CHECK (fencing_version >= 0)`, `lease_owner VARCHAR(128)`, `lease_expires_at TIMESTAMPTZ(6)`, `heartbeat_at TIMESTAMPTZ(6)`, `last_error_code VARCHAR(64)`, `last_error_message VARCHAR(512)`, `assessed_at`, `started_at`, `completed_at`, `created_at`, `updated_at`.
   - `opportunities`: `id UUID PK`, `raw_grant_detail_id UUID UNIQUE NOT NULL REFERENCES raw_grant_details(id) ON DELETE RESTRICT`, `source_id UUID NOT NULL REFERENCES sources(id) ON DELETE RESTRICT`, `opportunity_group_id UUID`, `language_id UUID REFERENCES languages_master(id) ON DELETE RESTRICT`, `provider_institution_id UUID REFERENCES institutions(id) ON DELETE RESTRICT`, `opportunity_type_id UUID REFERENCES opportunity_types(id) ON DELETE RESTRICT`, `title TEXT`, `description TEXT`, `eligibility_text TEXT`, `application_url TEXT`, `source_url TEXT NOT NULL`, `funding_amount DECIMAL(18,2) CHECK (funding_amount IS NULL OR funding_amount >= 0)`, `funding_currency_code CHAR(3) CHECK (funding_currency_code IS NULL OR funding_currency_code ~ '^[A-Z]{3}$')`, `funding_description TEXT`, `deadline TIMESTAMPTZ(6)`, `is_remote BOOLEAN`, `cleaning_status opportunity_cleaning_status NOT NULL`, `publication_status opportunity_publication_status NOT NULL DEFAULT 'DRAFT'`, `is_human_reviewed BOOLEAN NOT NULL DEFAULT FALSE`, `reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL`, `reviewed_at TIMESTAMPTZ(6)`, `content_hash VARCHAR(64)`, `created_at`, `updated_at`.
   - `cleaning_results`: `id UUID PK`, `raw_grant_detail_id UUID UNIQUE NOT NULL REFERENCES raw_grant_details(id) ON DELETE RESTRICT`, `completed_opportunity_id UUID UNIQUE REFERENCES opportunities(id) ON DELETE RESTRICT`, `outcome cleaning_result_outcome NOT NULL`, `input_contract_version VARCHAR(50)`, `failure_stage VARCHAR(32)`, `failure_code VARCHAR(64)`, `error_reasons JSONB`, `diagnostics JSONB`, `completed_at TIMESTAMPTZ(6) NOT NULL`, `created_at`, plus `CONSTRAINT chk_cleaning_results_outcome_opportunity`.
   - Junction Tables (composite PK `(opportunity_id, <ref_id>)`, `ON DELETE CASCADE` from `opportunities`, `ON DELETE RESTRICT` from reference table): `opportunity_countries`, `opportunity_cities`, `opportunity_education_levels`, `opportunity_majors`, `opportunity_special_statuses`.

4. **Matching & Views:**
   - `match_scores`: `id UUID PK`, `user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE`, `opportunity_id UUID NOT NULL REFERENCES opportunities(id) ON DELETE CASCADE`, `score_pct INT NOT NULL`, `score_breakdown JSONB`, `calculation_version INT`, `calculated_at`, `created_at`, `updated_at`, `UNIQUE (user_id, opportunity_id)`.
   - `v_user_profiles_matching` (SQL View): exposes `user_id`, `education_level_id`, `country_of_residence_id`, `current_city_id`, `nationality_id`, `marital_status_id`, `gender`, `is_matchable`, `matching_version`, `experiences` (explicitly omits `email`, `phone`, `date_of_birth`, `first_name`, `last_name`, `profile_photo_url`, `bio`).

### Indexing Strategy

| Index | Table & Definition | Query Pattern Served |
| :--- | :--- | :--- |
| `idx_ocs_claim_eligible` | `opportunity_cleaning_states (processing_status, lease_expires_at) WHERE processing_status IN ('PENDING', 'PROCESSING')` | Atomic `FOR UPDATE OF ocs SKIP LOCKED` claim & lease reclaim |
| `idx_ocs_classification` | `opportunity_cleaning_states (input_classification)` | Input quality reporting |
| `idx_so_completed_reconciliation` | `scrape_operations (status, completed_at) WHERE status IN ('completed', 'partial')` | 30-minute reconciliation sweep |
| `idx_opp_source_pub` | `opportunities (source_id, publication_status)` | Source-scoped listing & publication queries |
| `idx_opp_pub_deadline` | `opportunities (publication_status, deadline)` | Public active-opportunity filtering in `Afaq-backend` |
| `idx_opp_group_id` | `opportunities (opportunity_group_id) WHERE opportunity_group_id IS NOT NULL` | Multi-language opportunity grouping |
| `idx_opp_content_hash` | `opportunities (content_hash) WHERE content_hash IS NOT NULL` | Deduplication lookup (non-unique) |
| `idx_opp_title_trgm` / `idx_opp_desc_trgm` | `opportunities USING GIN (title gin_trgm_ops)` / `(description gin_trgm_ops)` | `ILIKE` / trigram text search replacing `ai-indexes.sql` |
| `idx_cr_outcome_raw` | `cleaning_results (outcome, raw_grant_detail_id)` | Operation completion & outcome aggregation |
| `idx_match_scores_user_score` / `idx_match_scores_user_calc` | `match_scores (user_id, score_pct DESC)` / `(user_id, calculated_at DESC)` | `Afaq-backend` ranked recommendations pagination |
| `idx_ai_message_embeddings_hnsw` | `ai_message_embeddings USING hnsw (embedding vector_cosine_ops)` | Feature 11 semantic memory retrieval |

### Schema Evolution & Baseline Migration Plan
- **Initial Migration Ordering (Greenfield Central DB):**
  1. `20261213000001_baseline_extensions_and_core`: `CREATE EXTENSION IF NOT EXISTS citext, vector, pg_trgm;` -> enums -> core reference/auth/profile/drafts/AI-assistant tables (without `saved_opportunities` FK yet if ordered before `opportunities`, or add `saved_opportunities` FK in migration 2).
  2. `20261213000002_scraping_and_feature3_cleaning`: `sources`, `source_configs`, `scraping_templates`, `scrape_operations`, `raw_listings`, `raw_grant_details`, `api_keys` -> Feature 3 enums & tables -> `match_scores` -> `saved_opportunities` FK -> partial/GIN/HNSW indexes -> `cleaning_worker_concurrency` default setting.
  3. `20261213000003_views_and_least_privilege_roles`: `v_user_profiles_matching` view + non-destructive role grant baseline (parameterized or separated per environment in `sql/roles/`).
- **Future Evolution Rules (Expand-and-Contract):** All subsequent PRs must produce additive migrations first (nullable columns / new tables), publish updated clients, roll out consumers, and only drop deprecated columns/tables in a later follow-up PR.
- **Cutover of Pre-Existing Environments `[Assumed - Confirm Existing Data]`:** Before running against any pre-existing `afaq_test` or production database, take a `pg_dump`, run an audit query for orphan `saved_opportunities.opportunity_id` rows, and use `prisma migrate resolve` / reconciled baseline rather than blind `migrate deploy`.

---

## 5. Granular Interfaces, Permissions & Error Catalog

### CLI & Package Contracts

| Command / Artifact | Interface / Signature | Consumer / Purpose |
| :--- | :--- | :--- |
| `npm run db:lint` | `tsx scripts/lint-schema.ts` | Validates Prisma conventions, casing rules, banned legacy tables, delete rules |
| `npm run db:version:check` | `bash scripts/verify-prisma-versions.sh` | Verifies `prisma` == `6.19.2` and `prisma-client-py` == `0.15.0` pins |
| `npm run db:py:sync` | `tsx scripts/project-python-schema.ts [--check]` | Generates or verifies `prisma/schema.python.prisma` |
| `npm run db:migrate:deploy` | `prisma migrate deploy` | Applies ordered migrations via `afaq_migrator` |
| `npm run db:seed:ref` | `tsx prisma/seeds/seed-reference.ts` | Runs idempotent reference-data upserts from `prisma/data/` |
| `npm run db:verify` | `tsx scripts/verify-seed-integrity.ts` | Verifies zero orphan FKs & mandatory settings |
| `npm run db:roles:apply` | `psql "$MIGRATOR_DATABASE_URL" -f sql/roles/...` | Applies least-privilege roles, grants, and view permissions |
| `@afaq/db-client` | Published TS package (`PrismaClient` + types) | Consumed by `Afaq-backend` (`PrismaService`) `(Afaq-Prisma-Clients: dist/ts & dist/py — see ADR 0004)` |
| `afaq-db-client` | Published Python schema / wheel (`prisma-client-py`) | Consumed by `Afaq-AI-Service` (`prisma generate` or wheel install) `(Afaq-Prisma-Clients: dist/ts & dist/py — see ADR 0004)` |

### Explicit Database Permission Matrix

| Role | `SELECT` | `INSERT / UPDATE / DELETE` | `DDL / Extensions` | Explicitly Denied (`REVOKE ALL`) |
| :--- | :--- | :--- | :--- | :--- |
| `afaq_migrator` | All tables | Reference seed tables (`roles`, `countries`, `system_settings`, etc.) | **Full** (`CREATE`, `ALTER`, `DROP`, `CREATE EXTENSION`) | Never used in app containers |
| `afaq_backend_app` | All reference tables, `opportunities`, `opportunity_*`, `match_scores`, core tables | Core user, auth, profile, document, billing, notification, draft, AI assistant, `saved_opportunities`, `change_log`, `ai_configs`, `system_settings` | **None** | `sources`, `source_configs`, `scraping_templates`, `scrape_operations`, `raw_listings`, `raw_grant_details`, `opportunity_cleaning_states`, `cleaning_results`, `api_keys` |
| `afaq_ai_app` | Reference tables, `system_settings`, `v_user_profiles_matching`, `user_educations`, `user_languages`, `user_test_results`, `user_special_statuses`, `user_target_*` | `sources`, `source_configs`, `scraping_templates`, `scrape_operations`, `raw_listings`, `raw_grant_details`, `opportunity_cleaning_states`, `cleaning_results`, `opportunities`, `opportunity_*`, `match_scores`; `api_keys` (`SELECT` + `UPDATE(last_used_at)` only) | **None** | `users`, `oauth_identities`, `ai_configs`, `payments`, `subscriptions`, `documents`, `invitations`, `notifications`, `draft_*`, `ai_conversations`, `ai_messages`, `ai_message_embeddings`, `ai_edit_proposals`, `saved_opportunities` |

### Custom Error Catalog

| Error Code | Trigger Condition | Exit / Status | Retryable | Behavior |
| :--- | :--- | :--- | :--- | :--- |
| `ERR_PRISMA_VERSION_MISMATCH` | Installed Prisma CLI/client or lockfile drifts from `6.19.2` / `0.15.0` | Exit `1` (CI fail) | No | Abort before schema generation |
| `ERR_SCHEMA_CONVENTION_VIOLATION` | Legacy model, wrong field casing, or `Cascade` to `RawGrantDetail` detected | Exit `1` (CI fail) | No | Print file/line/model violation and fail PR |
| `ERR_PY_SCHEMA_DRIFT` | `schema.python.prisma` differs from `project-python-schema.ts` output | Exit `1` (CI fail) | No | Fail PR; instruct running `npm run db:py:sync` |
| `ERR_SCHEMA_MIGRATION_DRIFT` | `prisma migrate diff` detects discrepancy between `migrations/` and `schema.prisma` | Exit `2` (CI fail) | No | Block merge until migration matches schema |
| `ERR_DB_ENV_UNSAFE` | Dev/test fixture runner targets non-loopback host or DB not ending in `_test` | Exit `1` (Abort) | No | Fail closed prior to any DB connection |
| `ERR_SEED_ORPHAN_FK` | Post-seed check detects invalid parent FK or missing baseline key | Exit `1` (CI fail) | No | Roll back/fail deployment gate |
| `ERR_RBAC_PRIVILEGE_LEAK` | Role security test succeeds in forbidden table `SELECT`/`INSERT` or `DDL` | Exit `1` (CI fail) | No | Fail security gate; block release |
| `ERR_RESTORE_VERIFY_FAILED` | Backup restore check fails checksum/table count/smoke query | Exit `1` (Abort) | Yes (infra) | Halt production cutover; preserve prior state |

---

## 6. CI/CD Validation Pipeline & Component Testing Design

### CI Pipeline Architecture (`pr-validation.yml` & `release-publish.yml`)

```mermaid
flowchart TD
    PR["Pull Request -> main"] --> J1["Job 1: Static & Prisma Version Gate\n- verify-prisma-versions.sh (6.19.2 / 0.15.0)\n- npx prisma format --check & validate\n- npm run db:lint (casing, Cascade, legacy checks)\n- npm run db:py:sync --check"]
    J1 --> J2["Job 2: Dual-Client Compatibility Gate\n- npx prisma generate (TS 6.19.2)\n- smoke-ts-client.ts (tsc --noEmit)\n- uv run prisma generate --schema=prisma/schema.python.prisma (0.15.0)\n- smoke-py-client.py (import & type check)"]
    J1 --> J3["Job 3: Unit Tests\n- vitest unit (lint-schema, python projector)"]
    J2 --> J4["Job 4: Ephemeral Postgres Integration & Security Gate\nService: pgvector/pgvector:pg16\n1. prisma migrate deploy (afaq_migrator)\n2. prisma migrate diff (zero drift check)\n3. sql/roles/ + sql/views/ apply\n4. seed-reference.ts x2 (idempotency) + verify-seed-integrity.ts\n5. rbac-permissions.spec.ts (role isolation)\n6. consumer-contracts.spec.ts (TS + Python + asyncpg SKIP LOCKED)"]
    J3 --> Gate["PR Merge Gate"]
    J4 --> Gate
    Gate -->|"On merge/tag -> release-publish.yml"| Rel["Job 5: Release & Publish\n- Backup & restore drill (staging)\n- Publish TS @afaq/db-client & Py artifact"]
```

### Key Algorithms: CI Checks

1. **Zero-Drift Gate (`Job 4`, Step 2):**
   - Apply all `prisma/migrations/` onto a brand-new `pgvector/pgvector:pg16` database.
   - Execute:
     ```bash
     npx prisma migrate diff \
       --from-migrations prisma/migrations \
       --to-schema-datamodel prisma/schema.prisma \
       --shadow-database-url "$SHADOW_DATABASE_URL" \
       --exit-code
     ```
   - Exit code `0` proves `migrations/` reproduces `schema.prisma` byte-for-byte; exit code `2` raises `ERR_SCHEMA_MIGRATION_DRIFT`.

2. **Python Client Compatibility Gate (`Job 2`):**
   - Pinned `uv` environment (`prisma==0.15.0`, `asyncpg>=0.31.0`) executes `uv run prisma generate --schema=prisma/schema.python.prisma` and imports generated models (`Source`, `RawGrantDetail`, `Opportunity`, `OpportunityCleaningState`, `CleaningResult`, `MatchScore`, `ApiKey`).
   - Ensures `Afaq-AI-Service` never receives a client version incompatible with Prisma 6 schema syntax.

---

## 7. Internal Execution Flow (PR Validation to Release)

```mermaid
sequenceDiagram
    actor Dev as Developer
    participant GH as GitHub Actions (pr-validation)
    participant PG as Ephemeral PostgreSQL (pgvector:pg16)
    participant TS as TS Client (6.19.2)
    participant PY as Py Client (0.15.0)
    participant Reg as Package Registry

    Dev->>GH: Open PR modifying prisma/schema.prisma + migrations/
    GH->>GH: Run verify-prisma-versions.sh & lint-schema.ts
    alt Schema or version rule fails
        GH-->>Dev: Fail with ERR_SCHEMA_CONVENTION_VIOLATION / ERR_PRISMA_VERSION_MISMATCH
    else Static checks pass
        GH->>TS: prisma generate && tsc --noEmit (smoke-ts-client)
        GH->>PY: uv run prisma generate --schema=schema.python.prisma && smoke-py-client
        GH->>PG: Connect as afaq_migrator -> prisma migrate deploy
        GH->>PG: prisma migrate diff --exit-code (verify zero drift)
        GH->>PG: Apply sql/views/ & sql/roles/
        GH->>PG: Run seed-reference.ts twice + verify-seed-integrity.ts
        GH->>PG: Run rbac-permissions.spec.ts (afaq_backend_app & afaq_ai_app)
        GH->>PG: Run consumer-contracts.spec.ts (Backend queries + AI asyncpg SKIP LOCKED)
        alt Any migration, seed, RBAC, or contract test fails
            GH-->>Dev: Block merge with specific error code
        else All gates green
            GH-->>Dev: PR Approved for Merge
        end
    end
    Dev->>GH: Merge to main / Tag release
    GH->>Reg: Publish versioned TS & Python Prisma Client artifacts
```

---

## 8. Concurrency, Consistency, and Transaction Management

- **Migration Concurrency:** Prisma `migrate deploy` acquires PostgreSQL advisory locks inside `_prisma_migrations`, serializing concurrent CI/deploy runs. Additionally, GitHub Actions configures workflow-level `concurrency` (`cancel-in-progress: false` on `release-publish.yml` to never interrupt an active migration!).
- **Seed Transaction Boundaries:** `seed-reference.ts` executes each logical taxonomy/dataset loader inside `prisma.$transaction(..., { timeout: 30000 })`, and chunks large snapshots (`countries`, `cities`, `institutions`, `majors`) into deterministic batches (e.g., 500 rows/tx) so partial failures roll back cleanly without leaving orphan parent/child mismatches.
- **Role Grant Atomicity:** `01_create_roles.sql` and `02_grants_and_revokes.sql` wrap grants inside `BEGIN; ... COMMIT;` and apply `ALTER DEFAULT PRIVILEGES FOR ROLE afaq_migrator IN SCHEMA public REVOKE ALL ON TABLES FROM afaq_backend_app, afaq_ai_app;`.

---

## 9. Exception Handling, Security, and Resilience

- **Credential & URL Hygiene:** CI uses ephemeral service-container credentials only; production `MIGRATOR_DATABASE_URL` lives exclusively in protected GitHub Environment secrets requiring manual approval `[Assumed - Confirm Environment Protection]`. Scripts never log connection strings.
- **Fail-Closed Test Seeders:** `seed-dev-fixtures.ts` enforces the same loopback + `*_test` regex validation as `Afaq-AI-Service/scripts/seed_cleaning_test_db.py`, preventing accidental test-user insertion into staging or production.
- **Backup & Rollback Resilience:** `scripts/backup-and-verify.sh` executes `pg_dump --format=custom` prior to any staging/production `prisma migrate deploy` and validates restore viability on a scratch database before cutover. Because all schema changes follow expand-and-contract, application rollbacks remain compatible with the expanded schema.

---

## 10. Testing Strategy (Unit, Integration, Security, and Contract Scenarios)

| Category | Test Scenario | Target File | Expected Assertion |
| :--- | :--- | :--- | :--- |
| **Unit — Schema Lint** | Reject `CleanedOpportunity`, wrong casing (`RawGrantDetail.sourceId` vs `source_id`), or `onDelete: Cascade` toward `RawGrantDetail` | `tests/unit/lint-schema.spec.ts` | Fails with `ERR_SCHEMA_CONVENTION_VIOLATION` and exact model/field name |
| **Unit — Py Projection** | Strip `Unsupported("vector(384)")` & `postgresqlExtensions` cleanly while retaining all AI/cleaning models | `tests/unit/project-python-schema.spec.ts` | Projected schema matches golden snapshot and parses cleanly |
| **Integration — Drift & Extensions** | Apply all migrations to blank `pgvector/pgvector:pg16`, verify `citext`/`vector`/`pg_trgm`, run `prisma migrate diff --exit-code` | `tests/integration/migration-and-drift.spec.ts` | Exit code `0`; all expected partial, GIN, and HNSW indexes exist |
| **Integration — Seed Idempotency** | Run `seed-reference.ts` twice consecutively and run `verify-seed-integrity.ts` | `tests/integration/seed-idempotency.spec.ts` | Row counts identical between run 1 & run 2; zero duplicate rows or orphan FKs |
| **Security — Backend RBAC** | Connect as `afaq_backend_app`: read `opportunities`/`match_scores`, write `saved_opportunities`, attempt `SELECT` on `api_keys`/`raw_grant_details` and `CREATE TABLE` | `tests/integration/rbac-permissions.spec.ts` | Allowed ops succeed; forbidden `SELECT` and `DDL` fail with PostgreSQL `permission denied` (`42501`) |
| **Security — AI RBAC & PII** | Connect as `afaq_ai_app`: read `v_user_profiles_matching`, write `opportunity_cleaning_states`/`opportunities`, attempt `SELECT` on `users`/`payments`/`ai_configs`/`user_profiles.email` and `CREATE TABLE` | `tests/integration/rbac-permissions.spec.ts` | Allowed ops succeed; direct PII/auth/billing reads and `DDL` fail with `42501` |
| **Contract — TS Consumer (`Afaq-backend`)** | Execute representative Prisma queries (`opportunities` + junction filters, `match_scores` sorted pagination, `saved_opportunities` upsert) using generated TS client | `tests/integration/consumer-contracts.spec.ts` | Queries compile under `tsc --noEmit` and return expected shapes |
| **Contract — Py Consumer (`Afaq-AI-Service`)** | Execute `prisma-client-py` scraping queries (`Source`, `RawGrantDetail`, `ApiKey`) and raw `asyncpg` Feature 3 queries (`SELECT ... FOR UPDATE OF ocs SKIP LOCKED`, fencing update, `cleaning_results` insert) | `tests/integration/consumer-contracts.spec.ts` | Both `prisma-client-py` and `asyncpg` execute without column/type/constraint errors |
| **Resilience — Env Guard** | Run `seed-dev-fixtures.ts` with remote host or non-`_test` DB name | `tests/unit/` or `tests/integration/` | Aborts immediately with `ERR_DB_ENV_UNSAFE` before opening connection |
