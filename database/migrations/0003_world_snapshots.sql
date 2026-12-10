CREATE TABLE IF NOT EXISTS world_snapshots (
  world_id uuid NOT NULL REFERENCES worlds (id) ON DELETE CASCADE,
  revision integer NOT NULL CHECK (revision > 0),
  schema_version integer NOT NULL CHECK (schema_version > 0),
  state jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (world_id, revision)
);

CREATE INDEX IF NOT EXISTS world_snapshots_world_created_at_idx
  ON world_snapshots (world_id, created_at DESC);
