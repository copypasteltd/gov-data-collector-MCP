// Migration 7 fragment only. Never rewrite any already-applied migration.
export const SOURCE_ARCHIVE_SQL = `
  CREATE TABLE maintenance_source_archives (
    source_id TEXT NOT NULL REFERENCES maintenance_sources(source_id) ON DELETE CASCADE,
    sha256 TEXT NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
    source_url TEXT NOT NULL, final_url TEXT NOT NULL, content_type TEXT NOT NULL, title TEXT,
    bytes BYTEA NOT NULL CHECK (octet_length(bytes) > 0 AND octet_length(bytes) <= 3145728),
    first_seen TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    last_seen TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (source_id, sha256)
  );
  CREATE INDEX maintenance_source_archives_recent ON maintenance_source_archives(last_seen, source_id, sha256);
`;
