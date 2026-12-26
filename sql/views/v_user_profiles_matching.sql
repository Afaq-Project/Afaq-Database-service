-- Non-PII User Profiles View for AI Matching Engine
-- Exposes only matching-relevant columns (plus PII-safe derived age_years) to afaq_ai_app.
-- Explicitly excludes: email, phone, date_of_birth, first_name, last_name, profile_photo_url, bio.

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
    EXTRACT(YEAR FROM AGE(date_of_birth))::SMALLINT AS age_years
FROM user_profiles;
