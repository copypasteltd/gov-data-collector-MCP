// Additive migration 5 fragment; do not rewrite installed maintenance migrations.
export const MAINTENANCE_RELIABILITY_SQL = `
ALTER TABLE maintenance_runs ADD COLUMN IF NOT EXISTS attempted_count integer NOT NULL DEFAULT 0 CHECK (attempted_count >= 0);
ALTER TABLE maintenance_runs ADD COLUMN IF NOT EXISTS next_attempt_at timestamptz;
ALTER TABLE maintenance_runs ADD COLUMN IF NOT EXISTS submission_error text;
ALTER TABLE maintenance_runs ADD COLUMN IF NOT EXISTS run_input_json jsonb;
CREATE INDEX IF NOT EXISTS maintenance_runs_submission_due_idx ON maintenance_runs(next_attempt_at,created_at) WHERE status='reserved' AND research_id IS NULL;
`;
