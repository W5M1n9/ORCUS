-- Persistent, reusable settings and results for vulnerability-specific live replay.
-- Request/response bodies remain in the traffic store. These rows keep only
-- exchange references and operator-selected rules, so auth material is never
-- duplicated here.
CREATE TABLE IF NOT EXISTS finding_replay_profiles (
    finding_id BIGINT PRIMARY KEY REFERENCES findings(id) ON DELETE CASCADE,
    auth_steps JSONB NOT NULL DEFAULT '[]'::jsonb,
    extraction_rules JSONB NOT NULL DEFAULT '[]'::jsonb,
    verification_rules JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS finding_replay_runs (
    id BIGSERIAL PRIMARY KEY,
    finding_id BIGINT NOT NULL REFERENCES findings(id) ON DELETE CASCADE,
    source_traffic_id TEXT NOT NULL,
    replay_traffic_id TEXT,
    verdict TEXT NOT NULL CHECK (verdict IN ('success','failure','uncertain')),
    verification_rules JSONB NOT NULL DEFAULT '{}'::jsonb,
    note TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_finding_replay_runs_page ON finding_replay_runs(finding_id, id DESC);
