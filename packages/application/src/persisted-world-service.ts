import { randomUUID } from "node:crypto";
import type { WorldCommand } from "@epoch/contracts";
import {
  WorldCommandAlreadyReceivedError,
  WorldStateConflictError,
  type PersistedWorld,
  type PersistedWorldEvent,
  type PersistedWorldMembership,
  type WorldRepository,
} from "@epoch/persistence";
import {
  authorizeWorldCommand,
  createInitialWorld,
  InitialWorldCommandProcessor,
  projectWorldForMember,
  type FilteredWorldView,
  type InitialWorld,
  type PlayerMode,
  type WorldCommandExecution,
  type WorldMember,
} from "@epoch/world";

export interface CreatePersistedWorldInput {
  readonly name: string;
  readonly seed: number;
}

export interface JoinWorldInput {
  readonly worldId: string;
  readonly playerId: string;
  readonly mode: PlayerMode;
  readonly civilizationId?: string;
  readonly characterId?: string;
}

export interface CreateInvitationInput {
  readonly worldId: string;
  readonly mode: PlayerMode;
  readonly civilizationId?: string;
}

export interface WorldInvitationSummary {
  readonly id: string;
  readonly worldId: string;
  readonly inviteCode: string;
  readonly mode: PlayerMode;
  readonly civilizationId?: string;
}

export interface ExecuteWorldCommandOptions {
  readonly expectedRevision?: number;
}

export class PersistedWorldNotFoundError extends Error {
  public constructor(worldId: string) {
    super(`persisted world state not found: ${worldId}`);
    this.name = "PersistedWorldNotFoundError";
  }
}

export class WorldMembershipNotFoundError extends Error {
  public constructor(worldId: string, playerId: string) {
    super(`world membership not found for ${playerId} in ${worldId}`);
    this.name = "WorldMembershipNotFoundError";
  }
}

export class WorldCommandUnauthorizedError extends Error {
  public constructor(reason: string) {
    super(reason);
    this.name = "WorldCommandUnauthorizedError";
  }
}

export class WorldInvitationUnavailableError extends Error {
  public constructor(inviteCode: string) {
    super(`world invitation not found or already accepted: ${inviteCode}`);
    this.name = "WorldInvitationUnavailableError";
  }
}

function toWorldMember(record: PersistedWorldMembership): WorldMember {
  return {
    id: record.id,
    worldId: record.worldId,
    playerId: record.playerId,
    mode: record.mode as PlayerMode,
    ...(record.civilizationId !== null
      ? { civilizationId: record.civilizationId }
      : {}),
    ...(record.characterId !== null ? { characterId: record.characterId } : {}),
  };
}

function hydrateInitialWorld(worldId: string, state: unknown): InitialWorld {
  if (
    typeof state !== "object" ||
    state === null ||
    !("id" in state) ||
    state.id !== worldId
  )
    throw new Error(`persisted world state is invalid for ${worldId}`);
  return state as InitialWorld;
}

export class PersistedWorldService {
  public constructor(private readonly worlds: WorldRepository) {}

  public async createWorld(
    input: CreatePersistedWorldInput,
  ): Promise<InitialWorld> {
    const id = randomUUID();
    const initial = createInitialWorld({
      id,
      name: input.name,
      seed: input.seed,
    });
    await this.worlds.createWithInitialState({
      id,
      name: initial.name,
      seed: initial.seed,
      schemaVersion: 1,
      state: initial,
    });
    return initial;
  }

  public async listWorlds(): Promise<readonly PersistedWorld[]> {
    return this.worlds.listWorlds();
  }

  public async getWorld(worldId: string): Promise<InitialWorld> {
    const stored = await this.worlds.findStateByWorldId<InitialWorld>(worldId);
    if (!stored) throw new PersistedWorldNotFoundError(worldId);
    return hydrateInitialWorld(worldId, stored.state);
  }

  public async getSnapshot(
    worldId: string,
    revision: number,
  ): Promise<InitialWorld> {
    const snapshot = await this.worlds.findSnapshotByRevision<InitialWorld>(
      worldId,
      revision,
    );
    if (!snapshot) throw new PersistedWorldNotFoundError(worldId);
    return hydrateInitialWorld(worldId, snapshot.state);
  }

  public async listEvents(
    worldId: string,
  ): Promise<readonly PersistedWorldEvent[]> {
    const stored = await this.worlds.findById(worldId);
    if (!stored) throw new PersistedWorldNotFoundError(worldId);
    return this.worlds.listEvents(worldId);
  }

  public async joinWorld(input: JoinWorldInput): Promise<WorldMember> {
    const world = await this.worlds.findById(input.worldId);
    if (!world) throw new PersistedWorldNotFoundError(input.worldId);
    const saved = await this.worlds.upsertMembership({
      id: randomUUID(),
      worldId: input.worldId,
      playerId: input.playerId,
      mode: input.mode,
      civilizationId: input.civilizationId ?? null,
      characterId: input.characterId ?? null,
    });
    return toWorldMember(saved);
  }

  public async listMemberships(
    worldId: string,
  ): Promise<readonly WorldMember[]> {
    const world = await this.worlds.findById(worldId);
    if (!world) throw new PersistedWorldNotFoundError(worldId);
    const records = await this.worlds.listMemberships(worldId);
    return records.map(toWorldMember);
  }

  public async createInvitation(
    input: CreateInvitationInput,
  ): Promise<WorldInvitationSummary> {
    const world = await this.worlds.findById(input.worldId);
    if (!world) throw new PersistedWorldNotFoundError(input.worldId);
    const invite = await this.worlds.createInvitation({
      id: randomUUID(),
      worldId: input.worldId,
      inviteCode: randomUUID(),
      mode: input.mode,
      civilizationId: input.civilizationId ?? null,
    });
    return {
      id: invite.id,
      worldId: invite.worldId,
      inviteCode: invite.inviteCode,
      mode: invite.mode as PlayerMode,
      ...(invite.civilizationId !== null
        ? { civilizationId: invite.civilizationId }
        : {}),
    };
  }

  public async acceptInvitation(
    inviteCode: string,
    playerId: string,
  ): Promise<WorldMember> {
    const accepted = await this.worlds.acceptInvitation(
      inviteCode,
      playerId,
      randomUUID(),
    );
    if (!accepted) throw new WorldInvitationUnavailableError(inviteCode);
    return toWorldMember(accepted.membership);
  }

  public async getMemberWorldView(
    worldId: string,
    playerId: string,
  ): Promise<FilteredWorldView> {
    const membership = await this.worlds.findMembership(worldId, playerId);
    if (!membership) throw new WorldMembershipNotFoundError(worldId, playerId);
    const world = await this.getWorld(worldId);
    return projectWorldForMember(world, toWorldMember(membership));
  }

  public async executeAsMember(
    command: WorldCommand,
    playerId: string,
    options?: ExecuteWorldCommandOptions,
  ): Promise<WorldCommandExecution> {
    const membership = await this.worlds.findMembership(
      command.worldId,
      playerId,
    );
    if (!membership)
      throw new WorldMembershipNotFoundError(command.worldId, playerId);
    const world = await this.getWorld(command.worldId);
    const auth = authorizeWorldCommand(
      toWorldMember(membership),
      command,
      world,
    );
    if (!auth.allowed) {
      throw new WorldCommandUnauthorizedError(
        auth.reason ?? "command not authorized",
      );
    }
    return this.execute(command, options);
  }

  public async execute(
    command: WorldCommand,
    options?: ExecuteWorldCommandOptions,
  ): Promise<WorldCommandExecution> {
    const stored = await this.worlds.findStateByWorldId<InitialWorld>(
      command.worldId,
    );
    if (!stored) throw new PersistedWorldNotFoundError(command.worldId);
    const world = hydrateInitialWorld(command.worldId, stored.state);
    if (await this.worlds.hasCommandReceipt(command.worldId, command.id)) {
      return {
        outcome: { accepted: false, reason: "duplicate command" },
        world,
        events: [],
      };
    }
    const expectedRevision = options?.expectedRevision ?? stored.revision;
    if (stored.revision !== expectedRevision)
      throw new WorldStateConflictError(command.worldId, expectedRevision);
    const processor = new InitialWorldCommandProcessor(world);
    const execution = processor.execute(command);
    if (!execution.outcome.accepted) return execution;
    try {
      await this.worlds.persistAcceptedResolution({
        worldId: command.worldId,
        commandId: command.id,
        commandType: command.type,
        expectedRevision,
        schemaVersion: 1,
        state: execution.world,
        events: execution.events,
      });
      return execution;
    } catch (error) {
      if (error instanceof WorldCommandAlreadyReceivedError)
        return {
          outcome: { accepted: false, reason: "duplicate command" },
          world,
          events: [],
        };
      throw error;
    }
  }
}
