// Additive migration8 companion: private immutable snapshots before explicit evidence supplementation.
export const REVIEW_REVISION_SQL = `
ALTER TABLE research ADD COLUMN evidence_supplement_started BOOLEAN NOT NULL DEFAULT FALSE;
CREATE TABLE maintenance_review_revisions(
 review_id TEXT NOT NULL REFERENCES maintenance_reviews(review_id),revision integer NOT NULL CHECK(revision>0),
 result_sha256 TEXT NOT NULL CHECK(result_sha256 ~ '^[a-f0-9]{64}$'),result_json JSONB NOT NULL CHECK(jsonb_typeof(result_json)='object'),
 reason TEXT NOT NULL CHECK(length(reason) BETWEEN 1 AND 2000),recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 PRIMARY KEY(review_id,revision)
);
`;
