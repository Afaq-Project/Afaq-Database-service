-- Migration 5: Reverse indexes on opportunity_* junction tables (CODE-MED-7)

CREATE INDEX IF NOT EXISTS idx_opp_countries_country_id ON opportunity_countries (country_id);
CREATE INDEX IF NOT EXISTS idx_opp_cities_city_id ON opportunity_cities (city_id);
CREATE INDEX IF NOT EXISTS idx_opp_edu_levels_level_id ON opportunity_education_levels (education_level_id);
CREATE INDEX IF NOT EXISTS idx_opp_majors_major_id ON opportunity_majors (major_id);
CREATE INDEX IF NOT EXISTS idx_opp_special_statuses_status_id ON opportunity_special_statuses (special_status_id);
