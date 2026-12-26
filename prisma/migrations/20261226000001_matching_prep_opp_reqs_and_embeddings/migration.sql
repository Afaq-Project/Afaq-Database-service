-- Migration: Add structured opportunity requirement, benefit, and embedding columns
-- for 2-stage Matching (Issue #9). All changes are additive and backward-compatible.

-- 1. Create new enums for opportunity country scope and funding type
CREATE TYPE "country_scope_type" AS ENUM ('NATIONALITY_ONLY', 'RESIDENCE_ONLY', 'EITHER');
CREATE TYPE "funding_type" AS ENUM ('FULL', 'PARTIAL', 'TUITION_ONLY', 'SELF_FUNDED');

-- 2. Add structured requirement, benefit, and embedding columns to opportunities
ALTER TABLE "opportunities"
    ADD COLUMN "min_gpa_raw" DECIMAL(5, 2),
    ADD COLUMN "min_gpa_scale" "GpaScale",
    ADD COLUMN "min_gpa_normalized" DECIMAL(5, 2),
    ADD COLUMN "gpa_is_strict" BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN "min_age" SMALLINT,
    ADD COLUMN "max_age" SMALLINT,
    ADD COLUMN "allowed_gender" "Gender",
    ADD COLUMN "country_scope_type" "country_scope_type" NOT NULL DEFAULT 'EITHER',
    ADD COLUMN "requires_completed_degree" BOOLEAN,
    ADD COLUMN "min_experience_months" SMALLINT,
    ADD COLUMN "required_languages" JSONB,
    ADD COLUMN "required_tests" JSONB,
    ADD COLUMN "funding_type" "funding_type",
    ADD COLUMN "benefits" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    ADD COLUMN "ideal_student_embedding" halfvec(384);

-- 3. Add CHECK constraints on opportunities structured requirements
ALTER TABLE "opportunities"
    ADD CONSTRAINT "chk_opp_min_gpa_normalized"
        CHECK ("min_gpa_normalized" IS NULL OR ("min_gpa_normalized" >= 0 AND "min_gpa_normalized" <= 100)),
    ADD CONSTRAINT "chk_opp_min_gpa_triplet"
        CHECK (
            ("min_gpa_raw" IS NULL AND "min_gpa_scale" IS NULL AND "min_gpa_normalized" IS NULL)
            OR (
                "min_gpa_raw" IS NOT NULL
                AND "min_gpa_scale" IS NOT NULL
                AND "min_gpa_normalized" IS NOT NULL
                AND "min_gpa_raw" >= 0
                AND (
                    ("min_gpa_scale" = 'OUT_OF_4' AND "min_gpa_raw" <= 4)
                    OR ("min_gpa_scale" = 'OUT_OF_5' AND "min_gpa_raw" <= 5)
                    OR ("min_gpa_scale" = 'OUT_OF_100' AND "min_gpa_raw" <= 100)
                )
            )
        ),
    ADD CONSTRAINT "chk_opp_age_bounds"
        CHECK (
            ("min_age" IS NULL OR ("min_age" >= 0 AND "min_age" <= 120))
            AND ("max_age" IS NULL OR ("max_age" >= 0 AND "max_age" <= 120))
            AND ("min_age" IS NULL OR "max_age" IS NULL OR "max_age" >= "min_age")
        ),
    ADD CONSTRAINT "chk_opp_min_experience_months"
        CHECK ("min_experience_months" IS NULL OR "min_experience_months" >= 0);

-- 4. Add Stage 1 filtering indexes on opportunities
CREATE INDEX IF NOT EXISTS "idx_opp_funding_type" ON "opportunities" ("funding_type");
CREATE INDEX IF NOT EXISTS "idx_opp_min_gpa_normalized" ON "opportunities" ("min_gpa_normalized");

-- 5. Add disk-backed semantic embedding column to user_experiences
ALTER TABLE "user_experiences"
    ADD COLUMN "embedding" halfvec(384);

-- 6. Extend match_scores with 2-stage scoring and incremental version tracking
ALTER TABLE "match_scores"
    ADD COLUMN "stage1_score" REAL,
    ADD COLUMN "stage2_score" REAL,
    ADD COLUMN "user_matching_version" INTEGER,
    ADD COLUMN "opportunity_content_hash" VARCHAR(64),
    ADD COLUMN "model_version" VARCHAR(64);

ALTER TABLE "match_scores"
    ADD CONSTRAINT "chk_match_scores_stage1_range"
        CHECK ("stage1_score" IS NULL OR ("stage1_score" >= 0 AND "stage1_score" <= 100)),
    ADD CONSTRAINT "chk_match_scores_stage2_range"
        CHECK ("stage2_score" IS NULL OR ("stage2_score" >= 0 AND "stage2_score" <= 100));

-- 7. Update non-PII matching view in-place (append age_years at the end to preserve grants)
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
