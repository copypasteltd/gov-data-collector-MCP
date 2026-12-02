// Additive migration 10 only. Historical HTTP 0 observations stay unknown.
export const SOURCE_INSPECTION_SQL = `
ALTER TABLE maintenance_sources
  ADD COLUMN last_byte_limit INTEGER NULL CHECK (last_byte_limit BETWEEN 1 AND 20971520),
  ADD COLUMN last_declared_bytes BIGINT NULL CHECK (last_declared_bytes BETWEEN 0 AND 9007199254740991);
ALTER TABLE maintenance_source_revisions
  ADD COLUMN byte_limit INTEGER NULL CHECK (byte_limit BETWEEN 1 AND 20971520),
  ADD COLUMN declared_bytes BIGINT NULL CHECK (declared_bytes BETWEEN 0 AND 9007199254740991);
`;
