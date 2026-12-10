import { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { io } from "socket.io-client";
import {
  advanceWorldMonth,
  createWorld,
  executeWorldCommand,
  getWorld,
  getWorldEvents,
  joinWorldAsPlayer,
  listWorlds,
  type ChronicleEvent,
  type PlayerMode,
  type WorldReadModel,
  type WorldSummary,
} from "./api.js";
import { PixiHexMap } from "./pixi-map.js";
import { TacticalView } from "./tactical-view.js";
import "./styles.css";

const STORAGE_KEY = "epoch.activeWorldId";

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
  return `${event.type}`;
}

function App(): React.JSX.Element {
  const [worlds, setWorlds] = useState<readonly WorldSummary[]>([]);
  const [activeWorld, setActiveWorld] = useState<WorldReadModel | null>(null);
  const [events, setEvents] = useState<readonly ChronicleEvent[]>([]);
  const [selectedSettlementId, setSelectedSettlementId] = useState<
    string | null
  >(null);
  const [selectedCharacterId, setSelectedCharacterId] = useState<string | null>(
    null,
  );
  const [newName, setNewName] = useState("The Amber Marches");
  const [newSeed, setNewSeed] = useState("42042");
  const [playerMode, setPlayerMode] = useState<PlayerMode>("god");
  const [showTactical, setShowTactical] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadWorld = useCallback(async (worldId: string) => {
    setBusy(true);
    setError(null);
    try {
      const [world, worldEvents] = await Promise.all([
        getWorld(worldId),
        getWorldEvents(worldId),
      ]);
      setActiveWorld(world);
      setEvents(worldEvents);
      setSelectedSettlementId(world.settlements[0]?.id ?? null);
      setSelectedCharacterId(world.characters[0]?.id ?? null);
      localStorage.setItem(STORAGE_KEY, world.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load world");
    } finally {
      setBusy(false);
    }
  }, []);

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
    socket.on("world:updated", (update: { worldId: string }) => {
      if (update.worldId === activeWorld.id) {
        void loadWorld(activeWorld.id);
      }
    });
    return () => {
      socket.disconnect();
    };
  }, [activeWorld?.id, loadWorld]);

  async function handleCreateWorld(
    event: React.FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const seed = Number.parseInt(newSeed, 10);
      const created = await createWorld(newName, seed);
      const savedWorlds = await listWorlds();
      setWorlds(savedWorlds);
      setActiveWorld(created);
      setEvents([]);
      setSelectedSettlementId(created.settlements[0]?.id ?? null);
      setSelectedCharacterId(created.characters[0]?.id ?? null);
      localStorage.setItem(STORAGE_KEY, created.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create world");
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
      const worldEvents = await getWorldEvents(activeWorld.id);
      setEvents(worldEvents);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to advance world month",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleCommand(
    type: "world:diplomacy-action" | "world:resolve-battle",
    payload: Record<string, unknown>,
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
      const worldEvents = await getWorldEvents(activeWorld.id);
      setEvents(worldEvents);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Command failed");
    } finally {
      setBusy(false);
    }
  }

  const selectedSettlement =
    activeWorld?.settlements.find((s) => s.id === selectedSettlementId) ?? null;
  const selectedCharacter =
    activeWorld?.characters.find((c) => c.id === selectedCharacterId) ?? null;

  return (
    <div className="shell">
      <header className="topbar">
        <div>
          <p className="eyebrow">EPOCH / LIVING WORLD SIMULATOR</p>
          <h1>{activeWorld ? activeWorld.name : "No World Loaded"}</h1>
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
                onChange={(e) => {
                  const nextMode = e.target.value as PlayerMode;
                  setPlayerMode(nextMode);
                  void joinWorldAsPlayer(
                    activeWorld.id,
                    "local-player",
                    nextMode,
                    nextMode === "ruler" ? "cinder-crown" : undefined,
                  );
                }}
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
                disabled={busy || playerMode === "observer"}
              >
                Advance 1 Month
              </button>
            </>
          ) : null}
        </div>
      </header>

      {error ? <p className="error-banner">{error}</p> : null}

      {activeWorld ? (
        <div className="layout">
          <section className="panel map-panel">
            <div className="meta-strip">
              <span>
                Date: Year {activeWorld.date.year}, Month{" "}
                {activeWorld.date.month}
              </span>
              <span>Tick: {activeWorld.tick}</span>
              <span>Revision: {activeWorld.revision}</span>
              <span>Seed: {activeWorld.seed}</span>
            </div>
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
              }}
            />
          </section>

          <aside className="sidebar">
            <section className="panel">
              <h2>Settlement</h2>
              {selectedSettlement ? (
                <dl className="stats">
                  <div>
                    <dt>Name</dt>
                    <dd>{selectedSettlement.name}</dd>
                  </div>
                  <div>
                    <dt>Population</dt>
                    <dd>{selectedSettlement.population}</dd>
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
              ) : (
                <p>Select a settlement on the map.</p>
              )}
            </section>

            <section className="panel">
              <h2>Named Characters</h2>
              <div className="pill-list">
                {activeWorld.characters.map((character) => (
                  <button
                    key={character.id}
                    type="button"
                    className={
                      character.id === selectedCharacterId
                        ? "pill active"
                        : "pill"
                    }
                    onClick={() => setSelectedCharacterId(character.id)}
                  >
                    {character.name}
                  </button>
                ))}
              </div>
              {selectedCharacter ? (
                <dl className="stats">
                  <div>
                    <dt>Role</dt>
                    <dd>{selectedCharacter.role}</dd>
                  </div>
                  <div>
                    <dt>Age</dt>
                    <dd>
                      {Math.floor(selectedCharacter.ageMonths / 12)}y{" "}
                      {selectedCharacter.ageMonths % 12}m
                    </dd>
                  </div>
                  <div>
                    <dt>Needs (Sust / Sec / Prest)</dt>
                    <dd>
                      {selectedCharacter.needs.sustenance} /{" "}
                      {selectedCharacter.needs.security} /{" "}
                      {selectedCharacter.needs.prestige}
                    </dd>
                  </div>
                  <div>
                    <dt>Goal</dt>
                    <dd>{selectedCharacter.goal}</dd>
                  </div>
                </dl>
              ) : null}
            </section>

            <section className="panel chronicle">
              <h2>Chronicle ({events.length})</h2>
              {events.length === 0 ? (
                <p>Advance the world to record history.</p>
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

            {activeWorld.relations && activeWorld.relations.length > 0 ? (
              <section className="panel">
                <h2>Diplomacy &amp; Armies</h2>
                {activeWorld.relations.map((rel) => (
                  <div key={rel.id} className="stats">
                    <div>
                      <dt>Stance</dt>
                      <dd>
                        {rel.stance} (trust {rel.trust})
                      </dd>
                    </div>
                    <div className="pill-list">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void handleCommand("world:diplomacy-action", {
                            civA: rel.civA,
                            civB: rel.civB,
                            action: "propose_pact",
                          })
                        }
                      >
                        Pact
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void handleCommand("world:diplomacy-action", {
                            civA: rel.civA,
                            civB: rel.civB,
                            action:
                              rel.stance === "at_war"
                                ? "make_peace"
                                : "declare_war",
                          })
                        }
                      >
                        {rel.stance === "at_war" ? "Make Peace" : "Declare War"}
                      </button>
                    </div>
                  </div>
                ))}
                {activeWorld.armies && activeWorld.armies.length >= 2 ? (
                  <div style={{ marginTop: "0.75rem" }}>
                    <div className="stats">
                      {activeWorld.armies.map((army) => (
                        <div key={army.id}>
                          <dt>{army.name}</dt>
                          <dd>
                            {army.units.reduce((s, u) => s + u.count, 0)} units
                            (fatigue {army.fatigue})
                          </dd>
                        </div>
                      ))}
                    </div>
                    <div className="pill-list" style={{ marginTop: "0.5rem" }}>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void handleCommand("world:resolve-battle", {
                            attackerArmyId: activeWorld.armies![0]!.id,
                            defenderArmyId: activeWorld.armies![1]!.id,
                          })
                        }
                      >
                        Resolve Battle
                      </button>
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
          </aside>
        </div>
      ) : null}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
