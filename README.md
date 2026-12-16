# Afaq-Database-service

Central PostgreSQL database stewardship repository for the **Afaq** platform. Owns the canonical Prisma schema, ordered migrations, reference-data seeds, least-privilege PostgreSQL roles/views, and client build/publish pipelines targeting [`Afaq-Prisma-Clients`](https://github.com/Afaq-Project/Afaq-Prisma-Clients) (`dist/ts` and `dist/py`).

## Platform Governance & Cross-Service Decisions

System-wide architecture, the 7-phase unification charter, and cross-service ADRs are maintained centrally in **[`Afaq-Architecture`](https://github.com/Afaq-Project/Afaq-Architecture)**:
- [Central Database Unification Charter & Roadmap](https://github.com/Afaq-Project/Afaq-Architecture/blob/main/charters/central-database-unification.md)
- [System Overview & Data Ownership](https://github.com/Afaq-Project/Afaq-Architecture/blob/main/architecture/system-overview.md)
- [ADR 0001: Central Database Repository](https://github.com/Afaq-Project/Afaq-Architecture/blob/main/adr/0001-central-database-repository.md)
- [ADR 0002: Database Ownership & Schema Conventions](https://github.com/Afaq-Project/Afaq-Architecture/blob/main/adr/0002-database-ownership-and-schema-conventions.md)
- [ADR 0003: Least-Privilege Roles & Seed Separation](https://github.com/Afaq-Project/Afaq-Architecture/blob/main/adr/0003-least-privilege-roles-and-seed-separation.md)
- [ADR 0004: Prisma Client Distribution (`Afaq-Prisma-Clients`) & Phase 1 Resolutions](https://github.com/Afaq-Project/Afaq-Architecture/blob/main/adr/0004-prisma-client-distribution-and-phase1-resolutions.md)

## Service-Local Documentation

- [Requirements](./docs/wiki/central-database-foundation/requirements.md)
- [High-Level Design](./docs/wiki/central-database-foundation/high-level-design.md)
- [Low-Level Design](./docs/wiki/central-database-foundation/low-level-design.md)
