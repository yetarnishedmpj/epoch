export type Terrain = "ocean" | "plains" | "forest" | "hills" | "mountains";

export interface HexTile {
  readonly q: number;
  readonly r: number;
  readonly terrain: Terrain;
  readonly elevation: number;
  readonly biome?: string;
  readonly river?: boolean;
  readonly resource?: string;
}

export interface RiverPath {
  readonly id: string;
  readonly tiles: readonly { readonly q: number; readonly r: number }[];
}

export interface DiplomaticRelation {
  readonly id: string;
  readonly civA: string;
  readonly civB: string;
  readonly stance: string;
  readonly trust: number;
}

export interface WorldArmy {
  readonly id: string;
  readonly name: string;
  readonly civilizationId: string;
  readonly location: { readonly q: number; readonly r: number };
  readonly fatigue: number;
  readonly units: readonly {
    readonly id: string;
    readonly type: string;
    readonly count: number;
    readonly morale: number;
  }[];
}

export interface WorldSettlement {
  readonly id: string;
  readonly civilizationId: string;
  readonly name: string;
  readonly population: number;
  readonly stock: { readonly food: number; readonly wood: number };
  readonly monthlyProduction: { readonly food: number; readonly wood: number };
  readonly location: { readonly q: number; readonly r: number };
}

export interface WorldCharacter {
  readonly id: string;
  readonly name: string;
  readonly civilizationId: string;
  readonly settlementId: string;
  readonly role: string;
  readonly ageMonths: number;
  readonly alive: boolean;
  readonly traits: {
    readonly ambition: number;
    readonly prudence: number;
    readonly valor: number;
  };
  readonly needs: {
    readonly sustenance: number;
    readonly security: number;
    readonly prestige: number;
  };
  readonly goal: string;
}

export interface WorldReadModel {
  readonly id: string;
  readonly name: string;
  readonly seed: number;
  readonly tick: number;
  readonly revision: number;
  readonly date: { readonly year: number; readonly month: number };
  readonly continent: {
    readonly seed: number;
    readonly radius: number;
    readonly tiles: readonly HexTile[];
    readonly rivers?: readonly RiverPath[];
  };
  readonly civilizations: readonly {
    readonly id: string;
    readonly name: string;
  }[];
  readonly settlements: readonly WorldSettlement[];
  readonly characters: readonly WorldCharacter[];
  readonly relations?: readonly DiplomaticRelation[];
  readonly tradeRoutes?: readonly {
    readonly id: string;
    readonly fromSettlementId: string;
    readonly toSettlementId: string;
    readonly resource: "food" | "wood";
    readonly amount: number;
  }[];
  readonly armies?: readonly WorldArmy[];
}

export interface WorldSummary {
  readonly id: string;
  readonly name: string;
  readonly seed: number;
}

export interface ChronicleEvent {
  readonly id: string;
  readonly worldId: string;
  readonly tick: number;
  readonly type: string;
  readonly payload: Record<string, unknown>;
}

async function readJson<T>(response: Response): Promise<T> {
  const text = await response.text();
  if (!text) {
    throw new Error(
      `API server unavailable (HTTP ${response.status}). Ensure @epoch/api is running on port 3001.`,
    );
  }
  const data = JSON.parse(text) as T & { message?: string };
  if (!response.ok) {
    throw new Error(data.message ?? `Request failed (${response.status})`);
  }
  return data;
}

export async function listWorlds(): Promise<readonly WorldSummary[]> {
  const data = await readJson<{ worlds: WorldSummary[] }>(
    await fetch("/api/v1/worlds"),
  );
  return data.worlds;
}

export async function createWorld(
  name: string,
  seed: number,
): Promise<WorldReadModel> {
  const data = await readJson<{ world: WorldReadModel }>(
    await fetch("/api/v1/worlds", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, seed }),
    }),
  );
  return data.world;
}

export async function getWorld(worldId: string): Promise<WorldReadModel> {
  const data = await readJson<{ world: WorldReadModel }>(
    await fetch(`/api/v1/worlds/${worldId}`),
  );
  return data.world;
}

export async function getWorldEvents(
  worldId: string,
): Promise<readonly ChronicleEvent[]> {
  const data = await readJson<{ events: ChronicleEvent[] }>(
    await fetch(`/api/v1/worlds/${worldId}/events`),
  );
  return data.events;
}

export type PlayerMode = "god" | "ruler" | "character" | "observer";

export interface FilteredSettlementView {
  readonly id: string;
  readonly civilizationId: string;
  readonly name: string;
  readonly location: { readonly q: number; readonly r: number };
  readonly population?: number;
  readonly stock?: { readonly food: number; readonly wood: number };
  readonly monthlyProduction?: { readonly food: number; readonly wood: number };
  readonly redacted: boolean;
}

export interface FilteredArmyView {
  readonly id: string;
  readonly name: string;
  readonly civilizationId: string;
  readonly location: { readonly q: number; readonly r: number };
  readonly unitCount?: number;
  readonly fatigue?: number;
  readonly redacted: boolean;
}

export interface FilteredWorldView {
  readonly worldId: string;
  readonly viewerMode: PlayerMode;
  readonly settlements: readonly FilteredSettlementView[];
  readonly armies: readonly FilteredArmyView[];
}

export async function joinWorldAsPlayer(
  worldId: string,
  playerId: string,
  mode: PlayerMode,
  civilizationId?: string,
  characterId?: string,
): Promise<void> {
  await readJson<{ member: unknown }>(
    await fetch(`/api/v1/worlds/${worldId}/members`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        playerId,
        mode,
        ...(civilizationId ? { civilizationId } : {}),
        ...(characterId ? { characterId } : {}),
      }),
    }),
  );
}

export async function getMemberWorldView(
  worldId: string,
  playerId: string,
): Promise<FilteredWorldView> {
  const data = await readJson<{ view: FilteredWorldView }>(
    await fetch(
      `/api/v1/worlds/${worldId}/view?playerId=${encodeURIComponent(playerId)}`,
    ),
  );
  return data.view;
}

export async function createWorldInvitation(
  worldId: string,
  mode: PlayerMode,
  civilizationId?: string,
): Promise<{ readonly inviteCode: string }> {
  const data = await readJson<{ invitation: { inviteCode: string } }>(
    await fetch(`/api/v1/worlds/${worldId}/invitations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode,
        ...(civilizationId ? { civilizationId } : {}),
      }),
    }),
  );
  return data.invitation;
}

export async function acceptWorldInvitation(
  inviteCode: string,
  playerId: string,
): Promise<{ readonly worldId: string; readonly mode: PlayerMode }> {
  const data = await readJson<{
    member: { worldId: string; mode: PlayerMode };
  }>(
    await fetch(
      `/api/v1/invitations/${encodeURIComponent(inviteCode)}/accept`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerId }),
      },
    ),
  );
  return data.member;
}

export async function getWorldPresence(
  worldId: string,
): Promise<readonly string[]> {
  const data = await readJson<{ presentPlayerIds: string[] }>(
    await fetch(`/api/v1/worlds/${worldId}/presence`),
  );
  return data.presentPlayerIds;
}

export async function advanceWorldMonth(
  worldId: string,
  expectedRevision: number,
): Promise<{
  readonly world: WorldReadModel;
  readonly events: readonly ChronicleEvent[];
}> {
  return readJson<{
    world: WorldReadModel;
    events: ChronicleEvent[];
  }>(
    await fetch(`/api/v1/worlds/${worldId}/advance`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ expectedRevision }),
    }),
  );
}

export async function executeWorldCommand(
  worldId: string,
  expectedRevision: number,
  type:
    | "world:diplomacy-action"
    | "world:resolve-battle"
    | "world:move-army"
    | "world:rest-army"
    | "world:create-trade-route"
    | "world:god-power",
  payload: Record<string, unknown>,
): Promise<{
  readonly world: WorldReadModel;
  readonly events: readonly ChronicleEvent[];
}> {
  return readJson<{
    world: WorldReadModel;
    events: ChronicleEvent[];
  }>(
    await fetch(`/api/v1/worlds/${worldId}/commands`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ expectedRevision, type, payload }),
    }),
  );
}
