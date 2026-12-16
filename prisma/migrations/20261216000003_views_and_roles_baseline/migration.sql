-- Migration 3: Non-PII Matching View and Roles Baseline
-- Note: Role creation and environment-specific grants live in sql/roles/01_create_roles.sql
-- and sql/roles/02_grants_and_revokes.sql so migrations remain portable across shadow/ephemeral DBs.

CREATE OR REPLACE VIEW v_user_profiles_matching AS
SELECT
    user_id,
    education_level_id,
    country_of_residence_id,
    current_city_id,
    nationality_id,
    marital_status_id,
    gender,
    is_matchable,
    matching_version,
    experiences
FROM user_profiles;
