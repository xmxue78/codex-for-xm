CREATE TABLE survey_records (
  account TEXT NOT NULL,
  kind TEXT NOT NULL,
  id TEXT NOT NULL,
  code_key TEXT,
  revision INTEGER NOT NULL,
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_operation TEXT NOT NULL,
  PRIMARY KEY (account, kind, id)
);
--> statement-breakpoint
CREATE UNIQUE INDEX survey_record_codes ON survey_records (account, kind, code_key);
--> statement-breakpoint
CREATE TABLE survey_events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  account TEXT NOT NULL,
  operation TEXT NOT NULL,
  kind TEXT NOT NULL,
  record_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  action TEXT NOT NULL,
  note TEXT NOT NULL,
  changes TEXT NOT NULL,
  correction TEXT NOT NULL,
  actor TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  UNIQUE (account, operation)
);
--> statement-breakpoint
CREATE INDEX survey_events_feed ON survey_events (account, seq);
