-- Migration: Convert user_profiles.experiences TEXT[] into dedicated user_experiences table

-- 1. Drop dependent view before dropping column
DROP VIEW IF EXISTS v_user_profiles_matching;

-- 2. Drop legacy experiences array column from user_profiles
ALTER TABLE "user_profiles" DROP COLUMN IF EXISTS "experiences";

-- 3. Recreate non-PII matching view without experiences column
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
    matching_version
FROM user_profiles;

-- 4. Create ExperienceType enum
CREATE TYPE "ExperienceType" AS ENUM ('WORK', 'INTERNSHIP', 'VOLUNTEER', 'RESEARCH', 'LEADERSHIP', 'OTHER');

-- 5. Create user_experiences table
CREATE TABLE "user_experiences" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "title" VARCHAR(150) NOT NULL,
    "organization" VARCHAR(200) NOT NULL,
    "experience_type" "ExperienceType" NOT NULL DEFAULT 'WORK',
    "location" VARCHAR(150),
    "start_date" DATE NOT NULL,
    "end_date" DATE,
    "is_current" BOOLEAN NOT NULL DEFAULT false,
    "description" TEXT,
    "organization_url" VARCHAR(2048),
    "certificate_url" VARCHAR(2048),
    "certificate_document_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_experiences_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "chk_user_experiences_dates" CHECK ("end_date" IS NULL OR "end_date" >= "start_date"),
    CONSTRAINT "chk_user_experiences_current_end_date" CHECK (NOT "is_current" OR "end_date" IS NULL)
);

-- 6. Create indexes
CREATE INDEX "user_experiences_user_id_updated_at_idx" ON "user_experiences"("user_id", "updated_at");
CREATE INDEX "user_experiences_user_id_start_date_idx" ON "user_experiences"("user_id", "start_date");
CREATE INDEX "user_experiences_certificate_document_id_idx" ON "user_experiences"("certificate_document_id");

-- 7. Add foreign keys
ALTER TABLE "user_experiences" ADD CONSTRAINT "user_experiences_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "user_profiles"("user_id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "user_experiences" ADD CONSTRAINT "user_experiences_certificate_document_id_fkey"
    FOREIGN KEY ("certificate_document_id") REFERENCES "documents"("id") ON DELETE SET NULL ON UPDATE CASCADE;
