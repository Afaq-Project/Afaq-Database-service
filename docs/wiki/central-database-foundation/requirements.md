# Central Database Service — Requirements (`feature/central-database-foundation`)

- **Branch:** `feature/central-database-foundation`
- **Status:** Draft
- **Governing Decision:** [ADR 0003 (Afaq-AI-Service)](../../../Afaq-AI-Service/docs/wiki/قرارات/ADR%200003%20مستودع%20مركزي%20لإدارة%20قاعدة%20البيانات.md) — Central repository as the sole authority for the shared PostgreSQL schema, migrations, reference data, roles, and generated Prisma Client artifacts.

---

## 1. Purpose & Scope

`Afaq-Database-service` is a dedicated infrastructure/data-stewardship repository (not an application runtime). It owns the unified PostgreSQL schema, ordered Prisma migration stream, reference-data seeds, database role/permission definitions, and CI/CD publishing of generated Prisma Client artifacts for the two consuming services:

1. **`Afaq-backend`** (NestJS / TypeScript, `@prisma/client`)
2. **`Afaq-AI-Service`** (FastAPI / Python, `prisma-client-py` + `asyncpg`)

### In Scope
- Unified canonical `schema.prisma` consolidating:
  - Core backend tables (auth, profiles, reference tables, drafts, AI assistant, billing, notifications, `system_settings`, `change_log`, `saved_opportunities`).
  - Scraping & AI auth tables (`sources`, `source_configs`, `scraping_templates`, `scrape_operations`, `raw_listings`, `raw_grant_details`, `api_keys`).
  - Feature 3 cleaning & normalized opportunity tables (`opportunity_cleaning_states`, `opportunities`, `cleaning_results`, `opportunity_types`, `opportunity_countries`, `opportunity_cities`, `opportunity_education_levels`, `opportunity_majors`, `opportunity_special_statuses`).
  - Matching results (`match_scores`, targeting `opportunities.id`).
- Single ordered `migrations/` stream managing PostgreSQL extensions (`citext`, `vector`, `pg_trgm`) and all DDL.
- Idempotent reference-data seeding (separated from dev/test user and synthetic fixture seeds).
- Least-privilege PostgreSQL role definitions (`afaq_migrator`, `afaq_backend_app`, `afaq_ai_app`).
- Backup/restore verification tooling and CI/CD workflows to validate migrations and publish client packages.

### Out of Scope
- Application business logic, HTTP APIs, scraping workers, or cleaning workers.
- Carrying forward obsolete `cleaned_opportunities` or `Afaq-backend/prisma/ai-schema.prisma` models (superseded by Feature 3's `opportunities` schema).
- Automated production cutover without backup/restore verification and explicit sign-off.

---

## 2. Functional Requirements

### FR-1: Single Source of Truth for Schema & Migrations
- **FR-1.1:** Maintain a single canonical `schema.prisma` and ordered `migrations/` directory in `Afaq-Database-service`.
- **FR-1.2:** Consuming services (`Afaq-backend`, `Afaq-AI-Service`) must not maintain independent `schema.prisma` files, `migrations/` directories, or execute `prisma migrate` / `prisma db push`.
- **FR-1.3:** All PostgreSQL extensions required by consumers (`citext`, `vector` / `pgvector`, `pg_trgm`) must be provisioned via the central migration stream.

### FR-2: Conflict Resolution & Backward Compatibility
- **FR-2.1 (Canonical Opportunities):** Replace obsolete `cleaned_opportunities` with Feature 3's `opportunities`, `opportunity_types`, and 5 reference junction tables (`opportunity_countries`, `opportunity_cities`, `opportunity_education_levels`, `opportunity_majors`, `opportunity_special_statuses`), and point `match_scores.opportunity_id` to `opportunities(id)`.
- **FR-2.2 (`saved_opportunities` Alignment):** Align `saved_opportunities.opportunity_id` with `opportunities(id)` after auditing/cleaning any legacy UUIDs (or explicitly scoping FK enforcement around `external_source`).
- **FR-2.3 (Audit & Reviewer Integrity):** Link `opportunities.reviewed_by` to `users(id)` (`ON DELETE SET NULL`) and preserve `change_log` for human-review auditing and `system_settings` (`cleaning_worker_concurrency`, default `4`, range `1..32`).
- **FR-2.4 (Referential Integrity & Delete Policy):** Standardize `ON DELETE RESTRICT` on `sources -> raw_grant_details` and `scrape_operations -> raw_grant_details` to align with Feature 3's `RESTRICT` constraints on `opportunity_cleaning_states`, `opportunities`, and `cleaning_results`.
- **FR-2.5 (Field Casing Compatibility):** Preserve `camelCase` + `@map("snake_case")` on core backend, Feature 3, and `MatchScore` models; retain `snake_case` Prisma field names on scraping-only models (`Source`, `SourceConfig`, `ScrapingTemplate`, `ScrapeOperation`, `RawListing`, `RawGrantDetail`, `ApiKey`) so `Afaq-AI-Service` Python repositories remain compatible without code refactoring.
- **FR-2.6 (`content_hash` Indexing):** Use a non-unique partial index (`WHERE content_hash IS NOT NULL`) on `opportunities(content_hash)` per Feature 3's migration draft.

### FR-3: Reference-Data Seeding Separation
- **FR-3.1:** Idempotently seed system reference data from `Afaq-Database-service`:
  - Taxonomies & lookups: `roles`, `marital_statuses`, `education_levels`, `special_statuses`, `standardized_tests`, `languages_master`, `proficiency_levels`, `document_types`, `notification_types`, `opportunity_types`.
  - Baseline `system_settings` (including `cleaning_worker_concurrency`).
  - Geographic & academic datasets: `countries`, `cities`, `major_categories`, `majors`, `institutions` (with deterministic/snapshot support for CI).
- **FR-3.2:** Strictly exclude dev/test user accounts (e.g., hardcoded admin/test user passwords) and synthetic scraping/cleaning test fixtures from production seeds. Dev/test fixtures must remain gated behind loopback + `*_test` database safety checks.

### FR-4: Client Generation & Consumption
- **FR-4.1:** Publish/provide a unified TypeScript `@prisma/client` artifact for `Afaq-backend` (replacing both its main client and legacy `@prisma/ai-client`).
- **FR-4.2:** Provide a Python `prisma-client-py` (`0.15.0`+) compatible schema/generation path for `Afaq-AI-Service` (verifying or isolating `pgvector` / `postgresqlExtensions` syntax that `prisma-client-py` may not support).
- **FR-4.3:** Ensure all PostgreSQL table/column names remain compatible with `Afaq-AI-Service`'s raw `asyncpg` queries in `cleaning_repository.py`.

---

## 3. Non-Functional Requirements

### NFR-1: Security & Least-Privilege Access Control
- **NFR-1.1:** Application runtime roles (`afaq_backend_app`, `afaq_ai_app`) must have **zero DDL privileges** (`REVOKE CREATE ON SCHEMA public`).
- **NFR-1.2:** `REVOKE ALL` by default (`ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL`) so new tables are never exposed implicitly.
- **NFR-1.3:** `afaq_backend_app` must be explicitly denied (`REVOKE ALL`) access to scraping/cleaning/auth-key tables (`sources`, `source_configs`, `scraping_templates`, `scrape_operations`, `raw_listings`, `raw_grant_details`, `opportunity_cleaning_states`, `cleaning_results`, `api_keys`), and have `SELECT`-only access on `opportunities`, `opportunity_*`, and `match_scores`.
- **NFR-1.4:** `afaq_ai_app` must be explicitly denied access to PII/auth/billing/private tables (`users`, `oauth_identities`, `ai_configs`, `payments`, `subscriptions`, `documents`, `invitations`, `notifications`, `draft_*`, `ai_conversations`, `ai_messages`, `ai_message_embeddings`, `ai_edit_proposals`, `saved_opportunities`), and restricted to non-PII columns (or a read-only view) when reading `user_profiles` for matching.
- **NFR-1.5:** Only the CI/CD migrator role (`afaq_migrator`) holds DDL and seed write privileges.

### NFR-2: Reliability, Concurrency & Operational Safety
- **NFR-2.1:** Preserve partial indexes required by Feature 3's atomic `SELECT ... FOR UPDATE OF ocs SKIP LOCKED` claims (`idx_ocs_claim_eligible`) and 30-minute reconciliation sweeps (`idx_so_completed_reconciliation`), as well as `HNSW` vector indexes (`idx_ai_message_embeddings_hnsw`) and `pg_trgm` search indexes.
- **NFR-2.2:** Support isolated `*_test` database provisioning for integration tests during active development without touching production until cutover.
- **NFR-2.3:** Provide backup/restore scripts and tested rollback procedures prior to production migration.
