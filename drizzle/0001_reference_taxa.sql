CREATE TABLE IF NOT EXISTS survey_reference_taxa (
  catalog_version TEXT NOT NULL,
  id TEXT NOT NULL,
  scientific_name TEXT NOT NULL,
  family TEXT,
  payload TEXT NOT NULL,
  imported_at TEXT NOT NULL,
  PRIMARY KEY (catalog_version, id)
);
