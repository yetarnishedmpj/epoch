CREATE TABLE IF NOT EXISTS world_invitations (
  id uuid PRIMARY KEY,
  world_id uuid NOT NULL REFERENCES worlds (id) ON DELETE CASCADE,
  invite_code text NOT NULL UNIQUE CHECK (length(trim(invite_code)) > 0),
  mode text NOT NULL CHECK (mode IN ('observer', 'ruler', 'character', 'god')),
  civilization_id text,
  accepted_by_player_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  accepted_at timestamptz
);

CREATE INDEX IF NOT EXISTS world_invitations_world_idx
  ON world_invitations (world_id, created_at DESC);
