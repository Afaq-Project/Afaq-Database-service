-- Transactional least-privilege grants and revokes for Afaq Central Database (ADR 0003).
-- Must be executed AFTER all migrations and views have been applied.

BEGIN;

-- ============================================================================
-- 1. Schema & Default Privilege Hardening (Fail-Closed)
-- ============================================================================
REVOKE CREATE ON SCHEMA public FROM PUBLIC, afaq_backend_app, afaq_ai_app;
GRANT USAGE ON SCHEMA public TO afaq_backend_app, afaq_ai_app;
GRANT ALL ON SCHEMA public TO afaq_migrator;

ALTER DEFAULT PRIVILEGES FOR ROLE afaq_migrator IN SCHEMA public
    REVOKE ALL ON TABLES FROM PUBLIC, afaq_backend_app, afaq_ai_app;
ALTER DEFAULT PRIVILEGES FOR ROLE afaq_migrator IN SCHEMA public
    REVOKE ALL ON SEQUENCES FROM PUBLIC, afaq_backend_app, afaq_ai_app;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, afaq_backend_app, afaq_ai_app;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, afaq_backend_app, afaq_ai_app;

-- ============================================================================
-- 2. afaq_migrator (CI/CD Pipeline Only)
-- ============================================================================
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO afaq_migrator;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO afaq_migrator;

-- ============================================================================
-- 3. afaq_backend_app (Afaq-Back-End Runtime)
-- ============================================================================
-- Full DML on core user, auth, profile, document, billing, notification,
-- draft, AI assistant, saved_opportunities, change_log, ai_configs, system_settings
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
    users,
    user_roles,
    oauth_identities,
    invitations,
    user_profiles,
    user_special_statuses,
    user_target_degrees,
    user_target_majors,
    user_target_institutions,
    user_educations,
    user_experiences,
    user_languages,
    user_test_results,
    documents,
    subscriptions,
    payments,
    notification_types,
    notifications,
    saved_opportunities,
    change_log,
    system_settings,
    draft_spaces,
    draft_pages,
    draft_page_versions,
    draft_attachments,
    draft_tags,
    draft_page_tags,
    draft_templates,
    ai_conversations,
    ai_messages,
    ai_configs,
    ai_message_embeddings,
    ai_edit_proposals
TO afaq_backend_app;

-- SELECT only on reference tables, opportunities, opportunity_* junctions, and match_scores
GRANT SELECT ON TABLE
    roles,
    countries,
    cities,
    institutions,
    major_categories,
    majors,
    education_levels,
    marital_statuses,
    special_statuses,
    standardized_tests,
    languages_master,
    proficiency_levels,
    document_types,
    opportunity_types,
    opportunities,
    opportunity_countries,
    opportunity_cities,
    opportunity_education_levels,
    opportunity_majors,
    opportunity_special_statuses,
    match_scores
TO afaq_backend_app;

-- ============================================================================
-- 4. afaq_ai_app (Afaq-AI-Service Runtime)
-- ============================================================================
-- Full DML on scraping, Feature 3 cleaning/opportunities, opportunity_* junctions, match_scores
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
    sources,
    source_configs,
    scraping_templates,
    scrape_operations,
    raw_listings,
    raw_grant_details,
    opportunity_cleaning_states,
    cleaning_results,
    opportunities,
    opportunity_countries,
    opportunity_cities,
    opportunity_education_levels,
    opportunity_majors,
    opportunity_special_statuses,
    match_scores
TO afaq_ai_app;

-- Scoped access on api_keys: SELECT + UPDATE(last_used_at) ONLY
GRANT SELECT ON TABLE api_keys TO afaq_ai_app;
GRANT UPDATE (last_used_at) ON TABLE api_keys TO afaq_ai_app;

-- Scoped access on user_experiences: UPDATE(embedding) ONLY (SELECT granted below)
GRANT UPDATE (embedding) ON TABLE user_experiences TO afaq_ai_app;

-- SELECT only on reference tables, system_settings, matching-relevant user tables,
-- and non-PII view v_user_profiles_matching (NO grant on user_profiles)
GRANT SELECT ON TABLE
    countries,
    cities,
    institutions,
    majors,
    major_categories,
    education_levels,
    marital_statuses,
    special_statuses,
    standardized_tests,
    languages_master,
    proficiency_levels,
    opportunity_types,
    system_settings,
    user_educations,
    user_experiences,
    user_languages,
    user_test_results,
    user_special_statuses,
    user_target_degrees,
    user_target_majors,
    user_target_institutions,
    v_user_profiles_matching
TO afaq_ai_app;

COMMIT;
