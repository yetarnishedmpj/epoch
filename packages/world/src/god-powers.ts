import { createSettlement } from "@epoch/chronos";
import type { WorldEvent } from "@epoch/contracts";
import { hexDistance, type Terrain } from "@epoch/generation";
import { createArmy } from "@epoch/wartable";
import type {
  GodPowerEvent,
  InitialWorld,
  InitialWorldEvent,
  WorldSettlement,
} from "./initial-world.js";

export type GodPowerPayload =
  | {
      readonly power: "sculpt_terrain";
      readonly q: number;
      readonly r: number;
      readonly terrain: Terrain;
    }
  | {
      readonly power: "blessing";
      readonly q: number;
      readonly r: number;
    }
  | {
      readonly power: "meteor";
      readonly q: number;
      readonly r: number;
    }
  | {
      readonly power: "plague";
      readonly q: number;
      readonly r: number;
    }
  | {
      readonly power: "found_settlement";
      readonly q: number;
      readonly r: number;
      readonly civilizationId?: string;
      readonly name?: string;
    }
  | {
      readonly power: "spawn_army";
      readonly q: number;
      readonly r: number;
      readonly civilizationId?: string;
    };

const TERRAIN_ELEVATION: Record<Terrain, number> = {
  ocean: 0,
  plains: 0.35,
  forest: 0.42,
  hills: 0.68,
  mountains: 0.95,
};

const SETTLEMENT_NAMES = [
  "Dawnspire",
  "Ashhaven",
  "Highwatch",
  "Silverbrook",
  "Stonehelm",
  "Goldcrest",
  "Frostford",
  "Sunhold",
];

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function applyGodPower(
  world: InitialWorld,
  commandId: string,
  payload: GodPowerPayload,
): {
  readonly world: InitialWorld;
  readonly events: readonly WorldEvent<InitialWorldEvent>[];
} {
  const targetTile = world.continent.tiles.find(
    (t) => t.q === payload.q && t.r === payload.r,
  );
  if (!targetTile) {
    throw new Error(`target region (${payload.q}, ${payload.r}) not found`);
  }

  const makeEvent = (
    type: GodPowerEvent["type"],
    detail: string,
  ): WorldEvent<InitialWorldEvent> => ({
    id: `${world.id}:event:${world.tick}:god:${commandId}`,
    worldId: world.id,
    tick: world.tick,
    type,
    payload: {
      type,
      q: payload.q,
      r: payload.r,
      detail,
    },
  });

  if (payload.power === "sculpt_terrain") {
    const tiles = world.continent.tiles.map((t) => {
      if (t.q !== payload.q || t.r !== payload.r) return t;
      const resource =
        payload.terrain === "forest"
          ? ("timber" as const)
          : payload.terrain === "mountains" || payload.terrain === "hills"
            ? ("stone" as const)
            : payload.terrain === "plains"
              ? ("grain" as const)
              : undefined;
      return {
        ...t,
        terrain: payload.terrain,
        elevation: TERRAIN_ELEVATION[payload.terrain],
        ...(resource ? { resource } : {}),
      };
    });
    return {
      world: {
        ...world,
        revision: world.revision + 1,
        continent: { ...world.continent, tiles },
      },
      events: [
        makeEvent(
          "god:terrain-sculpted",
          `Sculpted (${payload.q}, ${payload.r}) into ${payload.terrain}.`,
        ),
      ],
    };
  }

  if (payload.power === "blessing") {
    const tiles = world.continent.tiles.map((t) =>
      t.q === payload.q && t.r === payload.r && t.terrain === "plains"
        ? { ...t, terrain: "forest" as const, resource: "timber" as const }
        : t,
    );
    const settlements = world.settlements.map((s) =>
      hexDistance(s.location, { q: payload.q, r: payload.r }) <= 1
        ? {
            ...s,
            population: s.population + 2,
            stock: {
              food: s.stock.food + 12,
              wood: s.stock.wood + 8,
            },
          }
        : s,
    );
    const armies = world.armies.map((a) =>
      hexDistance(a.location, { q: payload.q, r: payload.r }) <= 1
        ? {
            ...a,
            fatigue: Math.max(0, a.fatigue - 20),
            units: a.units.map((u) => ({
              ...u,
              morale: Math.min(100, u.morale + 10),
            })),
          }
        : a,
    );
    return {
      world: {
        ...world,
        revision: world.revision + 1,
        continent: { ...world.continent, tiles },
        settlements,
        armies,
      },
      events: [
        makeEvent(
          "god:blessing-bestowed",
          `Bestowed a divine harvest blessing at (${payload.q}, ${payload.r}).`,
        ),
      ],
    };
  }

  if (payload.power === "meteor") {
    const tiles = world.continent.tiles.map((t) => {
      if (t.q !== payload.q || t.r !== payload.r) return t;
      const craterTerrain: Terrain =
        t.terrain === "hills" || t.terrain === "mountains" ? "ocean" : "hills";
      return {
        ...t,
        terrain: craterTerrain,
        elevation: craterTerrain === "ocean" ? 0 : 0.62,
      };
    });
    const settlements = world.settlements.map((s) =>
      hexDistance(s.location, { q: payload.q, r: payload.r }) <= 1
        ? {
            ...s,
            population: Math.max(5, s.population - 4),
            stock: {
              food: Math.max(0, s.stock.food - 8),
              wood: Math.max(0, s.stock.wood - 5),
            },
          }
        : s,
    );
    const armies = world.armies.map((a) =>
      hexDistance(a.location, { q: payload.q, r: payload.r }) <= 1
        ? {
            ...a,
            fatigue: clamp(a.fatigue + 25, 0, 100),
            units: a.units.map((u) => ({
              ...u,
              morale: Math.max(10, u.morale - 15),
            })),
          }
        : a,
    );
    return {
      world: {
        ...world,
        revision: world.revision + 1,
        continent: { ...world.continent, tiles },
        settlements,
        armies,
      },
      events: [
        makeEvent(
          "god:meteor-struck",
          `A meteor struck (${payload.q}, ${payload.r}), reshaping the land.`,
        ),
      ],
    };
  }

  if (payload.power === "plague") {
    const settlements = world.settlements.map((s) =>
      hexDistance(s.location, { q: payload.q, r: payload.r }) <= 1
        ? {
            ...s,
            population: Math.max(5, Math.floor(s.population * 0.8)),
            stock: {
              ...s.stock,
              food: Math.max(0, s.stock.food - 6),
            },
          }
        : s,
    );
    const armies = world.armies.map((a) =>
      hexDistance(a.location, { q: payload.q, r: payload.r }) <= 1
        ? {
            ...a,
            units: a.units.map((u) => ({
              ...u,
              morale: Math.max(10, u.morale - 12),
            })),
          }
        : a,
    );
    return {
      world: {
        ...world,
        revision: world.revision + 1,
        settlements,
        armies,
      },
      events: [
        makeEvent(
          "god:plague-unleashed",
          `A blight swept across (${payload.q}, ${payload.r}).`,
        ),
      ],
    };
  }

  if (payload.power === "found_settlement") {
    if (targetTile.terrain === "ocean") {
      throw new Error("cannot found a settlement on ocean");
    }
    const occupied = world.settlements.some(
      (s) => s.location.q === payload.q && s.location.r === payload.r,
    );
    if (occupied) {
      throw new Error("a settlement already stands on this region");
    }
    const civId =
      payload.civilizationId ??
      world.civilizations[world.settlements.length % world.civilizations.length]
        ?.id ??
      "cinder-crown";
    const name =
      payload.name?.trim() ||
      SETTLEMENT_NAMES[world.settlements.length % SETTLEMENT_NAMES.length]!;
    const created: WorldSettlement = {
      ...createSettlement({
        id: `${world.id}:settlement:${world.settlements.length + 1}:${commandId}`,
        civilizationId: civId,
        name,
        population: 18,
        stock: { food: 12, wood: 10 },
        monthlyProduction: { food: 6, wood: 4 },
      }),
      location: { q: payload.q, r: payload.r },
    };
    return {
      world: {
        ...world,
        revision: world.revision + 1,
        settlements: [...world.settlements, created],
      },
      events: [
        makeEvent(
          "god:settlement-founded",
          `Founded ${created.name} for ${civId} at (${payload.q}, ${payload.r}).`,
        ),
      ],
    };
  }

  // spawn_army
  if (targetTile.terrain === "ocean") {
    throw new Error("cannot spawn an army on ocean");
  }
  const civId =
    payload.civilizationId ??
    world.civilizations[world.armies.length % world.civilizations.length]?.id ??
    "cinder-crown";
  const armyNum = world.armies.length + 1;
  const spawned = createArmy({
    id: `${world.id}:army:${armyNum}:${commandId}`,
    name: `${civId === "cinder-crown" ? "Cinder" : "River"} Legion ${armyNum}`,
    civilizationId: civId,
    location: { q: payload.q, r: payload.r },
    fatigue: 0,
    units: [
      {
        id: `${world.id}:unit:${armyNum}:inf:${commandId}`,
        type: "infantry",
        count: 35,
        attack: 6,
        defense: 5,
        morale: 90,
      },
      {
        id: `${world.id}:unit:${armyNum}:arch:${commandId}`,
        type: "archers",
        count: 15,
        attack: 7,
        defense: 3,
        morale: 85,
      },
    ],
  });
  return {
    world: {
      ...world,
      revision: world.revision + 1,
      armies: [...world.armies, spawned],
    },
    events: [
      makeEvent(
        "god:army-spawned",
        `Raised ${spawned.name} at (${payload.q}, ${payload.r}).`,
      ),
    ],
  };
}
