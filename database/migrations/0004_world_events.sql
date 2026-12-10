CREATE TABLE IF NOT EXISTS world_events (
  id text PRIMARY KEY,
  world_id uuid NOT NULL REFERENCES worlds (id) ON DELETE CASCADE,
  tick integer NOT NULL CHECK (tick >= 0),
  event_type text NOT NULL CHECK (length(trim(event_type)) > 0),
  schema_version integer NOT NULL CHECK (schema_version > 0),
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS world_events_chronicle_idx
  ON world_events (world_id, tick ASC, id ASC);
