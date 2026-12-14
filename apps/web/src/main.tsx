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
type GodBrush =
  | {
      readonly id: string;
      readonly kind: "terrain";
      readonly terrain: "plains" | "forest" | "hills" | "mountains" | "ocean";
      readonly label: string;
    }
  | {
      readonly id: string;
      readonly kind: "power";
      readonly power:
        | "blessing"
        | "meteor"
        | "plague"
        | "found_settlement"
        | "spawn_army";
      readonly label: string;
    };

const GOD_BRUSHES: readonly GodBrush[] = [
  { id: "plains", kind: "terrain", terrain: "plains", label: "Plains" },
  { id: "forest", kind: "terrain", terrain: "forest", label: "Forest" },
  { id: "hills", kind: "terrain", terrain: "hills", label: "Hills" },
  {
    id: "mountains",
    kind: "terrain",
    terrain: "mountains",
    label: "Mountains",
  },
  { id: "ocean", kind: "terrain", terrain: "ocean", label: "Ocean" },
  { id: "blessing", kind: "power", power: "blessing", label: "Blessing" },
  { id: "meteor", kind: "power", power: "meteor", label: "Meteor" },
  { id: "plague", kind: "power", power: "plague", label: "Plague" },
  {
    id: "found_settlement",
    kind: "power",
    power: "found_settlement",
    label: "Found Town",
  },
  {
    id: "spawn_army",
    kind: "power",
    power: "spawn_army",
    label: "Raise Army",
  },
];

const MODE_OPTIONS: readonly {
  readonly id: PlayerMode;
  readonly short: string;
  readonly label: string;
  readonly summary: string;
  readonly tone: string;
}[] = [
  {
    id: "god",
    short: "God",
    label: "God Mode",
    summary:
      "Omniscient view with full authority to advance time, establish trade, shape diplomacy, and command armies.",
    tone: "mode-god",
  },
  {
    id: "ruler",
    short: "Ruler",
    label: "Ruler — The Cinder Crown",
    summary:
      "Fog of War active: rival stocks and armies are redacted. You command The Cinder Crown.",
    tone: "mode-ruler",
  },
  {
    id: "character",
    short: "Character",
    label: "Character — Kaelen",
    summary:
      "Personal roleplay perspective: inspect traits, needs, council advice, and goals. World-level orders are locked.",
    tone: "mode-character",
  },
  {
    id: "observer",
    short: "Observer",
    label: "Observer",
    summary:
      "Read-only historical chronicle and full map inspection. All mutating commands are disabled.",
    tone: "mode-observer",
  },
];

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
    return `"Secure the granaries before winter deepens."`;
  }
  if (character.needs.security < 50) {
    return `"Double the watch and ready the garrison."`;
  }
  if (character.traits.prudence >= 7) {
    return `"Send envoys to parley for a lasting pact."`;
  }
  return `"Convene the council and review the realm."`;
}

function seasonLabel(month: number): string {
  const m = ((month - 1) % 12) + 1;
  if (m <= 3) return "Spring";
  if (m <= 6) return "Summer";
  if (m <= 9) return "Autumn";
  return "Winter";
}

function formatEvent(event: ChronicleEvent): string {
  const payload = event.payload;
  if (event.type === "settlement:produced") {
    return `${String(payload.settlementName ?? payload.settlementId)} produced +${String(payload.foodProduced)} food, +${String(payload.woodProduced)} wood (consumed ${String(payload.foodConsumed)}).`;
  }
  if (event.type === "settlement:food-shortfall") {
    return `${String(payload.settlementName ?? payload.settlementId)} suffered a food shortfall of ${String(payload.deficit)}.`;
  }
  if (event.type === "settlement:population-grown") {
    return `${String(payload.settlementId)} grew by +${String(payload.amount ?? 1)} population.`;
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
    return `Trade route opened: ${String(payload.amount)} ${String(payload.resource)}/month.`;
  }
  if (event.type === "trade:completed") {
    return `Caravan delivered ${String(payload.amount)} ${String(payload.resource)}.`;
  }
  if (event.type === "trade:blocked") {
    return `Trade route ${String(payload.routeId)} blocked by war.`;
  }
  if (event.type.startsWith("god:")) {
    return String(payload.detail ?? event.type);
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
  const [showWorldsModal, setShowWorldsModal] = useState(false);
  const [tradeTargetId, setTradeTargetId] = useState<string>("");
  const [tradeResource, setTradeResource] = useState<"food" | "wood">("food");
  const [inviteCode, setInviteCode] = useState<string | null>(null);
  const [joinCode, setJoinCode] = useState("");
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [resetCameraSignal, setResetCameraSignal] = useState(0);
  const [godBrush, setGodBrush] = useState<GodBrush | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!statusNotice) return;
    const timer = window.setTimeout(() => setStatusNotice(null), 4500);
    return () => window.clearTimeout(timer);
  }, [statusNotice]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT")
      ) {
        return;
      }
      if (event.key === "Escape" && showWorldsModal) {
        setShowWorldsModal(false);
        return;
      }
      if (event.key === "1") setActiveTab("settlement");
      if (event.key === "2") setActiveTab("characters");
      if (event.key === "3") setActiveTab("war");
      if (event.key === "4") setActiveTab("chronicle");
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showWorldsModal]);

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
      setShowWorldsModal(false);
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
    if (nextMode !== "god") setGodBrush(null);
    if (nextMode === "character") setActiveTab("characters");
    if (nextMode === "observer") setActiveTab("chronicle");
    if (!activeWorld) return;
    setBusy(true);
    setError(null);
    try {
      await syncModeView(activeWorld.id, nextMode);
      const meta = MODE_OPTIONS.find((m) => m.id === nextMode)!;
      setStatusNotice(`Switched to ${meta.label}.`);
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
      | "world:create-trade-route"
      | "world:god-power",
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
      setShowWorldsModal(false);
      await loadWorld(member.worldId, member.mode);
      setStatusNotice(`Joined world via invite as ${member.mode}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid invite code");
    } finally {
      setBusy(false);
    }
  }

  async function handleRegionClick(tile: HexTile): Promise<void> {
    if (playerMode === "god" && godBrush) {
      if (godBrush.kind === "terrain") {
        await handleCommand(
          "world:god-power",
          {
            power: "sculpt_terrain",
            q: tile.q,
            r: tile.r,
            terrain: godBrush.terrain,
          },
          `Sculpted (${tile.q}, ${tile.r}) into ${godBrush.label}.`,
        );
      } else {
        await handleCommand(
          "world:god-power",
          {
            power: godBrush.power,
            q: tile.q,
            r: tile.r,
          },
          `Cast ${godBrush.label} at (${tile.q}, ${tile.r}).`,
        );
      }
      return;
    }
    setSelectedTile(tile);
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
  const modeInfo = MODE_OPTIONS.find((m) => m.id === playerMode)!;
  const selectedPrices = selectedSettlement
    ? settlementMarketPrices(selectedSettlement)
    : null;

  return (
    <div className="app-frame">
      <header className="hud-bar">
        <div className="hud-brand">
          <span className="brand-crest">EPOCH</span>
          {activeWorld ? (
            <div className="world-meta">
              <h1>{activeWorld.name}</h1>
              <div className="meta-pills">
                <span>
                  Date: Year {activeWorld.date.year}, Month{" "}
                  {activeWorld.date.month} (
                  {seasonLabel(activeWorld.date.month)})
                </span>
                <span>Tick: {activeWorld.tick}</span>
                <span>Revision: {activeWorld.revision}</span>
                <span>Seed: {activeWorld.seed}</span>
              </div>
            </div>
          ) : (
            <h1>The Living World Simulator</h1>
          )}
        </div>

        {activeWorld ? (
          <div
            className="segmented mode-switcher"
            role="group"
            aria-label="Player mode"
          >
            {MODE_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={playerMode === option.id}
                className={
                  playerMode === option.id ? "seg-btn active" : "seg-btn"
                }
                onClick={() => void handleModeChange(option.id)}
                disabled={busy}
              >
                {option.short}
              </button>
            ))}
          </div>
        ) : null}

        <div className="hud-actions">
          <button
            type="button"
            className="ghost-btn"
            onClick={() => setShowWorldsModal(true)}
            disabled={busy}
          >
            Worlds &amp; Invites
          </button>
          {activeWorld ? (
            <button
              type="button"
              className="primary-cta"
              onClick={() => void handleAdvanceMonth()}
              disabled={busy || !canAdvance}
            >
              {busy ? "Advancing…" : "Advance 1 Month"}
            </button>
          ) : null}
        </div>
      </header>

      {error ? (
        <div className="toast toast-error" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)}>
            ×
          </button>
        </div>
      ) : null}

      {statusNotice ? (
        <div className="toast toast-info">
          <span>{statusNotice}</span>
          <button type="button" onClick={() => setStatusNotice(null)}>
            ×
          </button>
        </div>
      ) : null}

      {activeWorld ? (
        <main className="stage-layout">
          <section className="viewport-panel">
            <div className="viewport-overlay-top">
              <div className="segmented">
                <button
                  type="button"
                  className={
                    mapRenderer === "3d" ? "seg-btn active" : "seg-btn"
                  }
                  onClick={() => setMapRenderer("3d")}
                >
                  3D World
                </button>
                <button
                  type="button"
                  className={
                    mapRenderer === "2d" ? "seg-btn active" : "seg-btn"
                  }
                  onClick={() => setMapRenderer("2d")}
                >
                  2D Map
                </button>
              </div>
              <div className={`mode-chip ${modeInfo.tone}`}>
                <strong>{modeInfo.label}</strong>
                <span>• Online: {presence.length || 1}</span>
              </div>
            </div>

            {mapRenderer === "3d" ? (
              <World3DMap
                tiles={activeWorld.continent.tiles}
                rivers={activeWorld.continent.rivers ?? []}
                settlements={activeWorld.settlements}
                armies={activeWorld.armies ?? []}
                tradeRoutes={activeWorld.tradeRoutes ?? []}
                month={activeWorld.date.month}
                selectedSettlementId={selectedSettlementId}
                selectedTileKey={
                  selectedTile ? `${selectedTile.q},${selectedTile.r}` : null
                }
                resetCameraSignal={resetCameraSignal}
                onSelectTile={(tile) => void handleRegionClick(tile)}
                onSelectSettlement={(id) => {
                  const settlement = activeWorld.settlements.find(
                    (s) => s.id === id,
                  );
                  if (playerMode === "god" && godBrush && settlement) {
                    const tile = activeWorld.continent.tiles.find(
                      (t) =>
                        t.q === settlement.location.q &&
                        t.r === settlement.location.r,
                    );
                    if (tile) {
                      void handleRegionClick(tile);
                      return;
                    }
                  }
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
                armies={activeWorld.armies ?? []}
                selectedSettlementId={selectedSettlementId}
                selectedTileKey={
                  selectedTile ? `${selectedTile.q},${selectedTile.r}` : null
                }
                onSelectTile={(tile) => void handleRegionClick(tile)}
                onSelectSettlement={(id) => {
                  const settlement = activeWorld.settlements.find(
                    (s) => s.id === id,
                  );
                  if (playerMode === "god" && godBrush && settlement) {
                    const tile = activeWorld.continent.tiles.find(
                      (t) =>
                        t.q === settlement.location.q &&
                        t.r === settlement.location.r,
                    );
                    if (tile) {
                      void handleRegionClick(tile);
                      return;
                    }
                  }
                  setSelectedSettlementId(id);
                  setSelectedTile(null);
                  const resident = activeWorld.characters.find(
                    (c) => c.settlementId === id,
                  );
                  if (resident) setSelectedCharacterId(resident.id);
                  setActiveTab("settlement");
                }}
              />
            )}

            {playerMode === "god" ? (
              <div
                className="god-dock"
                role="toolbar"
                aria-label="God Powers Toolbar"
              >
                <span className="god-dock-title">God Powers</span>
                {GOD_BRUSHES.map((brush) => (
                  <button
                    key={brush.id}
                    type="button"
                    disabled={busy}
                    className={
                      godBrush?.id === brush.id
                        ? `god-btn active ${brush.id}`
                        : `god-btn ${brush.id}`
                    }
                    onClick={() =>
                      setGodBrush((prev) =>
                        prev?.id === brush.id ? null : brush,
                      )
                    }
                  >
                    {brush.label}
                  </button>
                ))}
                {godBrush ? (
                  <button
                    type="button"
                    className="god-btn"
                    onClick={() => setGodBrush(null)}
                  >
                    Inspect
                  </button>
                ) : null}
              </div>
            ) : null}

            <div className="viewport-overlay-bottom">
              <div className="chip-row">
                <span className="hint-chip">
                  {mapRenderer === "3d"
                    ? "Drag to orbit • Scroll to zoom • Click any keep or region"
                    : "Click any settlement or region to inspect"}
                </span>
                {mapRenderer === "3d" ? (
                  <button
                    type="button"
                    className="hint-btn"
                    onClick={() => setResetCameraSignal((n) => n + 1)}
                  >
                    Reset View
                  </button>
                ) : null}
              </div>
              {selectedTile ? (
                <span className="tile-chip">
                  Region ({selectedTile.q}, {selectedTile.r}) —{" "}
                  <strong>{selectedTile.terrain}</strong>
                  {selectedTile.resource ? ` • ${selectedTile.resource}` : ""}
                  {selectedTile.river ? " • river" : ""}
                </span>
              ) : null}
            </div>
          </section>

          <aside className="inspector-drawer">
            <div className={`mode-summary ${modeInfo.tone}`}>
              {modeInfo.summary}
            </div>

            <div className="tab-strip" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "settlement"}
                className={
                  activeTab === "settlement" ? "tab-btn active" : "tab-btn"
                }
                onClick={() => setActiveTab("settlement")}
              >
                Settlement
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "characters"}
                className={
                  activeTab === "characters" ? "tab-btn active" : "tab-btn"
                }
                onClick={() => setActiveTab("characters")}
              >
                Characters
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "war"}
                className={activeTab === "war" ? "tab-btn active" : "tab-btn"}
                onClick={() => setActiveTab("war")}
              >
                Diplomacy &amp; War
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "chronicle"}
                className={
                  activeTab === "chronicle" ? "tab-btn active" : "tab-btn"
                }
                onClick={() => setActiveTab("chronicle")}
              >
                Chronicle ({events.length})
              </button>
            </div>

            <div className="drawer-body">
              {activeTab === "settlement" ? (
                <div className="card-stack">
                  <div className="chip-row">
                    {activeWorld.settlements.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        className={
                          s.id === selectedSettlementId
                            ? "chip-btn active"
                            : "chip-btn"
                        }
                        onClick={() => setSelectedSettlementId(s.id)}
                      >
                        <span className={`faction-dot ${s.civilizationId}`} />
                        {s.name}
                      </button>
                    ))}
                  </div>

                  {selectedSettlement ? (
                    filteredSettlement?.redacted ? (
                      <div className="fog-card">
                        <h3>{selectedSettlement.name}</h3>
                        <p>
                          Realm:{" "}
                          {civName(
                            activeWorld,
                            selectedSettlement.civilizationId,
                          )}
                        </p>
                        <p className="fog-warning">
                          FOG OF WAR — Enemy population, stockpiles, and
                          production are hidden in Ruler mode.
                        </p>
                      </div>
                    ) : (
                      <>
                        <div className="stat-grid">
                          <div className="stat-box">
                            <span className="stat-label">Realm</span>
                            <span className="stat-value">
                              {civName(
                                activeWorld,
                                selectedSettlement.civilizationId,
                              )}
                            </span>
                          </div>
                          <div className="stat-box">
                            <span className="stat-label">Population</span>
                            <span className="stat-value">
                              {selectedSettlement.population}
                            </span>
                          </div>
                          <div className="stat-box">
                            <span className="stat-label">Food Reserve</span>
                            <span className="stat-value">
                              {selectedSettlement.stock.food}{" "}
                              <small>
                                (+{selectedSettlement.monthlyProduction.food}
                                /mo)
                              </small>
                            </span>
                          </div>
                          <div className="stat-box">
                            <span className="stat-label">Wood Reserve</span>
                            <span className="stat-value">
                              {selectedSettlement.stock.wood}{" "}
                              <small>
                                (+{selectedSettlement.monthlyProduction.wood}
                                /mo)
                              </small>
                            </span>
                          </div>
                          <div className="stat-box span-2">
                            <span className="stat-label">
                              Local Market Prices
                            </span>
                            <span className="stat-value">
                              Food {selectedPrices?.food}g • Wood{" "}
                              {selectedPrices?.wood}g
                            </span>
                          </div>
                        </div>

                        {canCommand ? (
                          <div className="action-card">
                            <span className="stat-label">
                              Establish Trade Route (+2/month)
                            </span>
                            <div className="form-row">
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
                                className="ghost-btn"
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
                  ) : null}
                </div>
              ) : null}

              {activeTab === "characters" ? (
                <div className="card-stack">
                  {playerMode !== "character" ? (
                    <div className="chip-row">
                      {activeWorld.characters.map((character) => (
                        <button
                          key={character.id}
                          type="button"
                          className={
                            character.id === selectedCharacter?.id
                              ? "chip-btn active"
                              : "chip-btn"
                          }
                          onClick={() => setSelectedCharacterId(character.id)}
                        >
                          <span
                            className={`faction-dot ${character.civilizationId}`}
                          />
                          {character.name}
                        </button>
                      ))}
                    </div>
                  ) : null}

                  {selectedCharacter ? (
                    <>
                      <div className="stat-grid">
                        <div className="stat-box">
                          <span className="stat-label">Title &amp; Role</span>
                          <span className="stat-value">
                            {selectedCharacter.role}
                          </span>
                        </div>
                        <div className="stat-box">
                          <span className="stat-label">Age</span>
                          <span className="stat-value">
                            {Math.floor(selectedCharacter.ageMonths / 12)}y{" "}
                            {selectedCharacter.ageMonths % 12}m
                          </span>
                        </div>
                        <div className="stat-box span-2">
                          <span className="stat-label">
                            Traits (Ambition / Prudence / Valor)
                          </span>
                          <span className="stat-value">
                            {selectedCharacter.traits.ambition} /{" "}
                            {selectedCharacter.traits.prudence} /{" "}
                            {selectedCharacter.traits.valor}
                          </span>
                        </div>
                      </div>

                      <div className="meter-list">
                        {(
                          [
                            ["Sustenance", selectedCharacter.needs.sustenance],
                            ["Security", selectedCharacter.needs.security],
                            ["Prestige", selectedCharacter.needs.prestige],
                          ] as const
                        ).map(([label, value]) => (
                          <div key={label} className="meter-item">
                            <div className="meter-header">
                              <span>{label}</span>
                              <span>{value}%</span>
                            </div>
                            <div className="meter-track">
                              <div
                                className="meter-fill"
                                style={{ width: `${value}%` }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="quote-card">
                        <span className="stat-label">Personal Ambition</span>
                        <p>{selectedCharacter.goal}</p>
                        <span className="stat-label">Council Voice</span>
                        <p className="quote-text">
                          {characterCouncilLine(selectedCharacter)}
                        </p>
                      </div>
                    </>
                  ) : null}
                </div>
              ) : null}

              {activeTab === "war" ? (
                <div className="card-stack">
                  {activeWorld.relations?.map((rel) => (
                    <div key={rel.id} className="action-card">
                      <div className="relation-row">
                        <div>
                          <span className="stat-label">
                            {civName(activeWorld, rel.civA)} ↔{" "}
                            {civName(activeWorld, rel.civB)}
                          </span>
                          <div className="stat-value">
                            {rel.stance.replace("_", " ")} (trust {rel.trust})
                          </div>
                        </div>
                        {canCommand ? (
                          <div className="chip-row">
                            <button
                              type="button"
                              className="ghost-btn"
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
                              className="ghost-btn"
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
                          <span className="fog-warning">
                            Locked in {modeInfo.short}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}

                  {activeWorld.armies && activeWorld.armies.length >= 2 ? (
                    <div className="action-card">
                      <div className="stat-grid">
                        {activeWorld.armies.map((army) => {
                          const viewArmy = memberView?.armies.find(
                            (a) => a.id === army.id,
                          );
                          return (
                            <div key={army.id} className="stat-box">
                              <span className="stat-label">{army.name}</span>
                              <span className="stat-value">
                                {viewArmy?.redacted
                                  ? "Redacted"
                                  : `${army.units.reduce((s, u) => s + u.count, 0)} units`}
                              </span>
                              {!viewArmy?.redacted ? (
                                <small>
                                  Fatigue {army.fatigue}% • ({army.location.q},
                                  {army.location.r})
                                </small>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>

                      <div
                        className="chip-row"
                        style={{ marginTop: "0.75rem" }}
                      >
                        {canCommand ? (
                          <>
                            <button
                              type="button"
                              className="ghost-btn"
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
                              className="ghost-btn"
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
                              className="primary-cta"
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
                          className="ghost-btn"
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
                </div>
              ) : null}

              {activeTab === "chronicle" ? (
                <div className="chronicle-panel">
                  <h2>Chronicle ({events.length})</h2>
                  {events.length === 0 ? (
                    <p className="muted-copy">
                      Advance the world by one month to record history.
                    </p>
                  ) : (
                    <ul className="chronicle-feed">
                      {[...events].reverse().map((ev) => (
                        <li key={ev.id}>
                          <span className="tick-tag">T{ev.tick}</span>
                          <span>{formatEvent(ev)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : null}
            </div>
          </aside>
        </main>
      ) : !showWorldsModal ? (
        <main className="onboarding-stage">
          <section className="onboarding-card">
            <p className="eyebrow">HISTORICAL FANTASY SIMULATOR</p>
            <h2>Enter a Living World</h2>
            <p className="muted-copy">
              Deterministic civilizations (<strong>Chronos</strong>), armies and
              3D battles (<strong>WarTable</strong>), and named characters (
              <strong>The Director</strong>) backed by PostgreSQL.
            </p>
            <form
              className="modal-form"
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
              <button type="submit" className="primary-cta" disabled={busy}>
                New World
              </button>
            </form>
            <div className="preset-row">
              <button
                type="button"
                className="ghost-btn"
                disabled={busy}
                onClick={() => void launchWorld("The Amber Marches", 42042)}
              >
                Preset: The Amber Marches (42042)
              </button>
              <button
                type="button"
                className="ghost-btn"
                disabled={busy}
                onClick={() => void launchWorld("Twin Straits", 77077)}
              >
                Preset: Twin Straits (77077)
              </button>
            </div>
          </section>
        </main>
      ) : null}

      {showWorldsModal ? (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Worlds and Multiplayer"
        >
          <div className="modal-card">
            <div className="modal-header">
              <h2>Worlds &amp; Multiplayer</h2>
              <button
                type="button"
                className="ghost-btn"
                onClick={() => setShowWorldsModal(false)}
              >
                Close
              </button>
            </div>

            <div className="card-stack">
              <form
                className="modal-form"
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
                <button type="submit" className="primary-cta" disabled={busy}>
                  New World
                </button>
              </form>

              {worlds.length > 0 ? (
                <div className="action-card">
                  <span className="stat-label">Saved Worlds</span>
                  <div className="chip-row" style={{ marginTop: "0.5rem" }}>
                    {worlds.map((w) => (
                      <button
                        key={w.id}
                        type="button"
                        className={
                          w.id === activeWorld?.id
                            ? "chip-btn active"
                            : "chip-btn"
                        }
                        onClick={() => {
                          setShowWorldsModal(false);
                          void loadWorld(w.id);
                        }}
                      >
                        {w.name} ({w.seed})
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              {activeWorld ? (
                <div className="action-card">
                  <span className="stat-label">Invite Another Player</span>
                  <div className="chip-row" style={{ marginTop: "0.5rem" }}>
                    <button
                      type="button"
                      className="ghost-btn"
                      disabled={busy}
                      onClick={() => void handleCreateInvite()}
                    >
                      Generate Ruler Invite
                    </button>
                    {inviteCode ? (
                      <code className="invite-code">{inviteCode}</code>
                    ) : null}
                  </div>
                </div>
              ) : null}

              <div className="action-card">
                <span className="stat-label">Join by Invite Code</span>
                <div className="form-row" style={{ marginTop: "0.5rem" }}>
                  <input
                    aria-label="Invite code"
                    placeholder="Paste invite code"
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value)}
                    disabled={busy}
                  />
                  <button
                    type="button"
                    className="ghost-btn"
                    disabled={busy || !joinCode.trim()}
                    onClick={() => void handleAcceptInvite()}
                  >
                    Join World
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
