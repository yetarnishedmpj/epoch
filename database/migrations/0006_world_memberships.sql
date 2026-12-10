CREATE TABLE IF NOT EXISTS world_memberships (
  id uuid PRIMARY KEY,
  world_id uuid NOT NULL REFERENCES worlds (id) ON DELETE CASCADE,
  player_id text NOT NULL CHECK (length(trim(player_id)) > 0),
  mode text NOT NULL CHECK (mode IN ('observer', 'ruler', 'character', 'god')),
  civilization_id text,
  character_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (world_id, player_id)
);

CREATE INDEX IF NOT EXISTS world_memberships_world_idx
  ON world_memberships (world_id, created_at ASC);
