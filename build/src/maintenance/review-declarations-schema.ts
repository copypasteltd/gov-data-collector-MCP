// Migration 9 only: append-only application ledger; never backfill or rewrite old publication snapshots.
export const PUBLIC_REVIEW_DECLARATIONS_SQL = `
CREATE TABLE maintenance_public_review_declarations (
 watch_id TEXT NOT NULL, version INT NOT NULL, revision INT NOT NULL CHECK(revision BETWEEN 1 AND 100),
 public_id TEXT NOT NULL, declared_at TIMESTAMPTZ NOT NULL, declared_by TEXT NOT NULL,
 snapshot_sha256 TEXT NOT NULL CHECK(snapshot_sha256 ~ '^[a-f0-9]{64}$'),
 actor_kind TEXT NOT NULL CHECK(actor_kind IN ('human','delegated_ai','unspecified')),
 statement TEXT NOT NULL CHECK(length(statement) BETWEEN 1 AND 1500),
 limitations JSONB NOT NULL CHECK(jsonb_typeof(limitations)='array' AND jsonb_array_length(limitations) BETWEEN 1 AND 10
  AND jsonb_path_query_array(limitations, '$[*] ? (@.type() == "string" && @ like_regex "^.{1,250}.{0,250}$" flag "s")')=limitations),
 previous_sha256 TEXT CHECK(previous_sha256 ~ '^[a-f0-9]{64}$'),
 declaration_sha256 TEXT NOT NULL CHECK(declaration_sha256 ~ '^[a-f0-9]{64}$'),
 PRIMARY KEY(watch_id,version,revision),
 FOREIGN KEY(watch_id,version) REFERENCES maintenance_publication_versions(watch_id,version),
 CHECK((revision=1 AND previous_sha256 IS NULL) OR (revision>1 AND previous_sha256 IS NOT NULL))
);
`;
