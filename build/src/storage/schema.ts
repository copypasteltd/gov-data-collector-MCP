// Source-only migrations: initialize() applies these in one transaction under a service-scoped xact lock.
// Both advisory-lock keys are private to this service, not a database-wide/global lock.
import { GEOGRAPHY_SQL } from './geography-schema.js';
import { GEOGRAPHY_CONTENT_SQL } from './geography-content.js';
import { MAINTENANCE_SQL } from '../maintenance/schema.js';
import { MAINTENANCE_RELIABILITY_SQL } from '../maintenance/reliability-schema.js';
import { PUBLIC_SERVICE_RELIABILITY_SQL } from './public-service-schema.js';
import { DISCOVERY_SQL } from '../maintenance/discovery-schema.js';
import { ATTACHMENT_MONITOR_SQL } from '../maintenance/attachment-schema.js';
import {SOURCE_ARCHIVE_SQL}from'../maintenance/archive-schema.js';
import {SOURCE_LINKS_SQL}from'../maintenance/source-links-schema.js';
import {REVIEW_REVISION_SQL}from'../maintenance/review-revision-schema.js';
import{PUBLIC_REVIEW_DECLARATIONS_SQL}from'../maintenance/review-declarations-schema.js';
import{SOURCE_INSPECTION_SQL}from'../maintenance/inspection-schema.js';

export const ADVISORY_NAMESPACE = 1347374169;
export const MIGRATION_LOCK_KEY = 1;
export const RUNTIME_LOCK_KEY = 2;

export const MIGRATIONS: readonly { version: number; name: string; sql: string }[] = [
  {
    version: 1,
    name: 'postgres_policy_storage',
    sql: `
      CREATE TABLE research (
        research_id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        idempotency_key TEXT NOT NULL,
        input_hash TEXT NOT NULL CHECK (length(input_hash) = 64),
        input_json JSONB NOT NULL CHECK (jsonb_typeof(input_json) = 'object'),
        harness_session_id TEXT,
        status TEXT NOT NULL CHECK (status IN ('queued', 'starting', 'running', 'needs_input', 'cancel_pending', 'interrupted', 'completed', 'failed', 'cancelled')),
        stage TEXT NOT NULL,
        question_json JSONB CHECK (question_json IS NULL OR jsonb_typeof(question_json) = 'object'),
        created_at TIMESTAMPTZ NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL,
        started_at TIMESTAMPTZ,
        finished_at TIMESTAMPTZ,
        result_path TEXT,
        result_json JSONB CHECK (result_json IS NULL OR jsonb_typeof(result_json) = 'object'),
        error_json JSONB CHECK (error_json IS NULL OR jsonb_typeof(error_json) = 'object'),
        workdir TEXT NOT NULL,
        submit_started BOOL NOT NULL DEFAULT FALSE,
        cancel_reason TEXT,
        runtime_cursor BIGINT NOT NULL DEFAULT 0 CHECK (runtime_cursor BETWEEN 0 AND 9007199254740991),
        event_seq BIGINT NOT NULL DEFAULT 0 CHECK (event_seq BETWEEN 0 AND 9007199254740991),
        UNIQUE (user_id, idempotency_key),
        UNIQUE (research_id, user_id)
      );
      CREATE INDEX research_user_created_idx ON research(user_id, created_at DESC, research_id DESC);
      CREATE INDEX research_status_created_idx ON research(status, created_at ASC, research_id ASC);
      CREATE INDEX research_queued_idx ON research(created_at ASC, research_id ASC) WHERE status = 'queued';

      CREATE TABLE events (
        research_id TEXT NOT NULL REFERENCES research(research_id) ON DELETE CASCADE,
        seq BIGINT NOT NULL CHECK (seq BETWEEN 1 AND 9007199254740991),
        time TIMESTAMPTZ NOT NULL,
        kind TEXT NOT NULL,
        message TEXT NOT NULL,
        PRIMARY KEY (research_id, seq)
      );

      CREATE TABLE replies (
        user_id TEXT NOT NULL,
        research_id TEXT NOT NULL,
        question_id TEXT NOT NULL,
        idempotency_key TEXT NOT NULL,
        answer TEXT NOT NULL,
        state TEXT NOT NULL CHECK (state IN ('reserved', 'submitted', 'unknown')),
        created_at TIMESTAMPTZ NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL,
        PRIMARY KEY (user_id, research_id, question_id),
        UNIQUE (user_id, research_id, question_id, idempotency_key),
        FOREIGN KEY (research_id, user_id) REFERENCES research(research_id, user_id) ON DELETE CASCADE
      );

      CREATE TABLE publications (
        public_id TEXT PRIMARY KEY,
        research_id TEXT NOT NULL UNIQUE,
        user_id TEXT NOT NULL,
        title TEXT NOT NULL,
        published_at TIMESTAMPTZ NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL,
        origin TEXT NOT NULL CHECK (origin IN ('real', 'demo')),
        policies_json JSONB NOT NULL CHECK (jsonb_typeof(policies_json) = 'array'),
        evidence_json JSONB NOT NULL CHECK (jsonb_typeof(evidence_json) = 'array'),
        review_note TEXT NOT NULL,
        partial BOOL NOT NULL DEFAULT TRUE,
        gaps_json JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(gaps_json) = 'array'),
        FOREIGN KEY (research_id, user_id) REFERENCES research(research_id, user_id) ON DELETE CASCADE
      );
      CREATE INDEX publications_origin_updated_idx ON publications(origin, updated_at DESC, public_id DESC);
      CREATE INDEX publications_real_updated_idx ON publications(updated_at DESC, public_id DESC) WHERE origin = 'real';
      CREATE INDEX publications_policies_gin_idx ON publications USING GIN (policies_json jsonb_path_ops);
    `,
  },
  { version: 2, name: 'postgres_geography_snapshots', sql: GEOGRAPHY_SQL },
  { version: 3, name: 'postgres_geography_system_content', sql: GEOGRAPHY_CONTENT_SQL },
  { version: 4, name: 'postgres_policy_maintenance', sql: MAINTENANCE_SQL },
  { version: 5, name: 'postgres_policy_service_reliability', sql: MAINTENANCE_RELIABILITY_SQL + PUBLIC_SERVICE_RELIABILITY_SQL },
  { version: 6, name: 'postgres_document_discovery', sql: DISCOVERY_SQL + ATTACHMENT_MONITOR_SQL },
  {version:7,name:'postgres_source_archives',sql:SOURCE_ARCHIVE_SQL},
  {version:8,name:'postgres_observed_source_links_and_review_evidence_revisions',sql:SOURCE_LINKS_SQL+REVIEW_REVISION_SQL},
  {version:9,name:'postgres_public_review_declarations',sql:PUBLIC_REVIEW_DECLARATIONS_SQL},
  {version:10,name:'postgres_bounded_source_inspection_facts',sql:SOURCE_INSPECTION_SQL},
];
