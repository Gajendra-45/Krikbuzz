-- Phase 1: Support real-world CricketData.org (CricAPI) matches alongside demo simulator
-- Leaves all existing demo match data and history completely untouched.

ALTER TABLE matches ADD COLUMN IF NOT EXISTS source VARCHAR(20) NOT NULL DEFAULT 'demo';
ALTER TABLE matches ADD COLUMN IF NOT EXISTS external_match_id VARCHAR(128);
ALTER TABLE matches ADD COLUMN IF NOT EXISTS external_status TEXT;
ALTER TABLE matches ADD COLUMN IF NOT EXISTS match_date TIMESTAMPTZ;
ALTER TABLE matches ADD COLUMN IF NOT EXISTS toss_info TEXT;
ALTER TABLE matches ADD COLUMN IF NOT EXISTS bbb_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE matches ADD COLUMN IF NOT EXISTS scorecard_json TEXT;
ALTER TABLE matches ADD COLUMN IF NOT EXISTS last_synced_at TIMESTAMPTZ;
ALTER TABLE matches ADD COLUMN IF NOT EXISTS sync_error TEXT;

ALTER TABLE balls ADD COLUMN IF NOT EXISTS external_ball_key VARCHAR(180);

CREATE INDEX IF NOT EXISTS idx_matches_source ON matches (source);
CREATE UNIQUE INDEX IF NOT EXISTS uq_balls_match_external_key ON balls (match_id, external_ball_key);
