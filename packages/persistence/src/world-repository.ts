import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import type { WorldEvent } from "@epoch/contracts";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as schema from "./schema.js";

export interface NewWorld {
  readonly id: string;
  readonly name: string;
  readonly seed: number;
}

export interface PersistedWorld extends NewWorld {
  readonly stateVersion: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface PersistedWorldState<TState = unknown> {
  readonly worldId: string;
  readonly revision: number;
  readonly schemaVersion: number;
  readonly state: TState;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface SaveWorldState<TState> {
  readonly worldId: string;
  readonly expectedRevision: number;
  readonly schemaVersion: number;
  readonly state: TState;
}

export interface CreateWorldSnapshot<TState> {
  readonly worldId: string;
  readonly revision: number;
  readonly schemaVersion: number;
  readonly state: TState;
}

export interface PersistedWorldEvent<TPayload = unknown>
  extends WorldEvent<TPayload> {
  readonly schemaVersion: number;
  readonly createdAt: Date;
}

export interface CommandReceipt {
  readonly worldId: string;
  readonly commandId: string;
  readonly commandType: string;
  readonly createdAt: Date;
}

export interface UpsertWorldMembership {
  readonly id: string;
  readonly worldId: string;
  readonly playerId: string;
  readonly mode: string;
  readonly civilizationId?: string | null;
  readonly characterId?: string | null;
}

export interface PersistedWorldMembership {
  readonly id: string;
  readonly worldId: string;
  readonly playerId: string;
  readonly mode: string;
  readonly civilizationId: string | null;
  readonly characterId: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface CreateWorldInvitation {
  readonly id: string;
  readonly worldId: string;
  readonly inviteCode: string;
  readonly mode: string;
  readonly civilizationId?: string | null;
}

export interface PersistedWorldInvitation {
  readonly id: string;
  readonly worldId: string;
  readonly inviteCode: string;
  readonly mode: string;
  readonly civilizationId: string | null;
  readonly acceptedByPlayerId: string | null;
  readonly createdAt: Date;
  readonly acceptedAt: Date | null;
}

export interface PersistAcceptedResolution<TState, TPayload> {
  readonly worldId: string;
  readonly commandId: string;
  readonly commandType: string;
  readonly expectedRevision: number;
  readonly schemaVersion: number;
  readonly state: TState;
  readonly events: readonly WorldEvent<TPayload>[];
}

export interface CreateWorldWithInitialState<TState> {
  readonly id: string;
  readonly name: string;
  readonly seed: number;
  readonly schemaVersion: number;
  readonly state: TState;
}

export class WorldStateConflictError extends Error {
  public constructor(worldId: string, expectedRevision: number) {
    super(
      `world state revision conflict for ${worldId}; expected revision ${expectedRevision}`,
    );
    this.name = "WorldStateConflictError";
  }
}

export class WorldSnapshotAlreadyExistsError extends Error {
  public constructor(worldId: string, revision: number) {
    super(
      `world snapshot already exists for ${worldId} at revision ${revision}`,
    );
    this.name = "WorldSnapshotAlreadyExistsError";
  }
}

export class WorldEventAlreadyExistsError extends Error {
  public constructor(eventId: string) {
    super(`world event already exists: ${eventId}`);
    this.name = "WorldEventAlreadyExistsError";
  }
}

export class WorldCommandAlreadyReceivedError extends Error {
  public constructor(worldId: string, commandId: string) {
    super(`world command already received: ${worldId}/${commandId}`);
    this.name = "WorldCommandAlreadyReceivedError";
  }
}

function isUniqueConstraintError(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("cause" in error))
    return false;
  const cause = error.cause;
  return (
    typeof cause === "object" &&
    cause !== null &&
    "code" in cause &&
    cause.code === "23505"
  );
}

type Database = NodePgDatabase<typeof schema>;

export class WorldRepository {
  public constructor(private readonly db: Database) {}

  public async create(input: NewWorld): Promise<PersistedWorld> {
    const [world] = await this.db
      .insert(schema.worlds)
      .values(input)
      .returning();
    if (!world) throw new Error("world creation returned no row");
    return world;
  }

  public async createWithInitialState<TState>(
    input: CreateWorldWithInitialState<TState>,
  ): Promise<PersistedWorldState<TState>> {
    return this.db.transaction(async (transaction) => {
      const repository = new WorldRepository(transaction as Database);
      await repository.create({
        id: input.id,
        name: input.name,
        seed: input.seed,
      });
      const state = await repository.saveState({
        worldId: input.id,
        expectedRevision: 0,
        schemaVersion: input.schemaVersion,
        state: input.state,
      });
      await repository.createSnapshot({
        worldId: input.id,
        revision: state.revision,
        schemaVersion: input.schemaVersion,
        state: input.state,
      });
      return state;
    });
  }

  public async findById(id: string): Promise<PersistedWorld | undefined> {
    const [world] = await this.db
      .select()
      .from(schema.worlds)
      .where(eq(schema.worlds.id, id));
    return world;
  }

  public async listWorlds(): Promise<readonly PersistedWorld[]> {
    return this.db
      .select()
      .from(schema.worlds)
      .orderBy(desc(schema.worlds.createdAt), asc(schema.worlds.id));
  }

  public async saveState<TState>(
    input: SaveWorldState<TState>,
  ): Promise<PersistedWorldState<TState>> {
    if (!Number.isInteger(input.expectedRevision) || input.expectedRevision < 0)
      throw new Error("expected revision must be a non-negative integer");
    if (!Number.isInteger(input.schemaVersion) || input.schemaVersion < 1)
      throw new Error("schema version must be a positive integer");
    const [persisted] = await this.db
      .insert(schema.worldStates)
      .values({
        worldId: input.worldId,
        revision: input.expectedRevision + 1,
        schemaVersion: input.schemaVersion,
        state: input.state,
      })
      .onConflictDoUpdate({
        target: schema.worldStates.worldId,
        set: {
          revision: sql`${schema.worldStates.revision} + 1`,
          schemaVersion: input.schemaVersion,
          state: input.state,
          updatedAt: sql`now()`,
        },
        where: eq(schema.worldStates.revision, input.expectedRevision),
      })
      .returning();
    if (!persisted)
      throw new WorldStateConflictError(input.worldId, input.expectedRevision);
    return persisted as PersistedWorldState<TState>;
  }

  public async findStateByWorldId<TState>(
    worldId: string,
  ): Promise<PersistedWorldState<TState> | undefined> {
    const [state] = await this.db
      .select()
      .from(schema.worldStates)
      .where(eq(schema.worldStates.worldId, worldId));
    return state as PersistedWorldState<TState> | undefined;
  }

  public async createSnapshot<TState>(
    input: CreateWorldSnapshot<TState>,
  ): Promise<PersistedWorldState<TState>> {
    if (!Number.isInteger(input.revision) || input.revision < 1)
      throw new Error("snapshot revision must be a positive integer");
    if (!Number.isInteger(input.schemaVersion) || input.schemaVersion < 1)
      throw new Error("schema version must be a positive integer");
    let snapshot;
    try {
      [snapshot] = await this.db
        .insert(schema.worldSnapshots)
        .values(input)
        .returning();
    } catch (error) {
      if (isUniqueConstraintError(error))
        throw new WorldSnapshotAlreadyExistsError(
          input.worldId,
          input.revision,
        );
      throw error;
    }
    if (!snapshot) throw new Error("snapshot creation returned no row");
    return snapshot as PersistedWorldState<TState>;
  }

  public async findSnapshotByRevision<TState>(
    worldId: string,
    revision: number,
  ): Promise<PersistedWorldState<TState> | undefined> {
    const [snapshot] = await this.db
      .select()
      .from(schema.worldSnapshots)
      .where(
        and(
          eq(schema.worldSnapshots.worldId, worldId),
          eq(schema.worldSnapshots.revision, revision),
        ),
      );
    return snapshot as PersistedWorldState<TState> | undefined;
  }

  public async appendEvents<TPayload>(
    events: readonly WorldEvent<TPayload>[],
    schemaVersion: number,
  ): Promise<readonly PersistedWorldEvent<TPayload>[]> {
    if (!Number.isInteger(schemaVersion) || schemaVersion < 1)
      throw new Error("schema version must be a positive integer");
    if (events.length === 0) return [];
    for (const event of events) {
      if (!event.id.trim()) throw new Error("world event id is required");
      if (!event.worldId.trim())
        throw new Error("world event world ID is required");
      if (!Number.isInteger(event.tick) || event.tick < 0)
        throw new Error("world event tick must be a non-negative integer");
      if (!event.type.trim()) throw new Error("world event type is required");
    }
    try {
      const persisted = await this.db
        .insert(schema.worldEvents)
        .values(
          events.map((event) => ({
            ...event,
            schemaVersion,
          })),
        )
        .returning();
      return persisted as PersistedWorldEvent<TPayload>[];
    } catch (error) {
      if (isUniqueConstraintError(error))
        throw new WorldEventAlreadyExistsError(events[0]!.id);
      throw error;
    }
  }

  public async listEvents<TPayload>(
    worldId: string,
  ): Promise<readonly PersistedWorldEvent<TPayload>[]> {
    const events = await this.db
      .select()
      .from(schema.worldEvents)
      .where(eq(schema.worldEvents.worldId, worldId))
      .orderBy(asc(schema.worldEvents.tick), asc(schema.worldEvents.id));
    return events as PersistedWorldEvent<TPayload>[];
  }

  public async recordCommandReceipt(
    worldId: string,
    commandId: string,
    commandType: string,
  ): Promise<CommandReceipt> {
    if (!worldId.trim())
      throw new Error("command receipt world ID is required");
    if (!commandId.trim()) throw new Error("command receipt ID is required");
    if (!commandType.trim())
      throw new Error("command receipt type is required");
    try {
      const [receipt] = await this.db
        .insert(schema.worldCommandReceipts)
        .values({ worldId, commandId, commandType })
        .returning();
      if (!receipt) throw new Error("command receipt creation returned no row");
      return receipt;
    } catch (error) {
      if (isUniqueConstraintError(error))
        throw new WorldCommandAlreadyReceivedError(worldId, commandId);
      throw error;
    }
  }

  public async hasCommandReceipt(
    worldId: string,
    commandId: string,
  ): Promise<boolean> {
    const [receipt] = await this.db
      .select({ commandId: schema.worldCommandReceipts.commandId })
      .from(schema.worldCommandReceipts)
      .where(
        and(
          eq(schema.worldCommandReceipts.worldId, worldId),
          eq(schema.worldCommandReceipts.commandId, commandId),
        ),
      );
    return receipt !== undefined;
  }

  public async upsertMembership(
    input: UpsertWorldMembership,
  ): Promise<PersistedWorldMembership> {
    if (!input.playerId.trim()) throw new Error("playerId is required");
    const [membership] = await this.db
      .insert(schema.worldMemberships)
      .values({
        id: input.id,
        worldId: input.worldId,
        playerId: input.playerId,
        mode: input.mode,
        civilizationId: input.civilizationId ?? null,
        characterId: input.characterId ?? null,
      })
      .onConflictDoUpdate({
        target: [
          schema.worldMemberships.worldId,
          schema.worldMemberships.playerId,
        ],
        set: {
          mode: input.mode,
          civilizationId: input.civilizationId ?? null,
          characterId: input.characterId ?? null,
          updatedAt: sql`now()`,
        },
      })
      .returning();
    if (!membership) throw new Error("membership upsert returned no row");
    return membership;
  }

  public async findMembership(
    worldId: string,
    playerId: string,
  ): Promise<PersistedWorldMembership | undefined> {
    const [membership] = await this.db
      .select()
      .from(schema.worldMemberships)
      .where(
        and(
          eq(schema.worldMemberships.worldId, worldId),
          eq(schema.worldMemberships.playerId, playerId),
        ),
      );
    return membership;
  }

  public async listMemberships(
    worldId: string,
  ): Promise<readonly PersistedWorldMembership[]> {
    return this.db
      .select()
      .from(schema.worldMemberships)
      .where(eq(schema.worldMemberships.worldId, worldId))
      .orderBy(asc(schema.worldMemberships.createdAt));
  }

  public async createInvitation(
    input: CreateWorldInvitation,
  ): Promise<PersistedWorldInvitation> {
    if (!input.inviteCode.trim()) throw new Error("inviteCode is required");
    const [invite] = await this.db
      .insert(schema.worldInvitations)
      .values({
        id: input.id,
        worldId: input.worldId,
        inviteCode: input.inviteCode,
        mode: input.mode,
        civilizationId: input.civilizationId ?? null,
      })
      .returning();
    if (!invite) throw new Error("invitation creation returned no row");
    return invite;
  }

  public async acceptInvitation(
    inviteCode: string,
    playerId: string,
    membershipId: string,
  ): Promise<
    | {
        readonly invitation: PersistedWorldInvitation;
        readonly membership: PersistedWorldMembership;
      }
    | undefined
  > {
    if (!playerId.trim()) throw new Error("playerId is required");
    return this.db.transaction(async (transaction) => {
      const [accepted] = await transaction
        .update(schema.worldInvitations)
        .set({
          acceptedByPlayerId: playerId,
          acceptedAt: sql`now()`,
        })
        .where(
          and(
            eq(schema.worldInvitations.inviteCode, inviteCode),
            isNull(schema.worldInvitations.acceptedAt),
          ),
        )
        .returning();
      if (!accepted) return undefined;
      const repo = new WorldRepository(transaction as Database);
      const membership = await repo.upsertMembership({
        id: membershipId,
        worldId: accepted.worldId,
        playerId,
        mode: accepted.mode,
        civilizationId: accepted.civilizationId,
      });
      return { invitation: accepted, membership };
    });
  }

  public async persistAcceptedResolution<TState, TPayload>(
    input: PersistAcceptedResolution<TState, TPayload>,
  ): Promise<PersistedWorldState<TState>> {
    if (!Number.isInteger(input.expectedRevision) || input.expectedRevision < 0)
      throw new Error("expected revision must be a non-negative integer");
    if (!Number.isInteger(input.schemaVersion) || input.schemaVersion < 1)
      throw new Error("schema version must be a positive integer");
    return this.db.transaction(async (transaction) => {
      const repository = new WorldRepository(transaction as Database);
      await repository.recordCommandReceipt(
        input.worldId,
        input.commandId,
        input.commandType,
      );
      const state = await repository.saveState({
        worldId: input.worldId,
        expectedRevision: input.expectedRevision,
        schemaVersion: input.schemaVersion,
        state: input.state,
      });
      await repository.createSnapshot({
        worldId: input.worldId,
        revision: state.revision,
        schemaVersion: input.schemaVersion,
        state: input.state,
      });
      await repository.appendEvents(input.events, input.schemaVersion);
      return state;
    });
  }
}
