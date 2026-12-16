-- Non-PII read-only view for Afaq-AI-Service matching engine.
-- Explicitly excludes all PII columns:
--   email, phone, date_of_birth, first_name, last_name, profile_photo_url, bio.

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
