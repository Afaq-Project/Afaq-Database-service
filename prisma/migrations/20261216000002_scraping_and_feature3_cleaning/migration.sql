-- Migration 2: Scraping, Feature 3 Cleaning & Canonical Opportunities, Match Scores, CHECK Constraints, Partial/GIN Indexes

-- CreateEnum
CREATE TYPE "cleaning_processing_status" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "input_classification" AS ENUM ('COMPLETE', 'INCOMPLETE', 'INVALID');

-- CreateEnum
CREATE TYPE "opportunity_cleaning_status" AS ENUM ('COMPLETE', 'INCOMPLETE');

-- CreateEnum
CREATE TYPE "cleaning_result_outcome" AS ENUM ('COMPLETE', 'INCOMPLETE', 'FAILURE');

-- CreateEnum
CREATE TYPE "opportunity_publication_status" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- CreateTable
CREATE TABLE "sources" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "url" TEXT NOT NULL,
    "name" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "sources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "source_configs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "source_id" UUID NOT NULL,
    "domain" TEXT NOT NULL,
    "site_name" TEXT NOT NULL,
    "site_description" TEXT,
    "supported_languages" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "language_switch_type" TEXT,
    "pagination_type" TEXT NOT NULL DEFAULT 'next_button',
    "pagination_config" JSONB NOT NULL DEFAULT '{}',
    "wait_for_selector" TEXT,
    "page_timeout_sec" INTEGER NOT NULL DEFAULT 30,
    "max_operation_timeout_sec" INTEGER NOT NULL DEFAULT 1200,
    "max_pages_per_run" INTEGER NOT NULL DEFAULT 10,
    "max_concurrent_crawls" INTEGER NOT NULL DEFAULT 1,
    "rate_limit_delay_sec" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    "cool_down_until" TIMESTAMPTZ(6),
    "robots_txt_sitemaps" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "ordering_strategy" TEXT NOT NULL DEFAULT 'chronological_descending',
    "incremental_cutoff_enabled" BOOLEAN NOT NULL DEFAULT true,
    "is_locked" BOOLEAN NOT NULL DEFAULT false,
    "locked_at" TIMESTAMPTZ(6),
    "has_multi_tab_details" BOOLEAN NOT NULL DEFAULT false,
    "tab_container_selector" TEXT,
    "has_multi_page_details" BOOLEAN NOT NULL DEFAULT false,
    "subpage_pagination_selector" TEXT,
    "drift_detected" BOOLEAN NOT NULL DEFAULT false,
    "consecutive_failures" INTEGER NOT NULL DEFAULT 0,
    "last_scraped_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "source_configs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scraping_templates" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "source_id" UUID NOT NULL,
    "level" INTEGER NOT NULL,
    "layout_signature" TEXT NOT NULL,
    "schema_type" TEXT NOT NULL DEFAULT 'CSS',
    "template_schema" JSONB NOT NULL DEFAULT '{}',
    "version" INTEGER NOT NULL DEFAULT 1,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "hit_count" INTEGER NOT NULL DEFAULT 0,
    "field_metrics" JSONB,
    "last_successful_use_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "scraping_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scrape_operations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "idempotency_key" TEXT,
    "status" TEXT NOT NULL DEFAULT 'running',
    "triggered_by" TEXT NOT NULL DEFAULT 'cron',
    "sources_attempted" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "sources_succeeded" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "sources_failed" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "total_listings_found" INTEGER NOT NULL DEFAULT 0,
    "total_details_extracted" INTEGER NOT NULL DEFAULT 0,
    "total_files_downloaded" INTEGER NOT NULL DEFAULT 0,
    "error_summary" JSONB NOT NULL DEFAULT '{}',
    "started_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(6),

    CONSTRAINT "scrape_operations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "raw_listings" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "operation_id" UUID NOT NULL,
    "source_id" UUID NOT NULL,
    "parent_id" UUID,
    "root_listing_id" UUID,
    "page_number" INTEGER NOT NULL DEFAULT 1,
    "tree_depth" INTEGER NOT NULL DEFAULT 0,
    "discovered_url" TEXT NOT NULL,
    "card_title_preview" TEXT,
    "card_snippet_preview" TEXT,
    "card_image_url" TEXT,
    "listing_page_url" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending_detail_crawl',
    "retry_count" INTEGER NOT NULL DEFAULT 0,
    "max_retries" INTEGER NOT NULL DEFAULT 3,
    "extraction_errors" JSONB,
    "scraped_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "raw_listings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "raw_grant_details" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "listing_id" UUID,
    "opportunity_group_id" UUID,
    "operation_id" UUID NOT NULL,
    "source_id" UUID NOT NULL,
    "template_id" UUID,
    "source_url" TEXT NOT NULL,
    "template_version" INTEGER NOT NULL DEFAULT 1,
    "raw_payload" JSONB NOT NULL DEFAULT '{}',
    "image_url" TEXT,
    "title_language" TEXT NOT NULL DEFAULT 'und',
    "body_language" TEXT NOT NULL DEFAULT 'und',
    "language_confidence" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "link_verification_status" TEXT NOT NULL DEFAULT 'unverified',
    "final_application_url" TEXT,
    "is_legitimate_domain" BOOLEAN,
    "has_attachment" BOOLEAN NOT NULL DEFAULT false,
    "attachment_s3_key" TEXT,
    "attachment_metadata" JSONB,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "retry_count" INTEGER NOT NULL DEFAULT 0,
    "max_retries" INTEGER NOT NULL DEFAULT 3,
    "extraction_errors" JSONB,
    "error_message" TEXT,
    "scraped_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "raw_grant_details_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "api_keys" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "last_used_at" TIMESTAMPTZ(6),
    "expires_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "api_keys_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "opportunity_cleaning_states" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "raw_grant_detail_id" UUID NOT NULL,
    "processing_status" "cleaning_processing_status" NOT NULL DEFAULT 'PENDING',
    "input_classification" "input_classification",
    "missing_fields" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "classification_diagnostics" JSONB,
    "retry_count" INTEGER NOT NULL DEFAULT 0,
    "max_retries" INTEGER NOT NULL DEFAULT 3,
    "claim_token" UUID,
    "fencing_version" BIGINT NOT NULL DEFAULT 0,
    "lease_owner" VARCHAR(128),
    "lease_expires_at" TIMESTAMPTZ(6),
    "heartbeat_at" TIMESTAMPTZ(6),
    "last_error_code" VARCHAR(64),
    "last_error_message" VARCHAR(512),
    "assessed_at" TIMESTAMPTZ(6),
    "started_at" TIMESTAMPTZ(6),
    "completed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "opportunity_cleaning_states_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "opportunities" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "raw_grant_detail_id" UUID NOT NULL,
    "source_id" UUID NOT NULL,
    "opportunity_group_id" UUID,
    "language_id" UUID,
    "provider_institution_id" UUID,
    "opportunity_type_id" UUID,
    "title" TEXT,
    "description" TEXT,
    "eligibility_text" TEXT,
    "application_url" TEXT,
    "source_url" TEXT NOT NULL,
    "funding_amount" DECIMAL(18,2),
    "funding_currency_code" CHAR(3),
    "funding_description" TEXT,
    "deadline" TIMESTAMPTZ(6),
    "is_remote" BOOLEAN,
    "cleaning_status" "opportunity_cleaning_status" NOT NULL,
    "publication_status" "opportunity_publication_status" NOT NULL DEFAULT 'DRAFT',
    "is_human_reviewed" BOOLEAN NOT NULL DEFAULT false,
    "reviewed_by" UUID,
    "reviewed_at" TIMESTAMPTZ(6),
    "content_hash" VARCHAR(64),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "opportunities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cleaning_results" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "raw_grant_detail_id" UUID NOT NULL,
    "completed_opportunity_id" UUID,
    "outcome" "cleaning_result_outcome" NOT NULL,
    "input_contract_version" VARCHAR(50),
    "failure_stage" VARCHAR(32),
    "failure_code" VARCHAR(64),
    "error_reasons" JSONB,
    "diagnostics" JSONB,
    "completed_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cleaning_results_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "opportunity_types" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" VARCHAR(50) NOT NULL,
    "name_en" VARCHAR(100) NOT NULL,
    "name_ar" VARCHAR(100) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "opportunity_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "opportunity_countries" (
    "opportunity_id" UUID NOT NULL,
    "country_id" UUID NOT NULL,

    CONSTRAINT "opportunity_countries_pkey" PRIMARY KEY ("opportunity_id","country_id")
);

-- CreateTable
CREATE TABLE "opportunity_cities" (
    "opportunity_id" UUID NOT NULL,
    "city_id" UUID NOT NULL,

    CONSTRAINT "opportunity_cities_pkey" PRIMARY KEY ("opportunity_id","city_id")
);

-- CreateTable
CREATE TABLE "opportunity_education_levels" (
    "opportunity_id" UUID NOT NULL,
    "education_level_id" UUID NOT NULL,

    CONSTRAINT "opportunity_education_levels_pkey" PRIMARY KEY ("opportunity_id","education_level_id")
);

-- CreateTable
CREATE TABLE "opportunity_majors" (
    "opportunity_id" UUID NOT NULL,
    "major_id" UUID NOT NULL,

    CONSTRAINT "opportunity_majors_pkey" PRIMARY KEY ("opportunity_id","major_id")
);

-- CreateTable
CREATE TABLE "opportunity_special_statuses" (
    "opportunity_id" UUID NOT NULL,
    "special_status_id" UUID NOT NULL,

    CONSTRAINT "opportunity_special_statuses_pkey" PRIMARY KEY ("opportunity_id","special_status_id")
);

-- CreateTable
CREATE TABLE "match_scores" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "opportunity_id" UUID NOT NULL,
    "score_pct" INTEGER NOT NULL,
    "score_breakdown" JSONB NOT NULL DEFAULT '{}',
    "calculation_version" INTEGER NOT NULL DEFAULT 1,
    "calculated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "match_scores_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sources_url_key" ON "sources"("url");

-- CreateIndex
CREATE UNIQUE INDEX "source_configs_source_id_key" ON "source_configs"("source_id");

-- CreateIndex
CREATE INDEX "scraping_templates_source_id_level_is_active_idx" ON "scraping_templates"("source_id", "level", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "scraping_templates_source_id_level_version_key" ON "scraping_templates"("source_id", "level", "version");

-- CreateIndex
CREATE UNIQUE INDEX "scrape_operations_idempotency_key_key" ON "scrape_operations"("idempotency_key");

-- CreateIndex
CREATE INDEX "scrape_operations_status_started_at_idx" ON "scrape_operations"("status", "started_at");

-- CreateIndex
CREATE INDEX "scrape_operations_started_at_idx" ON "scrape_operations"("started_at");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_so_completed_reconciliation" ON "scrape_operations"("status", "completed_at") WHERE "status" IN ('completed', 'partial');

-- CreateIndex
CREATE INDEX "raw_listings_operation_id_idx" ON "raw_listings"("operation_id");

-- CreateIndex
CREATE INDEX "raw_listings_source_id_status_idx" ON "raw_listings"("source_id", "status");

-- CreateIndex
CREATE INDEX "raw_listings_source_id_status_page_number_idx" ON "raw_listings"("source_id", "status", "page_number");

-- CreateIndex
CREATE INDEX "raw_listings_status_scraped_at_idx" ON "raw_listings"("status", "scraped_at");

-- CreateIndex
CREATE INDEX "raw_listings_retry_count_scraped_at_idx" ON "raw_listings"("retry_count", "scraped_at");

-- CreateIndex
CREATE INDEX "raw_listings_root_listing_id_idx" ON "raw_listings"("root_listing_id");

-- CreateIndex
CREATE UNIQUE INDEX "raw_listings_source_id_discovered_url_key" ON "raw_listings"("source_id", "discovered_url");

-- CreateIndex
CREATE INDEX "raw_grant_details_opportunity_group_id_idx" ON "raw_grant_details"("opportunity_group_id");

-- CreateIndex
CREATE INDEX "raw_grant_details_source_id_status_idx" ON "raw_grant_details"("source_id", "status");

-- CreateIndex
CREATE INDEX "raw_grant_details_source_id_source_url_idx" ON "raw_grant_details"("source_id", "source_url");

-- CreateIndex
CREATE INDEX "raw_grant_details_listing_id_idx" ON "raw_grant_details"("listing_id");

-- CreateIndex
CREATE INDEX "raw_grant_details_status_scraped_at_idx" ON "raw_grant_details"("status", "scraped_at");

-- CreateIndex
CREATE INDEX "raw_grant_details_retry_count_scraped_at_idx" ON "raw_grant_details"("retry_count", "scraped_at");

-- CreateIndex
CREATE INDEX "raw_grant_details_operation_id_idx" ON "raw_grant_details"("operation_id");

-- CreateIndex
CREATE UNIQUE INDEX "api_keys_key_key" ON "api_keys"("key");

-- CreateIndex
CREATE UNIQUE INDEX "opportunity_cleaning_states_raw_grant_detail_id_key" ON "opportunity_cleaning_states"("raw_grant_detail_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_ocs_claim_eligible" ON "opportunity_cleaning_states"("processing_status", "lease_expires_at") WHERE "processing_status" IN ('PENDING', 'PROCESSING');

-- CreateIndex
CREATE INDEX "idx_ocs_classification" ON "opportunity_cleaning_states"("input_classification");

-- CreateIndex
CREATE UNIQUE INDEX "opportunities_raw_grant_detail_id_key" ON "opportunities"("raw_grant_detail_id");

-- CreateIndex
CREATE INDEX "idx_opp_source_pub" ON "opportunities"("source_id", "publication_status");

-- CreateIndex
CREATE INDEX "idx_opp_pub_deadline" ON "opportunities"("publication_status", "deadline");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_opp_group_id" ON "opportunities"("opportunity_group_id") WHERE "opportunity_group_id" IS NOT NULL;

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_opp_content_hash" ON "opportunities"("content_hash") WHERE "content_hash" IS NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "cleaning_results_raw_grant_detail_id_key" ON "cleaning_results"("raw_grant_detail_id");

-- CreateIndex
CREATE UNIQUE INDEX "cleaning_results_completed_opportunity_id_key" ON "cleaning_results"("completed_opportunity_id");

-- CreateIndex
CREATE INDEX "idx_cr_outcome_raw" ON "cleaning_results"("outcome", "raw_grant_detail_id");

-- CreateIndex
CREATE UNIQUE INDEX "opportunity_types_code_key" ON "opportunity_types"("code");

-- CreateIndex
CREATE INDEX "idx_match_scores_user_score" ON "match_scores"("user_id", "score_pct" DESC);

-- CreateIndex
CREATE INDEX "idx_match_scores_user_calc" ON "match_scores"("user_id", "calculated_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "match_scores_user_id_opportunity_id_key" ON "match_scores"("user_id", "opportunity_id");

-- Custom GIN Trigram Indexes on opportunities for ILIKE / trigram text search
CREATE INDEX IF NOT EXISTS "idx_opp_title_trgm" ON "opportunities" USING GIN ("title" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "idx_opp_desc_trgm" ON "opportunities" USING GIN ("description" gin_trgm_ops);

-- Deferred Foreign Key from saved_opportunities to opportunities
-- AddForeignKey
ALTER TABLE "saved_opportunities" ADD CONSTRAINT "saved_opportunities_opportunity_id_fkey" FOREIGN KEY ("opportunity_id") REFERENCES "opportunities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "source_configs" ADD CONSTRAINT "source_configs_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "sources"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scraping_templates" ADD CONSTRAINT "scraping_templates_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "sources"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "raw_listings" ADD CONSTRAINT "raw_listings_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "scrape_operations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "raw_listings" ADD CONSTRAINT "raw_listings_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "sources"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "raw_listings" ADD CONSTRAINT "raw_listings_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "raw_listings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "raw_grant_details" ADD CONSTRAINT "raw_grant_details_listing_id_fkey" FOREIGN KEY ("listing_id") REFERENCES "raw_listings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "raw_grant_details" ADD CONSTRAINT "raw_grant_details_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "scrape_operations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "raw_grant_details" ADD CONSTRAINT "raw_grant_details_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "sources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "raw_grant_details" ADD CONSTRAINT "raw_grant_details_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "scraping_templates"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opportunity_cleaning_states" ADD CONSTRAINT "opportunity_cleaning_states_raw_grant_detail_id_fkey" FOREIGN KEY ("raw_grant_detail_id") REFERENCES "raw_grant_details"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_raw_grant_detail_id_fkey" FOREIGN KEY ("raw_grant_detail_id") REFERENCES "raw_grant_details"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "sources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_language_id_fkey" FOREIGN KEY ("language_id") REFERENCES "languages_master"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_provider_institution_id_fkey" FOREIGN KEY ("provider_institution_id") REFERENCES "institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_opportunity_type_id_fkey" FOREIGN KEY ("opportunity_type_id") REFERENCES "opportunity_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_reviewed_by_fkey" FOREIGN KEY ("reviewed_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cleaning_results" ADD CONSTRAINT "cleaning_results_raw_grant_detail_id_fkey" FOREIGN KEY ("raw_grant_detail_id") REFERENCES "raw_grant_details"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cleaning_results" ADD CONSTRAINT "cleaning_results_completed_opportunity_id_fkey" FOREIGN KEY ("completed_opportunity_id") REFERENCES "opportunities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opportunity_countries" ADD CONSTRAINT "opportunity_countries_opportunity_id_fkey" FOREIGN KEY ("opportunity_id") REFERENCES "opportunities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opportunity_countries" ADD CONSTRAINT "opportunity_countries_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opportunity_cities" ADD CONSTRAINT "opportunity_cities_opportunity_id_fkey" FOREIGN KEY ("opportunity_id") REFERENCES "opportunities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opportunity_cities" ADD CONSTRAINT "opportunity_cities_city_id_fkey" FOREIGN KEY ("city_id") REFERENCES "cities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opportunity_education_levels" ADD CONSTRAINT "opportunity_education_levels_opportunity_id_fkey" FOREIGN KEY ("opportunity_id") REFERENCES "opportunities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opportunity_education_levels" ADD CONSTRAINT "opportunity_education_levels_education_level_id_fkey" FOREIGN KEY ("education_level_id") REFERENCES "education_levels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opportunity_majors" ADD CONSTRAINT "opportunity_majors_opportunity_id_fkey" FOREIGN KEY ("opportunity_id") REFERENCES "opportunities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opportunity_majors" ADD CONSTRAINT "opportunity_majors_major_id_fkey" FOREIGN KEY ("major_id") REFERENCES "majors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opportunity_special_statuses" ADD CONSTRAINT "opportunity_special_statuses_opportunity_id_fkey" FOREIGN KEY ("opportunity_id") REFERENCES "opportunities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opportunity_special_statuses" ADD CONSTRAINT "opportunity_special_statuses_special_status_id_fkey" FOREIGN KEY ("special_status_id") REFERENCES "special_statuses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_scores" ADD CONSTRAINT "match_scores_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_scores" ADD CONSTRAINT "match_scores_opportunity_id_fkey" FOREIGN KEY ("opportunity_id") REFERENCES "opportunities"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- CHECK Constraints (Feature 3)
ALTER TABLE "opportunity_cleaning_states" ADD CONSTRAINT "chk_ocs_retry_count" CHECK ("retry_count" >= 0);
ALTER TABLE "opportunity_cleaning_states" ADD CONSTRAINT "chk_ocs_max_retries" CHECK ("max_retries" > 0);
ALTER TABLE "opportunity_cleaning_states" ADD CONSTRAINT "chk_ocs_fencing_version" CHECK ("fencing_version" >= 0);

ALTER TABLE "opportunities" ADD CONSTRAINT "chk_opp_funding_amount" CHECK ("funding_amount" IS NULL OR "funding_amount" >= 0);
ALTER TABLE "opportunities" ADD CONSTRAINT "chk_opp_funding_currency_code" CHECK ("funding_currency_code" IS NULL OR "funding_currency_code" ~ '^[A-Z]{3}$');

ALTER TABLE "cleaning_results" ADD CONSTRAINT "chk_cleaning_results_outcome_opportunity" CHECK (("outcome" = 'FAILURE' AND "completed_opportunity_id" IS NULL) OR ("outcome" IN ('COMPLETE', 'INCOMPLETE') AND "completed_opportunity_id" IS NOT NULL));

-- Seed baseline cleaning_worker_concurrency = 4 in system_settings
INSERT INTO "system_settings" ("key", "value", "description", "updated_at")
VALUES (
    'cleaning_worker_concurrency',
    '4'::jsonb,
    'Maximum concurrent cleaning workers per operation (allowed range 1..32; read at startup)',
    NOW()
)
ON CONFLICT ("key") DO NOTHING;
