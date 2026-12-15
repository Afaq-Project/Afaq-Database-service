# ADR 0001: Central Database Ownership, Conflict Resolution, and Schema Conventions

- **Status:** Accepted
- **Date:** 2026-12-13
- **Context Branch:** `feature/central-database-foundation`
- **Upstream Reference:** [ADR 0003 (Afaq-AI-Service)](../../../../Afaq-AI-Service/docs/wiki/قرارات/ADR%200003%20مستودع%20مركزي%20لإدارة%20قاعدة%20البيانات.md)

---

## Context

Previously, `Afaq-backend` and `Afaq-AI-Service` maintained separate Prisma schemas and migration histories (`Afaq-backend/prisma/schema.prisma`, `Afaq-backend/prisma/ai-schema.prisma`, and `Afaq-AI-Service/prisma/schema.prisma`), while Feature 3 introduced a new normalized `opportunities` and data-cleaning schema (`central_db_pr_schema_delta.prisma` / `central_db_migration_draft.sql`).

Comparing the Feature 3 schema against `Afaq-backend/prisma/schema.prisma` identified five integration conflicts:
1. `Afaq-backend` still queries obsolete `cleaned_opportunities` and leaves `saved_opportunities.opportunity_id` unconstrained.
2. `Afaq-AI-Service` scraping models use `onDelete: Cascade` toward `raw_grant_details` while Feature 3 enforces `onDelete: Restrict` from cleaning/opportunity tables.
3. `Afaq-backend` and Feature 3 use `camelCase` + `@map("snake_case")` Prisma fields, whereas `Afaq-AI-Service` scraping models use `snake_case` Prisma fields.
4. Core backend reference models lack reverse relations for Feature 3, and `opportunities.reviewed_by` lacks a FK to `users(id)`.
5. Required extensions (`citext`, `vector`, `pg_trgm`) and `opportunities.content_hash` indexing (`WHERE content_hash IS NOT NULL` non-unique partial index) must be unified.

Additionally, we decided to keep `Afaq-AI-Service` application logic stable and focus refactoring on `Afaq-backend`.

---

## Decision

1. **Sole Schema Authority:** `Afaq-Database-service` owns the single canonical `schema.prisma` and ordered `migrations/` stream. Both `Afaq-backend` and `Afaq-AI-Service` operate strictly as schema consumers.
2. **Feature 3 Supersedes `cleaned_opportunities`:** Obsolete `CleanedOpportunity` (`ai-schema.prisma`) is retired in favor of `opportunities`, `opportunity_types`, and the 5 junction tables. `match_scores.opportunity_id` and `saved_opportunities.opportunity_id` are aligned to `opportunities(id)` (with `saved_opportunities` FK applied after legacy data cleanup/verification).
3. **Preserve `snake_case` on Scraping-Only Models:**
   - Core backend models, Feature 3 models, and `MatchScore` use `camelCase` Prisma fields with `@map("snake_case")`.
   - Scraping-only models (`Source`, `SourceConfig`, `ScrapingTemplate`, `ScrapeOperation`, `RawListing`, `RawGrantDetail`, `ApiKey`) retain `snake_case` Prisma field names so `Afaq-AI-Service`'s Python repositories require zero code changes.
4. **Standardize `ON DELETE RESTRICT` for Provenance:** Replace `onDelete: Cascade` on `Source -> RawGrantDetail` and `ScrapeOperation -> RawGrantDetail` with `onDelete: Restrict` so deletes match Feature 3's downstream `Restrict` guarantees; use `is_active = false` for soft deactivation.
5. **Audit & Reviewer FK:** Link `opportunities.reviewed_by` to `users(id)` with `onDelete: SetNull`, and reuse `system_settings` and `change_log` without creating duplicate audit/settings tables.
6. **Extensions & `content_hash`:** Manage `citext`, `vector`, and `pg_trgm` explicitly in the central migration stream, and use a non-unique partial index on `opportunities(content_hash)` (`WHERE content_hash IS NOT NULL`).
7. **Dual Client Publishing Compatibility:** Publish `@prisma/client` for `Afaq-backend`, and provide a verified `prisma-client-py`-compatible schema/client target for `Afaq-AI-Service` (isolating `Unsupported("vector(384)")` / `postgresqlExtensions` if `prisma-client-py` 0.15.x does not parse them).

---

## Consequences

### Positive
- Eliminates cross-service migration drift and `cleaned_opportunities` vs. `opportunities` divergence.
- Avoids risky Python repository rewrites in `Afaq-AI-Service` during the database service transition.
- Concentrates breaking-change adaptation cleanly in `Afaq-backend` where architectural cleanup is already needed.

### Trade-offs & Mitigations
- Keeping `snake_case` on scraping models introduces two field-casing styles inside the central `schema.prisma`; mitigated by grouping scraping-only models in a clearly documented section and enforcing `snake_case` PostgreSQL column names everywhere.
- `Afaq-backend` must refactor `OpportunitiesRepository` and `RecommendationsRepository` before `cleaned_opportunities` can be removed in production.
