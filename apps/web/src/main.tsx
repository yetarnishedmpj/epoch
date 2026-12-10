import { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { io } from "socket.io-client";
import {
  acceptWorldInvitation,
  advanceWorldMonth,
  createWorld,
  createWorldInvitation,
  executeWorldCommand,
  getMemberWorldView,
  getWorld,
  getWorldEvents,
  getWorldPresence,
  joinWorldAsPlayer,
  listWorlds,
  type ChronicleEvent,
  type FilteredWorldView,
  type HexTile,
  type PlayerMode,
  type WorldCharacter,
  type WorldReadModel,
  type WorldSettlement,
  type WorldSummary,
} from "./api.js";
import { PixiHexMap } from "./pixi-map.js";
import { TacticalView } from "./tactical-view.js";
import { World3DMap } from "./world-3d.js";
import "./styles.css";

const STORAGE_KEY = "epoch.activeWorldId";
const PLAYER_ID = "local-player";

type MapRenderer = "3d" | "2d";
type InspectorTab = "settlement" | "characters" | "war" | "chronicle";

const MODE_META: Record<
  PlayerMode,
  { readonly label: string; readonly summary: string; readonly tone: string }
> = {
  god: {
    label: "God Mode",
    summary:
      "Omniscient view with full authority to advance time, establish trade, shape diplomacy, and command armies.",
    tone: "mode-god",
  },
  ruler: {
    label: "Ruler — The Cinder Crown",
    summary:
      "Fog of War active: rival settlement stocks and army counts are redacted. You command The Cinder Crown.",
    tone: "mode-ruler",
  },
  character: {
    label: "Character — Kaelen of Emberwatch",
    summary:
      "Personal roleplay perspective: inspect traits, needs, council advice, and goals. World-level orders are locked.",
    tone: "mode-character",
  },
  observer: {
    label: "Observer",
    summary:
      "Read-only historical chronicle and full map inspection. All mutating commands are disabled.",
    tone: "mode-observer",
  },
};

function civName(world: WorldReadModel, civilizationId: string): string {
  return (
    world.civilizations.find((c) => c.id === civilizationId)?.name ??
    civilizationId
  );
}

function settlementMarketPrices(settlement: WorldSettlement): {
  food: number;
  wood: number;
} {
  const foodNeed = Math.max(1, Math.ceil(settlement.population / 10));
  const foodRatio = settlement.stock.food / foodNeed;
  const food =
    foodRatio < 1
      ? 18
      : foodRatio < 3
        ? 12
        : Math.max(6, 12 - Math.floor(foodRatio));
  const wood =
    settlement.stock.wood < 5 ? 15 : settlement.stock.wood < 12 ? 10 : 7;
  return { food, wood };
}

function characterCouncilLine(character: WorldCharacter): string {
  if (character.needs.sustenance < 50) {
    return `${character.name}: "Secure the granaries before winter deepens."`;
  }
  if (character.needs.security < 50) {
    return `${character.name}: "Double the watch and ready the garrison."`;
  }
  if (character.traits.prudence >= 7) {
    return `${character.name}: "Send envoys to parley for a lasting pact."`;
  }
  return `${character.name}: "Convene the council and review the realm."`;
}

function formatEvent(event: ChronicleEvent): string {
  const payload = event.payload;
  if (event.type === "settlement:produced") {
    return `${String(payload.settlementName ?? payload.settlementId)} produced +${String(payload.foodProduced)} food, +${String(payload.woodProduced)} wood (consumed ${String(payload.foodConsumed)}).`;
  }
  if (event.type === "settlement:food-shortfall") {
    return `${String(payload.settlementName ?? payload.settlementId)} suffered a food shortfall of ${String(payload.deficit)}.`;
  }
  if (event.type === "character:milestone") {
    return `${String(payload.name)} reached ${String(payload.ageYears)} years of age.`;
  }
  if (event.type === "diplomacy:stance-changed") {
    return `${String(payload.civA)} & ${String(payload.civB)} shifted from ${String(payload.previousStance)} to ${String(payload.newStance)}.`;
  }
  if (event.type === "battle:resolved") {
    return `Battle ${String(payload.battleId)}: ${String(payload.winner)} won in ${String(payload.rounds)} rounds (${String(payload.attackerRemaining)} vs ${String(payload.defenderRemaining)} units).`;
  }
  if (event.type === "army:moved") {
    const to = payload.to as { q?: number; r?: number } | undefined;
    return `Army ${String(payload.armyId)} marched to (${String(to?.q)}, ${String(to?.r)}).`;
  }
  if (event.type === "army:rested") {
    return `Army ${String(payload.armyId)} rested and recovered morale.`;
  }
  if (event.type === "trade:route-created") {
    return `Trade route established: ${String(payload.amount)} ${String(payload.resource)}/month.`;
  }
  if (event.type === "trade:completed") {
    return `Caravan delivered ${String(payload.amount)} ${String(payload.resource)}.`;
  }
  if (event.type === "trade:blocked") {
    return `Trade route ${String(payload.routeId)} blocked by war.`;
  }
  return `${event.type}`;
}

function App(): React.JSX.Element {
  const [worlds, setWorlds] = useState<readonly WorldSummary[]>([]);
  const [activeWorld, setActiveWorld] = useState<WorldReadModel | null>(null);
  const [memberView, setMemberView] = useState<FilteredWorldView | null>(null);
  const [events, setEvents] = useState<readonly ChronicleEvent[]>([]);
  const [presence, setPresence] = useState<readonly string[]>([]);
  const [selectedSettlementId, setSelectedSettlementId] = useState<
    string | null
  >(null);
  const [selectedTile, setSelectedTile] = useState<HexTile | null>(null);
  const [selectedCharacterId, setSelectedCharacterId] = useState<string | null>(
    null,
  );
  const [newName, setNewName] = useState("The Amber Marches");
  const [newSeed, setNewSeed] = useState("42042");
  const [playerMode, setPlayerMode] = useState<PlayerMode>("god");
  const [mapRenderer, setMapRenderer] = useState<MapRenderer>("3d");
  const [activeTab, setActiveTab] = useState<InspectorTab>("settlement");
  const [showTactical, setShowTactical] = useState(false);
  const [tradeTargetId, setTradeTargetId] = useState<string>("");
  const [tradeResource, setTradeResource] = useState<"food" | "wood">("food");
  const [inviteCode, setInviteCode] = useState<string | null>(null);
  const [joinCode, setJoinCode] = useState("");
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const syncModeView = useCallback(
    async (worldId: string, mode: PlayerMode) => {
      await joinWorldAsPlayer(
        worldId,
        PLAYER_ID,
        mode,
        mode === "ruler" ? "cinder-crown" : undefined,
      );
      const [filtered, online] = await Promise.all([
        getMemberWorldView(worldId, PLAYER_ID),
        getWorldPresence(worldId),
      ]);
      setMemberView(filtered);
      setPresence(online);
    },
    [],
  );

  const loadWorld = useCallback(
    async (worldId: string, modeOverride?: PlayerMode) => {
      setBusy(true);
      setError(null);
      try {
        const [world, worldEvents] = await Promise.all([
          getWorld(worldId),
          getWorldEvents(worldId),
        ]);
        setActiveWorld(world);
        setEvents(worldEvents);
        setSelectedSettlementId(
          (prev) =>
            world.settlements.find((s) => s.id === prev)?.id ??
            world.settlements[0]?.id ??
            null,
        );
        setSelectedCharacterId(
          (prev) =>
            world.characters.find((c) => c.id === prev)?.id ??
            world.characters[0]?.id ??
            null,
        );
        setTradeTargetId(world.settlements[1]?.id ?? "");
        localStorage.setItem(STORAGE_KEY, world.id);
        await syncModeView(world.id, modeOverride ?? playerMode);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load world");
      } finally {
        setBusy(false);
      }
    },
    [playerMode, syncModeView],
  );

  useEffect(() => {
    void (async () => {
      try {
        const savedWorlds = await listWorlds();
        setWorlds(savedWorlds);
        const storedId = localStorage.getItem(STORAGE_KEY);
        const targetId =
          savedWorlds.find((w) => w.id === storedId)?.id ?? savedWorlds[0]?.id;
        if (targetId) await loadWorld(targetId);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Unable to connect to EPOCH API server",
        );
      }
    })();
  }, [loadWorld]);

  useEffect(() => {
    if (!activeWorld) return;
    const socket = io({ path: "/socket.io", transports: ["websocket"] });
    socket.emit("world:subscribe", {
      worldId: activeWorld.id,
      playerId: PLAYER_ID,
    });
    socket.on("world:presence", (msg: { presentPlayerIds: string[] }) => {
      setPresence(msg.presentPlayerIds);
    });
    socket.on("world:updated", (update: { worldId: string }) => {
      if (update.worldId === activeWorld.id) {
        void loadWorld(activeWorld.id);
      }
    });
    return () => {
      socket.disconnect();
    };
  }, [activeWorld, loadWorld]);

  async function launchWorld(name: string, seed: number): Promise<void> {
    setBusy(true);
    setError(null);
    setStatusNotice(null);
    try {
      const created = await createWorld(name, seed);
      const savedWorlds = await listWorlds();
      setWorlds(savedWorlds);
      setActiveWorld(created);
      setEvents([]);
      setSelectedTile(null);
      setSelectedSettlementId(created.settlements[0]?.id ?? null);
      setSelectedCharacterId(created.characters[0]?.id ?? null);
      setTradeTargetId(created.settlements[1]?.id ?? "");
      localStorage.setItem(STORAGE_KEY, created.id);
      await syncModeView(created.id, playerMode);
      setStatusNotice(`Created "${created.name}" (seed ${created.seed}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create world");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateWorld(
    event: React.FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault();
    const seed = Number.parseInt(newSeed, 10);
    await launchWorld(newName, seed);
  }

  async function handleModeChange(nextMode: PlayerMode): Promise<void> {
    setPlayerMode(nextMode);
    if (nextMode === "character") setActiveTab("characters");
    if (nextMode === "observer") setActiveTab("chronicle");
    if (!activeWorld) return;
    setBusy(true);
    setError(null);
    try {
      await syncModeView(activeWorld.id, nextMode);
      setStatusNotice(`Switched to ${MODE_META[nextMode].label}.`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to switch player mode",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleAdvanceMonth(): Promise<void> {
    if (!activeWorld) return;
    setBusy(true);
    setError(null);
    try {
      const result = await advanceWorldMonth(
        activeWorld.id,
        activeWorld.revision,
      );
      setActiveWorld(result.world);
      const [worldEvents] = await Promise.all([
        getWorldEvents(activeWorld.id),
        syncModeView(activeWorld.id, playerMode),
      ]);
      setEvents(worldEvents);
      setStatusNotice(
        `Advanced to Year ${result.world.date.year}, Month ${result.world.date.month}.`,
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to advance world month",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleCommand(
    type:
      | "world:diplomacy-action"
      | "world:resolve-battle"
      | "world:move-army"
      | "world:rest-army"
      | "world:create-trade-route",
    payload: Record<string, unknown>,
    notice: string,
  ): Promise<void> {
    if (!activeWorld) return;
    setBusy(true);
    setError(null);
    try {
      const result = await executeWorldCommand(
        activeWorld.id,
        activeWorld.revision,
        type,
        payload,
      );
      setActiveWorld(result.world);
      const [worldEvents] = await Promise.all([
        getWorldEvents(activeWorld.id),
        syncModeView(activeWorld.id, playerMode),
      ]);
      setEvents(worldEvents);
      setStatusNotice(notice);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Command failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateInvite(): Promise<void> {
    if (!activeWorld) return;
    setBusy(true);
    setError(null);
    try {
      const inv = await createWorldInvitation(
        activeWorld.id,
        "ruler",
        "river-compact",
      );
      setInviteCode(inv.inviteCode);
      setStatusNotice(
        "Generated single-use Ruler invite for The River Compact.",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create invite");
    } finally {
      setBusy(false);
    }
  }

  async function handleAcceptInvite(): Promise<void> {
    if (!joinCode.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const member = await acceptWorldInvitation(joinCode.trim(), PLAYER_ID);
      setJoinCode("");
      setPlayerMode(member.mode);
      await loadWorld(member.worldId, member.mode);
      setStatusNotice(`Joined world via invite as ${member.mode}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid invite code");
    } finally {
      setBusy(false);
    }
  }

  const canAdvance = playerMode === "god" || playerMode === "ruler";
  const canCommand = playerMode === "god" || playerMode === "ruler";
  const selectedSettlement =
    activeWorld?.settlements.find((s) => s.id === selectedSettlementId) ?? null;
  const filteredSettlement =
    memberView?.settlements.find((s) => s.id === selectedSettlementId) ?? null;
  const selectedCharacter =
    playerMode === "character"
      ? (activeWorld?.characters[0] ?? null)
      : (activeWorld?.characters.find((c) => c.id === selectedCharacterId) ??
        null);
  const modeInfo = MODE_META[playerMode];
  const selectedPrices = selectedSettlement
    ? settlementMarketPrices(selectedSettlement)
    : null;

  return (
    <div className="shell">
      <header className="topbar">
        <div>
          <p className="eyebrow">EPOCH / LIVING WORLD SIMULATOR</p>
          <h1>{activeWorld ? activeWorld.name : "Create or Load a World"}</h1>
        </div>
        <div className="controls">
          <form
            className="inline-form"
            onSubmit={(e) => void handleCreateWorld(e)}
          >
            <input
              aria-label="World name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="World name"
              disabled={busy}
            />
            <input
              aria-label="World seed"
              type="number"
              value={newSeed}
              onChange={(e) => setNewSeed(e.target.value)}
              placeholder="Seed"
              disabled={busy}
            />
            <button type="submit" disabled={busy}>
              New World
            </button>
          </form>
          {worlds.length > 0 ? (
            <select
              aria-label="Select saved world"
              value={activeWorld?.id ?? ""}
              onChange={(e) => void loadWorld(e.target.value)}
              disabled={busy}
            >
              {worlds.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} (seed {w.seed})
                </option>
              ))}
            </select>
          ) : null}
          {activeWorld ? (
            <>
              <select
                aria-label="Player mode"
                value={playerMode}
                onChange={(e) =>
                  void handleModeChange(e.target.value as PlayerMode)
                }
                disabled={busy}
              >
                <option value="god">God Mode</option>
                <option value="ruler">Ruler (Cinder Crown)</option>
                <option value="character">Character</option>
                <option value="observer">Observer</option>
              </select>
              <button
                className="primary"
                onClick={() => void handleAdvanceMonth()}
                disabled={busy || !canAdvance}
              >
                Advance 1 Month
              </button>
            </>
          ) : null}
        </div>
      </header>

      {error ? <p className="error-banner">{error}</p> : null}
      {statusNotice ? <p className="notice-banner">{statusNotice}</p> : null}

      {activeWorld ? (
        <>
          <div className={`mode-banner ${modeInfo.tone}`}>
            <div className="mode-banner-text">
              <strong>{modeInfo.label}</strong>
              <span>{modeInfo.summary}</span>
            </div>
            <div className="presence-bar">
              <span>Online: {presence.length || 1}</span>
              <button
                type="button"
                className="pill"
                disabled={busy}
                onClick={() => void handleCreateInvite()}
              >
                Create Invite
              </button>
              {inviteCode ? (
                <code className="invite-code" title="Share this invite code">
                  {inviteCode}
                </code>
              ) : null}
            </div>
          </div>

          <div className="layout">
            <section className="panel map-panel">
              <div className="map-header">
                <div className="meta-strip">
                  <span>
                    Date: Year {activeWorld.date.year}, Month{" "}
                    {activeWorld.date.month}
                  </span>
                  <span>Tick: {activeWorld.tick}</span>
                  <span>Revision: {activeWorld.revision}</span>
                  <span>Seed: {activeWorld.seed}</span>
                </div>
                <div className="pill-list">
                  <button
                    type="button"
                    className={mapRenderer === "3d" ? "pill active" : "pill"}
                    onClick={() => setMapRenderer("3d")}
                  >
                    3D World
                  </button>
                  <button
                    type="button"
                    className={mapRenderer === "2d" ? "pill active" : "pill"}
                    onClick={() => setMapRenderer("2d")}
                  >
                    2D Strategic
                  </button>
                </div>
              </div>

              {mapRenderer === "3d" ? (
                <World3DMap
                  tiles={activeWorld.continent.tiles}
                  rivers={activeWorld.continent.rivers ?? []}
                  settlements={activeWorld.settlements}
                  armies={activeWorld.armies ?? []}
                  selectedSettlementId={selectedSettlementId}
                  selectedTileKey={
                    selectedTile ? `${selectedTile.q},${selectedTile.r}` : null
                  }
                  onSelectTile={(tile) => setSelectedTile(tile)}
                  onSelectSettlement={(id) => {
                    setSelectedSettlementId(id);
                    setSelectedTile(null);
                    const resident = activeWorld.characters.find(
                      (c) => c.settlementId === id,
                    );
                    if (resident) setSelectedCharacterId(resident.id);
                    setActiveTab("settlement");
                  }}
                />
              ) : (
                <PixiHexMap
                  tiles={activeWorld.continent.tiles}
                  rivers={activeWorld.continent.rivers ?? []}
                  settlements={activeWorld.settlements}
                  selectedSettlementId={selectedSettlementId}
                  onSelectSettlement={(id) => {
                    setSelectedSettlementId(id);
                    const resident = activeWorld.characters.find(
                      (c) => c.settlementId === id,
                    );
                    if (resident) setSelectedCharacterId(resident.id);
                    setActiveTab("settlement");
                  }}
                />
              )}
              <div className="map-footer">
                <span className="map-hint">
                  {mapRenderer === "3d"
                    ? "Drag to orbit • Scroll to zoom • Click any settlement tower or hex tile"
                    : "Click any settlement marker to inspect"}
                </span>
                {selectedTile ? (
                  <span className="tile-badge">
                    Tile ({selectedTile.q}, {selectedTile.r}):{" "}
                    <strong>{selectedTile.terrain}</strong>
                    {selectedTile.resource ? ` • ${selectedTile.resource}` : ""}
                    {selectedTile.river ? " • river" : ""}
                  </span>
                ) : null}
              </div>
            </section>

            <aside className="sidebar">
              <div className="tab-bar" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "settlement"}
                  className={activeTab === "settlement" ? "tab active" : "tab"}
                  onClick={() => setActiveTab("settlement")}
                >
                  Settlement
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "characters"}
                  className={activeTab === "characters" ? "tab active" : "tab"}
                  onClick={() => setActiveTab("characters")}
                >
                  Characters
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "war"}
                  className={activeTab === "war" ? "tab active" : "tab"}
                  onClick={() => setActiveTab("war")}
                >
                  Diplomacy &amp; War
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "chronicle"}
                  className={activeTab === "chronicle" ? "tab active" : "tab"}
                  onClick={() => setActiveTab("chronicle")}
                >
                  Chronicle ({events.length})
                </button>
              </div>

              {activeTab === "settlement" ? (
                <section className="panel">
                  <div
                    className="pill-list"
                    style={{ marginBottom: "0.75rem" }}
                  >
                    {activeWorld.settlements.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        className={
                          s.id === selectedSettlementId ? "pill active" : "pill"
                        }
                        onClick={() => setSelectedSettlementId(s.id)}
                      >
                        {s.name}
                      </button>
                    ))}
                  </div>
                  {selectedSettlement ? (
                    filteredSettlement?.redacted ? (
                      <div className="redacted-box">
                        <h3>{selectedSettlement.name}</h3>
                        <p>
                          Realm:{" "}
                          {civName(
                            activeWorld,
                            selectedSettlement.civilizationId,
                          )}
                        </p>
                        <p className="fog-label">
                          FOG OF WAR — Enemy population, stockpiles, and
                          production are hidden in Ruler mode.
                        </p>
                      </div>
                    ) : (
                      <>
                        <dl className="stats">
                          <div>
                            <dt>Settlement</dt>
                            <dd>{selectedSettlement.name}</dd>
                          </div>
                          <div>
                            <dt>Civilization</dt>
                            <dd>
                              {civName(
                                activeWorld,
                                selectedSettlement.civilizationId,
                              )}
                            </dd>
                          </div>
                          <div>
                            <dt>Population</dt>
                            <dd>{selectedSettlement.population}</dd>
                          </div>
                          <div>
                            <dt>Market Prices</dt>
                            <dd>
                              Food {selectedPrices?.food}g • Wood{" "}
                              {selectedPrices?.wood}g
                            </dd>
                          </div>
                          <div>
                            <dt>Food (Stock / Prod)</dt>
                            <dd>
                              {selectedSettlement.stock.food} (+
                              {selectedSettlement.monthlyProduction.food}/mo)
                            </dd>
                          </div>
                          <div>
                            <dt>Wood (Stock / Prod)</dt>
                            <dd>
                              {selectedSettlement.stock.wood} (+
                              {selectedSettlement.monthlyProduction.wood}/mo)
                            </dd>
                          </div>
                        </dl>
                        {canCommand ? (
                          <div className="sub-card">
                            <dt>Establish Trade Route (+2/mo)</dt>
                            <div
                              className="pill-list"
                              style={{ marginTop: "0.4rem" }}
                            >
                              <select
                                aria-label="Trade destination"
                                value={tradeTargetId}
                                onChange={(e) =>
                                  setTradeTargetId(e.target.value)
                                }
                              >
                                {activeWorld.settlements
                                  .filter((s) => s.id !== selectedSettlement.id)
                                  .map((s) => (
                                    <option key={s.id} value={s.id}>
                                      To {s.name}
                                    </option>
                                  ))}
                              </select>
                              <select
                                aria-label="Trade resource"
                                value={tradeResource}
                                onChange={(e) =>
                                  setTradeResource(
                                    e.target.value as "food" | "wood",
                                  )
                                }
                              >
                                <option value="food">Food</option>
                                <option value="wood">Wood</option>
                              </select>
                              <button
                                type="button"
                                disabled={busy || !tradeTargetId}
                                onClick={() =>
                                  void handleCommand(
                                    "world:create-trade-route",
                                    {
                                      fromSettlementId: selectedSettlement.id,
                                      toSettlementId: tradeTargetId,
                                      resource: tradeResource,
                                      amount: 2,
                                    },
                                    `Opened ${tradeResource} trade route from ${selectedSettlement.name}.`,
                                  )
                                }
                              >
                                Open Route
                              </button>
                            </div>
                          </div>
                        ) : null}
                      </>
                    )
                  ) : (
                    <p>Select a settlement on the map.</p>
                  )}
                </section>
              ) : null}

              {activeTab === "characters" ? (
                <section className="panel">
                  {playerMode !== "character" ? (
                    <div
                      className="pill-list"
                      style={{ marginBottom: "0.75rem" }}
                    >
                      {activeWorld.characters.map((character) => (
                        <button
                          key={character.id}
                          type="button"
                          className={
                            character.id === selectedCharacter?.id
                              ? "pill active"
                              : "pill"
                          }
                          onClick={() => setSelectedCharacterId(character.id)}
                        >
                          {character.name}
                        </button>
                      ))}
                    </div>
                  ) : null}
                  {selectedCharacter ? (
                    <>
                      <dl className="stats">
                        <div>
                          <dt>Name</dt>
                          <dd>{selectedCharacter.name}</dd>
                        </div>
                        <div>
                          <dt>Role &amp; Realm</dt>
                          <dd>
                            {selectedCharacter.role} —{" "}
                            {civName(
                              activeWorld,
                              selectedCharacter.civilizationId,
                            )}
                          </dd>
                        </div>
                        <div>
                          <dt>Age</dt>
                          <dd>
                            {Math.floor(selectedCharacter.ageMonths / 12)}y{" "}
                            {selectedCharacter.ageMonths % 12}m
                          </dd>
                        </div>
                        <div>
                          <dt>Traits (Amb / Pru / Val)</dt>
                          <dd>
                            {selectedCharacter.traits.ambition} /{" "}
                            {selectedCharacter.traits.prudence} /{" "}
                            {selectedCharacter.traits.valor}
                          </dd>
                        </div>
                      </dl>
                      <div className="need-bars">
                        <div>
                          <span>
                            Sustenance ({selectedCharacter.needs.sustenance}%)
                          </span>
                          <progress
                            max={100}
                            value={selectedCharacter.needs.sustenance}
                          />
                        </div>
                        <div>
                          <span>
                            Security ({selectedCharacter.needs.security}%)
                          </span>
                          <progress
                            max={100}
                            value={selectedCharacter.needs.security}
                          />
                        </div>
                        <div>
                          <span>
                            Prestige ({selectedCharacter.needs.prestige}%)
                          </span>
                          <progress
                            max={100}
                            value={selectedCharacter.needs.prestige}
                          />
                        </div>
                      </div>
                      <p className="goal-box">
                        <strong>Goal:</strong> {selectedCharacter.goal}
                      </p>
                      <p className="goal-box">
                        <strong>Council Voice:</strong>{" "}
                        {characterCouncilLine(selectedCharacter)}
                      </p>
                    </>
                  ) : null}
                </section>
              ) : null}

              {activeTab === "war" ? (
                <section className="panel">
                  <h2>Diplomacy &amp; Armies</h2>
                  {activeWorld.relations?.map((rel) => (
                    <div key={rel.id} className="stats">
                      <div>
                        <dt>
                          {civName(activeWorld, rel.civA)} ↔{" "}
                          {civName(activeWorld, rel.civB)}
                        </dt>
                        <dd>
                          {rel.stance} (trust {rel.trust})
                        </dd>
                      </div>
                      {canCommand ? (
                        <div className="pill-list">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void handleCommand(
                                "world:diplomacy-action",
                                {
                                  civA: "cinder-crown",
                                  civB: "river-compact",
                                  action: "propose_pact",
                                },
                                "Proposed trade pact.",
                              )
                            }
                          >
                            Pact
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void handleCommand(
                                "world:diplomacy-action",
                                {
                                  civA: "cinder-crown",
                                  civB: "river-compact",
                                  action:
                                    rel.stance === "at_war"
                                      ? "make_peace"
                                      : "declare_war",
                                },
                                rel.stance === "at_war"
                                  ? "Signed peace treaty."
                                  : "Declared war!",
                              )
                            }
                          >
                            {rel.stance === "at_war"
                              ? "Make Peace"
                              : "Declare War"}
                          </button>
                        </div>
                      ) : (
                        <p className="fog-label">
                          Commands locked in {modeInfo.label}
                        </p>
                      )}
                    </div>
                  ))}
                  {activeWorld.armies && activeWorld.armies.length >= 2 ? (
                    <div style={{ marginTop: "0.85rem" }}>
                      <div className="stats">
                        {activeWorld.armies.map((army) => {
                          const viewArmy = memberView?.armies.find(
                            (a) => a.id === army.id,
                          );
                          return (
                            <div key={army.id}>
                              <dt>{army.name}</dt>
                              <dd>
                                {viewArmy?.redacted
                                  ? "Strength redacted (Fog of War)"
                                  : `${army.units.reduce((s, u) => s + u.count, 0)} units • fatigue ${army.fatigue} • (${army.location.q},${army.location.r})`}
                              </dd>
                            </div>
                          );
                        })}
                      </div>
                      <div
                        className="pill-list"
                        style={{ marginTop: "0.7rem" }}
                      >
                        {canCommand ? (
                          <>
                            <button
                              type="button"
                              disabled={busy || !selectedSettlement}
                              onClick={() =>
                                void handleCommand(
                                  "world:move-army",
                                  {
                                    armyId: activeWorld.armies![0]!.id,
                                    target: selectedSettlement!.location,
                                  },
                                  `Marched ${activeWorld.armies![0]!.name} to ${selectedSettlement!.name}.`,
                                )
                              }
                            >
                              March to{" "}
                              {selectedSettlement?.name ?? "Settlement"}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void handleCommand(
                                  "world:rest-army",
                                  { armyId: activeWorld.armies![0]!.id },
                                  `${activeWorld.armies![0]!.name} rested.`,
                                )
                              }
                            >
                              Rest Army
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void handleCommand(
                                  "world:resolve-battle",
                                  {
                                    attackerArmyId: activeWorld.armies![0]!.id,
                                    defenderArmyId: activeWorld.armies![1]!.id,
                                  },
                                  "Battle resolved!",
                                )
                              }
                            >
                              Resolve Battle
                            </button>
                          </>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => setShowTactical((prev) => !prev)}
                        >
                          {showTactical
                            ? "Hide 3D Tactical View"
                            : "Show 3D Tactical View"}
                        </button>
                      </div>
                      {showTactical ? (
                        <TacticalView armies={activeWorld.armies} />
                      ) : null}
                    </div>
                  ) : null}
                </section>
              ) : null}

              {activeTab === "chronicle" ? (
                <section className="panel chronicle">
                  <h2>Chronicle ({events.length})</h2>
                  {events.length === 0 ? (
                    <p>Advance the world by one month to record history.</p>
                  ) : (
                    <ul>
                      {[...events].reverse().map((ev) => (
                        <li key={ev.id}>
                          <strong>T{ev.tick}:</strong> {formatEvent(ev)}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              ) : null}

              <section className="panel join-panel">
                <dt>Join Multiplayer World by Invite Code</dt>
                <div className="pill-list" style={{ marginTop: "0.4rem" }}>
                  <input
                    aria-label="Invite code"
                    placeholder="Paste invite code"
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value)}
                    disabled={busy}
                  />
                  <button
                    type="button"
                    disabled={busy || !joinCode.trim()}
                    onClick={() => void handleAcceptInvite()}
                  >
                    Join
                  </button>
                </div>
              </section>
            </aside>
          </div>
        </>
      ) : (
        <section className="panel onboarding">
          <h2>Welcome to EPOCH</h2>
          <p>
            Launch a deterministic living world powered by{" "}
            <strong>Chronos</strong> (civilizations &amp; trade),{" "}
            <strong>WarTable</strong> (armies &amp; 3D battles), and{" "}
            <strong>The Director</strong> (named characters).
          </p>
          <div className="preset-grid">
            <button
              type="button"
              className="primary"
              disabled={busy}
              onClick={() => void launchWorld("The Amber Marches", 42042)}
            >
              Launch Preset: The Amber Marches (42042)
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void launchWorld("Twin Straits", 77077)}
            >
              Launch Preset: Twin Straits (77077)
            </button>
          </div>
        </section>
      )}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
