# High-Level Design: Central Database Service (`feature/central-database-foundation`)

- **Branch:** `feature/central-database-foundation`
- **Status:** Draft
- **Related Documents:**
  - [Requirements](./requirements.md)
  - [ADR 0001: Central Database Ownership & Schema Conventions](https://github.com/Afaq-Project/Afaq-Architecture/blob/main/adr/0002-database-ownership-and-schema-conventions.md)
  - [ADR 0002: Least-Privilege Roles & Seed Separation](https://github.com/Afaq-Project/Afaq-Architecture/blob/main/adr/0003-least-privilege-roles-and-seed-separation.md)

---

## 1. Architecture Overview

`Afaq-Database-service` acts as the single schema authority, migration runner, reference-data steward, and Prisma Client publisher for a unified PostgreSQL 15+ database shared by `Afaq-backend` and `Afaq-AI-Service`.

```mermaid
flowchart TB
    subgraph CentralRepo["Afaq-Database-service (Schema & Migration Authority)"]
        Schema["Canonical schema.prisma"]
        Migrations["Ordered Prisma migrations/"]
        Seeds["Reference-data seeds"]
        Roles["PostgreSQL Role & Grant scripts"]
        CI["CI/CD Pipeline (afaq_migrator)"]
    end

    subgraph Postgres["Unified PostgreSQL 15+ (citext, vector, pg_trgm)"]
        CoreTables["Core User, Profile, Drafts & AI Assistant Tables"]
        RefTables["Shared Reference Tables & System Settings"]
        ScrapingTables["Scraping & API Key Tables"]
        CleanTables["Feature 3 Cleaning, Opportunities & Match Scores"]
        ProfileView["Non-PII Matching Profile View (read-only)"]
    end

    subgraph Consumers["Consuming Services (DML-Only Credentials)"]
        Backend["Afaq-backend (NestJS / @prisma/client)\nRole: afaq_backend_app"]
        AIService["Afaq-AI-Service (FastAPI / prisma-client-py + asyncpg)\nRole: afaq_ai_app"]
    end

    Schema --> Migrations
    CI -->|"DDL + Migrations"| Migrations
    CI -->|"Reference Upserts"| Seeds
    CI -->|"DML Grants"| Roles
    Migrations --> Postgres
    Seeds --> RefTables
    Roles --> Postgres

    CI -.->|"Publishes TS @prisma/client"| Backend
    CI -.->|"Publishes Python client / scoped schema"| AIService

    Backend -->|"DML"| CoreTables
    Backend -->|"SELECT"| RefTables
    Backend -->|"SELECT"| CleanTables

    AIService -->|"DML"| ScrapingTables
    AIService -->|"DML"| CleanTables
    AIService -->|"SELECT"| RefTables
    AIService -->|"SELECT (no PII)"| ProfileView
```

---

## 2. Logical Data Domains in the Canonical Schema

| Domain | Tables / Models | Primary Writer | Primary Reader(s) |
| --- | --- | --- | --- |
| **Auth, Users & Billing** | `users`, `roles`, `user_roles`, `oauth_identities`, `invitations`, `subscriptions`, `payments`, `notifications` | `Afaq-backend` | `Afaq-backend` |
| **User Profiles & Docs** | `user_profiles`, `user_educations`, `user_languages`, `user_test_results`, `user_special_statuses`, `user_target_degrees`, `user_target_majors`, `user_target_institutions`, `documents` | `Afaq-backend` | `Afaq-backend`, `Afaq-AI-Service` (matching subset only, non-PII) |
| **Drafts & AI Assistant** | `draft_spaces`, `draft_pages`, `draft_page_versions`, `draft_attachments`, `draft_tags`, `draft_page_tags`, `draft_templates`, `ai_conversations`, `ai_messages`, `ai_configs`, `ai_message_embeddings`, `ai_edit_proposals` | `Afaq-backend` | `Afaq-backend` |
| **Shared Reference & Ops** | `countries`, `cities`, `institutions`, `major_categories`, `majors`, `education_levels`, `marital_statuses`, `special_statuses`, `standardized_tests`, `languages_master`, `proficiency_levels`, `document_types`, `notification_types`, `opportunity_types`, `system_settings`, `change_log` | Central DB Seeds / `Afaq-backend` (admin/ops) | `Afaq-backend`, `Afaq-AI-Service` |
| **Scraping & Service Auth** | `sources`, `source_configs`, `scraping_templates`, `scrape_operations`, `raw_listings`, `raw_grant_details`, `api_keys` | `Afaq-AI-Service` | `Afaq-AI-Service` |
| **Cleaning & Opportunities (Feature 3)** | `opportunity_cleaning_states`, `opportunities`, `cleaning_results`, `opportunity_countries`, `opportunity_cities`, `opportunity_education_levels`, `opportunity_majors`, `opportunity_special_statuses` | `Afaq-AI-Service` | `Afaq-AI-Service`, `Afaq-backend` (`opportunities` & junctions `SELECT`) |
| **Matching & User Saves** | `match_scores` (AI writes, backend reads), `saved_opportunities` (backend writes/reads) | Split by table | `Afaq-backend`, `Afaq-AI-Service` (`match_scores`) |

---

## 3. Consumer Integration & Transition Strategy

Per the agreed migration plan:
1. **`Afaq-AI-Service` Code Stability:**
   - Scraping-only models retain `snake_case` field names in the canonical `schema.prisma` so `Afaq-AI-Service`'s `scraping_repository/` and `api_key_auth.py` require zero code changes.
   - `cleaning_repository.py` continues using `asyncpg` directly against the Feature 3 tables (`opportunity_cleaning_states`, `opportunities`, `cleaning_results`, junction tables, and reference lookups).
   - `Afaq-AI-Service` only drops its local `prisma/schema.prisma` & `migrations/`, adopts the central DB credentials (`afaq_ai_app`), and consumes a `prisma-client-py` compatible schema/client generated from `Afaq-Database-service`.
2. **`Afaq-backend` Refactoring Target:**
   - Removes `prisma/schema.prisma`, `prisma/migrations/`, `prisma/ai-schema.prisma`, `prisma/ai-indexes.sql`, and migration/seed steps from `docker-entrypoint.sh`.
   - Unifies `PrismaService` and `AiPrismaService` onto the single published `@prisma/client` from `Afaq-Database-service`.
   - Refactors `OpportunitiesRepository`, `RecommendationsRepository`, filter builders, and mappers from obsolete `cleaned_opportunities` to `opportunities` + junction tables.
   - Aligns `saved_opportunities.opportunity_id` with `opportunities(id)` after legacy UUID verification.

---

## 4. Security & Permission Boundaries

```mermaid
flowchart LR
    Migrator["afaq_migrator (CI/CD Only)\nDDL + Seed Writes"] --> DB[(PostgreSQL)]
    BackendRole["afaq_backend_app\nDML on Core/Drafts/Saves\nSELECT on Ref/Opportunities/MatchScores\nDENIED: Scraping, Cleaning, api_keys"] --> DB
    AIRole["afaq_ai_app\nDML on Scraping/Cleaning/Opportunities/MatchScores\nSELECT on Ref/system_settings/Non-PII Profile View\nDENIED: users, oauth, billing, drafts, ai_configs"] --> DB
```

- Every application role runs with **zero DDL** and `ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL`.
- Non-PII matching profile access for `Afaq-AI-Service` is exposed via explicit column grants or a dedicated read-only view (excluding `email`, `phone`, `date_of_birth`, `first_name`, `last_name`, and all credentials/tokens).

---

## 5. Delivery & CI/CD Lifecycle

1. **Phase 1 — Foundation (Current Branch):** Finalize docs, ADRs, canonical `schema.prisma`, initial baseline/unified migrations, PostgreSQL extension setup, reference seeds, and role/permission SQL scripts.
2. **Phase 2 — Ephemeral Validation & Client Publishing:** CI validates `prisma migrate deploy` + reference seeds on an empty PostgreSQL instance, verifies `prisma-client-py` generation compatibility, and publishes versioned TypeScript/Python client artifacts.
3. **Phase 3 — Consumer Adaptation & Cutover:** Update `Afaq-backend` repositories and `Afaq-AI-Service` packaging/credentials, validate end-to-end on the isolated test database, execute backup/restore drill, and rebuild CI/CD smoke tests across repositories.
