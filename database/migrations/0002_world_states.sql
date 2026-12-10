CREATE TABLE IF NOT EXISTS world_states (
  world_id uuid PRIMARY KEY REFERENCES worlds (id) ON DELETE CASCADE,
  revision integer NOT NULL CHECK (revision > 0),
  schema_version integer NOT NULL CHECK (schema_version > 0),
  state jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
