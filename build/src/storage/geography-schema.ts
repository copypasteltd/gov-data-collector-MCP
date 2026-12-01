// Migration 2 only. Snapshot keys are composite: no parent/source/link may cross datasets.
export const GEOGRAPHY_SQL = `
  CREATE TABLE geo_datasets (
    dataset_id TEXT PRIMARY KEY CHECK (length(btrim(dataset_id)) > 0),
    datahash TEXT NOT NULL CHECK (datahash ~ '^[0-9a-f]{64}$'),
    metadata JSONB NOT NULL CHECK (jsonb_typeof(metadata) = 'object'),
    active BOOL NOT NULL DEFAULT FALSE
  );
  CREATE UNIQUE INDEX geo_datasets_one_active_idx ON geo_datasets(active) WHERE active;

  CREATE TABLE geo_areas (
    dataset_id TEXT NOT NULL REFERENCES geo_datasets(dataset_id) ON DELETE CASCADE,
    area_id TEXT NOT NULL CHECK (length(btrim(area_id)) > 0),
    parent_id TEXT,
    name TEXT NOT NULL CHECK (length(btrim(name)) > 0),
    level SMALLINT NOT NULL CHECK (level BETWEEN 1 AND 4),
    kind TEXT NOT NULL CHECK (kind IN ('province','city','district','county_city','county','autonomous_county','town','township','ethnic_township','street','functional_area','service_unit')),
    service_code TEXT CHECK (service_code IS NULL OR length(btrim(service_code)) > 0),
    is_administrative BOOL NOT NULL,
    city_name TEXT,
    county_name TEXT,
    verification TEXT NOT NULL CHECK (verification IN ('official_annual','official_change_reconciled','service_observed','candidate')),
    evidence JSONB NOT NULL CHECK (jsonb_typeof(evidence) = 'array'),
    aliases JSONB NOT NULL CHECK (jsonb_typeof(aliases) = 'array'),
    gaps JSONB NOT NULL CHECK (jsonb_typeof(gaps) = 'array'),
    PRIMARY KEY (dataset_id, area_id),
    UNIQUE (dataset_id, service_code),
    FOREIGN KEY (dataset_id, parent_id) REFERENCES geo_areas(dataset_id, area_id),
    CHECK (parent_id IS NULL OR parent_id <> area_id),
    CHECK ((level = 1 AND parent_id IS NULL) OR (level > 1 AND parent_id IS NOT NULL)),
    CHECK ((is_administrative AND kind NOT IN ('functional_area','service_unit')) OR (NOT is_administrative AND kind IN ('functional_area','service_unit'))),
    CHECK (NOT is_administrative OR (level = 1 AND kind = 'province') OR (level = 2 AND kind = 'city') OR (level = 3 AND kind IN ('district','county_city','county','autonomous_county')) OR (level = 4 AND kind IN ('town','township','ethnic_township','street')))
  );
  CREATE INDEX geo_areas_parent_idx ON geo_areas(dataset_id, parent_id, name, area_id);
  CREATE INDEX geo_areas_level_idx ON geo_areas(dataset_id, level, is_administrative);

  CREATE TABLE geo_sources (
    dataset_id TEXT NOT NULL REFERENCES geo_datasets(dataset_id) ON DELETE CASCADE,
    source_id TEXT NOT NULL CHECK (length(btrim(source_id)) > 0),
    area_id TEXT,
    name TEXT NOT NULL CHECK (length(btrim(name)) > 0),
    kind TEXT NOT NULL CHECK (kind IN ('government_home','policy_catalog','govinfo','service_directory','township_directory','functional_area')),
    url TEXT NOT NULL CHECK (length(btrim(url)) > 0),
    discovered_from TEXT NOT NULL,
    check_status TEXT NOT NULL CHECK (check_status IN ('http_checked','official_link_observed','unmatched','unavailable')),
    http_status SMALLINT CHECK (http_status IS NULL OR http_status BETWEEN 100 AND 599),
    title TEXT,
    checked_at TEXT,
    service_code TEXT,
    gaps JSONB NOT NULL CHECK (jsonb_typeof(gaps) = 'array'),
    PRIMARY KEY (dataset_id, source_id),
    FOREIGN KEY (dataset_id, area_id) REFERENCES geo_areas(dataset_id, area_id)
  );
  CREATE INDEX geo_sources_area_idx ON geo_sources(dataset_id, area_id);

  CREATE TABLE geo_policy_links (
    dataset_id TEXT NOT NULL REFERENCES geo_datasets(dataset_id) ON DELETE CASCADE,
    public_id TEXT NOT NULL REFERENCES publications(public_id) ON DELETE CASCADE,
    policy_id TEXT NOT NULL CHECK (length(btrim(policy_id)) > 0),
    area_id TEXT NOT NULL,
    relation TEXT NOT NULL CHECK (relation IN ('research_context','issuer_location','explicit_applicability')),
    applicability_kind TEXT NOT NULL CHECK (applicability_kind IN ('national','subnational','unknown')),
    evidence TEXT NOT NULL CHECK (length(btrim(evidence)) > 0),
    -- Pin the entire already-public policy, not its title or mutable array position.
    -- Readers also recheck its JSONB policy_id, current public position and real origin.
    policy_snapshot JSONB NOT NULL CHECK (jsonb_typeof(policy_snapshot) = 'object'),
    PRIMARY KEY (dataset_id, public_id, policy_id, area_id, relation),
    FOREIGN KEY (dataset_id, area_id) REFERENCES geo_areas(dataset_id, area_id)
  );
  CREATE INDEX geo_policy_links_area_idx ON geo_policy_links(dataset_id, area_id);
`;
