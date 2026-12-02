// Additive migration 6 fragment; combine in the main migration without changing prior SQL.
export const ATTACHMENT_MONITOR_SQL = `
ALTER TABLE maintenance_sources DROP CONSTRAINT maintenance_sources_digest_kind_check;
ALTER TABLE maintenance_sources ADD CONSTRAINT maintenance_sources_digest_kind_check
  CHECK (digest_kind IN ('text','pdf_bytes','attachment_bytes'));
`;
