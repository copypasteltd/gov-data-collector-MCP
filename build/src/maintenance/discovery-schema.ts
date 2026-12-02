// Additive migration 6 fragment. Installed migration text must remain unchanged.
export const DISCOVERY_SQL = `
ALTER TABLE maintenance_watches
  ADD COLUMN discovery_mode TEXT NOT NULL DEFAULT 'off' CHECK (discovery_mode IN ('off','review','auto')),
  ADD COLUMN discovery_terms JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(discovery_terms)='array' AND NOT jsonb_path_exists(discovery_terms, '$[*] ? (@.type() != "string")')),
  ADD COLUMN discovery_limit INT NOT NULL DEFAULT 30 CHECK (discovery_limit BETWEEN 1 AND 100),
  ADD COLUMN parent_watch_id TEXT REFERENCES maintenance_watches(watch_id),
  ADD CONSTRAINT maintenance_discovery_child_off CHECK (parent_watch_id IS NULL OR (parent_watch_id<>watch_id AND discovery_mode='off'));
CREATE INDEX maintenance_discovery_parent_idx ON maintenance_watches(parent_watch_id) WHERE parent_watch_id IS NOT NULL;
CREATE TABLE maintenance_discovery_candidates (
  candidate_id TEXT PRIMARY KEY,
  watch_id TEXT NOT NULL REFERENCES maintenance_watches(watch_id),
  source_id TEXT NOT NULL,
  url TEXT NOT NULL CHECK (length(url)<=3000),
  title TEXT NOT NULL,
  document_kind TEXT NOT NULL CHECK (document_kind IN ('html','pdf')),
  first_seen TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen TIMESTAMPTZ NOT NULL DEFAULT now(),
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','admitted','dismissed')),
  child_watch_id TEXT UNIQUE REFERENCES maintenance_watches(watch_id),
  decision_note TEXT,
  UNIQUE (watch_id,url),
  FOREIGN KEY (watch_id,source_id) REFERENCES maintenance_sources(watch_id,source_id),
  CHECK ((status='admitted')=(child_watch_id IS NOT NULL))
);
CREATE INDEX maintenance_discovery_queue_idx ON maintenance_discovery_candidates(first_seen,candidate_id) WHERE status='new';
`;
