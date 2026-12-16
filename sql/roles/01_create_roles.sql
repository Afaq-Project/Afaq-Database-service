-- Idempotent PostgreSQL role creation for Afaq Central Database (ADR 0003).
--
-- Security Note:
--   Passwords are NOT hardcoded in this file.
--   After running this script, set environment-specific passwords via secret manager / CI:
--     ALTER ROLE afaq_migrator    WITH PASSWORD '<MIGRATOR_PASSWORD>';
--     ALTER ROLE afaq_backend_app WITH PASSWORD '<BACKEND_APP_PASSWORD>';
--     ALTER ROLE afaq_ai_app      WITH PASSWORD '<AI_APP_PASSWORD>';
--   Or with psql variables:
--     psql -v migrator_pw="$MIGRATOR_PASSWORD" ... -c "ALTER ROLE afaq_migrator WITH PASSWORD :'migrator_pw';"

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'afaq_migrator') THEN
        CREATE ROLE afaq_migrator WITH LOGIN;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'afaq_backend_app') THEN
        CREATE ROLE afaq_backend_app WITH LOGIN;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'afaq_ai_app') THEN
        CREATE ROLE afaq_ai_app WITH LOGIN;
    END IF;
END
$$;
