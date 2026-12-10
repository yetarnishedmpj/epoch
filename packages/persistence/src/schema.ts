import {
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

export const worlds = pgTable("worlds", {
  id: uuid("id").primaryKey(),
  name: text("name").notNull(),
  seed: integer("seed").notNull(),
  stateVersion: integer("state_version").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const worldStates = pgTable("world_states", {
  worldId: uuid("world_id")
    .primaryKey()
    .references(() => worlds.id, { onDelete: "cascade" }),
  revision: integer("revision").notNull(),
  schemaVersion: integer("schema_version").notNull(),
  state: jsonb("state").$type<unknown>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const worldSnapshots = pgTable(
  "world_snapshots",
  {
    worldId: uuid("world_id")
      .notNull()
      .references(() => worlds.id, { onDelete: "cascade" }),
    revision: integer("revision").notNull(),
    schemaVersion: integer("schema_version").notNull(),
    state: jsonb("state").$type<unknown>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.worldId, table.revision] })],
);

export const worldEvents = pgTable("world_events", {
  id: text("id").primaryKey(),
  worldId: uuid("world_id")
    .notNull()
    .references(() => worlds.id, { onDelete: "cascade" }),
  tick: integer("tick").notNull(),
  type: text("event_type").notNull(),
  schemaVersion: integer("schema_version").notNull(),
  payload: jsonb("payload").$type<unknown>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const worldCommandReceipts = pgTable(
  "world_command_receipts",
  {
    worldId: uuid("world_id")
      .notNull()
      .references(() => worlds.id, { onDelete: "cascade" }),
    commandId: text("command_id").notNull(),
    commandType: text("command_type").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.worldId, table.commandId] })],
);

export const worldMemberships = pgTable("world_memberships", {
  id: uuid("id").primaryKey(),
  worldId: uuid("world_id")
    .notNull()
    .references(() => worlds.id, { onDelete: "cascade" }),
  playerId: text("player_id").notNull(),
  mode: text("mode").notNull(),
  civilizationId: text("civilization_id"),
  characterId: text("character_id"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const worldInvitations = pgTable("world_invitations", {
  id: uuid("id").primaryKey(),
  worldId: uuid("world_id")
    .notNull()
    .references(() => worlds.id, { onDelete: "cascade" }),
  inviteCode: text("invite_code").notNull(),
  mode: text("mode").notNull(),
  civilizationId: text("civilization_id"),
  acceptedByPlayerId: text("accepted_by_player_id"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
});
