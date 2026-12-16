-- Migration 4: Opportunities performance-parity indexes (Afaq-Back-End 18effc4)

CREATE INDEX IF NOT EXISTS idx_opp_pub_created_at ON opportunities (publication_status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_opp_is_remote ON opportunities (is_remote);
CREATE INDEX IF NOT EXISTS idx_opp_type_id ON opportunities (opportunity_type_id);
