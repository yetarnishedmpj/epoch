CREATE TABLE IF NOT EXISTS worlds (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  seed integer NOT NULL,
  state_version integer NOT NULL DEFAULT 1 CHECK (state_version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT worlds_name_not_blank CHECK (length(trim(name)) > 0)
);

CREATE INDEX IF NOT EXISTS worlds_created_at_idx ON worlds (created_at DESC);
