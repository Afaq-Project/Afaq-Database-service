# ADR 0002: Least-Privilege Database Roles and Seed Separation

- **Status:** Accepted
- **Date:** 2026-12-13
- **Context Branch:** `feature/central-database-foundation`

---

## Context

In the current service setups:
- `Afaq-backend/prisma/seed.ts` mixes production reference data (`Roles`, `SystemSettings`, `LanguagesMaster`, `EducationLevel`, etc.) with hardcoded dev/test user accounts (`admin@levora.app`, `user1..3@levora.app`), and `docker-entrypoint.sh` executes both `prisma migrate deploy` and `prisma db seed` at application startup.
- `Afaq-AI-Service/scripts/create_readonly_user.sql` is outdated (references obsolete `cleaned_opportunities` and `raw_opportunities`), and service `.env.example` files assume broad database credentials.
- Consolidating both services into one PostgreSQL database exposes sensitive tables (`users`, `oauth_identities`, `ai_configs`, `payments`, `api_keys`, `raw_grant_details`) to unintended cross-service access unless strict role isolation is enforced.

---

## Decision

### 1. Three-Role PostgreSQL Access Model
All application roles have **zero DDL privileges** (`REVOKE CREATE ON SCHEMA public`) and default privileges revoked (`ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL`):

1. **`afaq_migrator` (CI/CD Pipeline Only):**
   - Owns DDL (`CREATE`, `ALTER`, `DROP`, extension management) and executes reference-data seeds. Never mounted into `Afaq-backend` or `Afaq-AI-Service` runtime containers.

2. **`afaq_backend_app` (`Afaq-backend` Runtime):**
   - **DML (`SELECT, INSERT, UPDATE, DELETE`):** Core user, auth, profile, document, billing, notification, draft, AI assistant, `saved_opportunities`, `change_log`, `ai_configs`, and `system_settings` tables.
   - **`SELECT` Only:** All reference tables + `opportunities`, `opportunity_countries`, `opportunity_cities`, `opportunity_education_levels`, `opportunity_majors`, `opportunity_special_statuses`, and `match_scores`.
   - **Explicitly Denied (`REVOKE ALL`):** `sources`, `source_configs`, `scraping_templates`, `scrape_operations`, `raw_listings`, `raw_grant_details`, `opportunity_cleaning_states`, `cleaning_results`, and `api_keys`.

3. **`afaq_ai_app` (`Afaq-AI-Service` Runtime):**
   - **DML (`SELECT, INSERT, UPDATE, DELETE`):** `sources`, `source_configs`, `scraping_templates`, `scrape_operations`, `raw_listings`, `raw_grant_details`, `opportunity_cleaning_states`, `cleaning_results`, `opportunities`, `opportunity_*` junction tables, and `match_scores`.
   - **`SELECT` + Scoped `UPDATE(last_used_at)`:** `api_keys`.
   - **`SELECT` Only:** Reference tables (`countries`, `cities`, `institutions`, `majors`, `major_categories`, `education_levels`, `languages_master`, `special_statuses`, `opportunity_types`), `system_settings`, and matching-relevant user tables (`user_educations`, `user_languages`, `user_test_results`, `user_special_statuses`, `user_target_degrees`, `user_target_majors`, `user_target_institutions`) plus a **non-PII view or column-restricted `SELECT`** on `user_profiles` (excluding `email`, `phone`, `date_of_birth`, `first_name`, `last_name`).
   - **Explicitly Denied (`REVOKE ALL`):** `users`, `oauth_identities`, `ai_configs`, `payments`, `subscriptions`, `documents`, `invitations`, `notifications`, `draft_*`, `ai_conversations`, `ai_messages`, `ai_message_embeddings`, `ai_edit_proposals`, and `saved_opportunities`.

### 2. Separation of Reference Seeds vs. Test Fixtures
- **Central Reference Seeds (owned by `Afaq-Database-service`):** Idempotent scripts for `roles`, `system_settings` (including `cleaning_worker_concurrency`), `marital_statuses`, `education_levels`, `special_statuses`, `standardized_tests`, `languages_master`, `proficiency_levels`, `document_types`, `notification_types`, `opportunity_types`, and geographic/academic datasets (`countries`, `cities`, `major_categories`, `majors`, `institutions` via snapshot/loader).
- **Dev/Test Fixtures (never run in production):** Test users and synthetic scraping/cleaning fixtures remain separate test-only scripts guarded by fail-closed loopback + `*_test` database name validation, and `Afaq-backend/docker-entrypoint.sh` must stop running migrations or seeds on container boot.

---

## Consequences

### Positive
- Prevents lateral access to credentials, PII, payment records, or LLM/service API keys if either service is compromised.
- Prevents accidental schema mutations (`prisma db push` / rogue migrations) from application containers.
- Eliminates hardcoded test user creation in production environments.

### Trade-offs & Mitigations
- Requires explicit PostgreSQL `GRANT` updates in central migrations whenever new tables are introduced (`ALTER DEFAULT PRIVILEGES ... REVOKE ALL` enforces fail-closed behavior by default).
- When `Afaq-backend` adds human-review/publication admin endpoints for `opportunities`, a narrow `UPDATE` grant on review/publication columns (or a dedicated review role) must be added intentionally via PR to `Afaq-Database-service`.
