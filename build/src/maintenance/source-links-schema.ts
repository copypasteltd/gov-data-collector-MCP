// Additive migration 8 fragment; href hints are neither policy text nor read evidence.
export const SOURCE_LINKS_SQL = `
ALTER TABLE maintenance_sources ADD COLUMN observed_links JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE maintenance_sources ADD CONSTRAINT maintenance_sources_observed_links_check
  CHECK (jsonb_typeof(observed_links) = 'array' AND jsonb_array_length(observed_links) <= 40);
`;
