// Migration 4 only; prior migration text and its fingerprints must never change.
export const MAINTENANCE_SQL = `
  CREATE TABLE maintenance_watches (
    watch_id TEXT PRIMARY KEY, name TEXT NOT NULL, region TEXT NOT NULL, objective TEXT NOT NULL,
    seed_urls JSONB NOT NULL CHECK (jsonb_typeof(seed_urls) = 'array'),
    enabled BOOL NOT NULL, auto_research BOOL NOT NULL,
    interval_hours INT NOT NULL CHECK (interval_hours BETWEEN 1 AND 168),
    freshness_days INT NOT NULL CHECK (freshness_days BETWEEN 1 AND 365),
    dataset_id TEXT REFERENCES geo_datasets(dataset_id), area_id TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_research_at TIMESTAMPTZ, last_research_id TEXT REFERENCES research(research_id),
    current_public_id TEXT REFERENCES publications(public_id) ON DELETE SET NULL,
    dirty BOOL NOT NULL DEFAULT FALSE,
    source_generation BIGINT NOT NULL DEFAULT 0 CHECK (source_generation BETWEEN 0 AND 9007199254740991),
    FOREIGN KEY (dataset_id, area_id) REFERENCES geo_areas(dataset_id, area_id),
    CHECK (area_id IS NULL OR dataset_id IS NOT NULL)
  );
  CREATE TABLE maintenance_sources (
    source_id TEXT PRIMARY KEY, watch_id TEXT NOT NULL REFERENCES maintenance_watches(watch_id),
    url TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('seed','discovered','evidence')),
    title TEXT, parent_source_id TEXT, enabled BOOL NOT NULL DEFAULT TRUE,
    etag TEXT, last_modified TEXT, content_sha256 TEXT, raw_sha256 TEXT,
    digest_kind TEXT CHECK (digest_kind IN ('text','pdf_bytes')), gap_code TEXT,
    last_checked_at TIMESTAMPTZ, last_changed_at TIMESTAMPTZ,
    last_http_status INT CHECK (last_http_status BETWEEN 0 AND 599), error_code TEXT,
    failure_count INT NOT NULL DEFAULT 0 CHECK (failure_count >= 0),
    next_check_at TIMESTAMPTZ NOT NULL DEFAULT now(), lease_until TIMESTAMPTZ, claimed_at TIMESTAMPTZ, lease_token TEXT,
    UNIQUE (watch_id,url), UNIQUE (watch_id,source_id),
    FOREIGN KEY (watch_id,parent_source_id) REFERENCES maintenance_sources(watch_id,source_id),
    CHECK (content_sha256 IS NULL OR content_sha256 ~ '^[a-f0-9]{64}$'),
    CHECK (raw_sha256 IS NULL OR raw_sha256 ~ '^[a-f0-9]{64}$')
  );
  CREATE INDEX maintenance_sources_due ON maintenance_sources(next_check_at,source_id) WHERE enabled;
  CREATE TABLE maintenance_source_revisions (
    revision_id TEXT PRIMARY KEY, source_id TEXT NOT NULL REFERENCES maintenance_sources(source_id),
    checked_at TIMESTAMPTZ NOT NULL DEFAULT now(), http_status INT NOT NULL,
    content_sha256 TEXT, previous_sha256 TEXT, title TEXT, excerpt TEXT NOT NULL CHECK (length(excerpt)<=12000),
    content_changed BOOL NOT NULL, status_changed BOOL NOT NULL, error_code TEXT
  );
  CREATE INDEX maintenance_revisions_recent ON maintenance_source_revisions(checked_at DESC,revision_id);
  CREATE TABLE maintenance_runs (
    run_id TEXT PRIMARY KEY, watch_id TEXT NOT NULL REFERENCES maintenance_watches(watch_id),
    run_key TEXT NOT NULL UNIQUE, owner_user_id TEXT NOT NULL,
    generation BIGINT NOT NULL CHECK (generation BETWEEN 0 AND 9007199254740991),
    basis_sha256 TEXT NOT NULL CHECK (basis_sha256 ~ '^[a-f0-9]{64}$'),
    source_basis_json JSONB NOT NULL CHECK (jsonb_typeof(source_basis_json) = 'array'),
    watch_snapshot_json JSONB NOT NULL CHECK (jsonb_typeof(watch_snapshot_json) = 'object'),
    status TEXT NOT NULL CHECK (status IN ('reserved','submitted','awaiting_review','failed','dismissed','published')),
    research_id TEXT UNIQUE, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    error_code TEXT,
    FOREIGN KEY (research_id,owner_user_id) REFERENCES research(research_id,user_id),
    UNIQUE (run_id,watch_id), UNIQUE (run_id,research_id)
  );
  CREATE UNIQUE INDEX maintenance_run_unresolved ON maintenance_runs(watch_id)
    WHERE status IN ('reserved','submitted','awaiting_review');
  CREATE TABLE maintenance_reviews (
    review_id TEXT PRIMARY KEY, run_id TEXT NOT NULL UNIQUE, watch_id TEXT NOT NULL, research_id TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending','approved','rejected')),
    result_sha256 TEXT NOT NULL CHECK (result_sha256 ~ '^[a-f0-9]{64}$'),
    result_json JSONB NOT NULL CHECK (jsonb_typeof(result_json) = 'object'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), reviewed_at TIMESTAMPTZ, review_note TEXT,
    public_id TEXT REFERENCES publications(public_id) ON DELETE SET NULL,
    FOREIGN KEY (run_id,watch_id) REFERENCES maintenance_runs(run_id,watch_id),
    FOREIGN KEY (run_id,research_id) REFERENCES maintenance_runs(run_id,research_id)
  );
  CREATE INDEX maintenance_reviews_pending ON maintenance_reviews(created_at,review_id) WHERE status='pending';
  -- Public-only snapshots deliberately do NOT retain private publication/owner/research mappings in their JSON.
  -- IDs retain their historical meaning after replacement: public_id is NOT a live-publication FK.
  CREATE TABLE maintenance_publication_versions (
    watch_id TEXT NOT NULL REFERENCES maintenance_watches(watch_id), version INT NOT NULL CHECK (version>0),
    public_id TEXT NOT NULL UNIQUE, review_id TEXT NOT NULL UNIQUE REFERENCES maintenance_reviews(review_id),
    reviewed_at TIMESTAMPTZ NOT NULL DEFAULT now(), generation BIGINT NOT NULL,
    snapshot_json JSONB NOT NULL CHECK (jsonb_typeof(snapshot_json) = 'object'
      AND NOT (snapshot_json ?| ARRAY['user_id','research_id','objective','workdir'])),
    PRIMARY KEY (watch_id,version)
  );
  CREATE TABLE maintenance_daily_limits (
    day DATE PRIMARY KEY, checks INT NOT NULL DEFAULT 0 CHECK (checks>=0),
    research INT NOT NULL DEFAULT 0 CHECK (research>=0)
  );
  CREATE TABLE maintenance_audit_events (
    event_id TEXT PRIMARY KEY, watch_id TEXT REFERENCES maintenance_watches(watch_id),
    run_id TEXT REFERENCES maintenance_runs(run_id), review_id TEXT REFERENCES maintenance_reviews(review_id),
    actor TEXT NOT NULL, action TEXT NOT NULL, at TIMESTAMPTZ NOT NULL DEFAULT now(),
    detail_json JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(detail_json)='object')
  );
`;
