CREATE TABLE IF NOT EXISTS world_command_receipts (
  world_id uuid NOT NULL REFERENCES worlds (id) ON DELETE CASCADE,
  command_id text NOT NULL CHECK (length(trim(command_id)) > 0),
  command_type text NOT NULL CHECK (length(trim(command_type)) > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (world_id, command_id)
);

CREATE INDEX IF NOT EXISTS world_command_receipts_world_created_at_idx
  ON world_command_receipts (world_id, created_at DESC);
