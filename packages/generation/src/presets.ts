import {
  generateContinent,
  validateContinent,
  type MapTile,
  type Terrain,
  type Validation,
} from "./continent.js";
import { coordinateKey, hexDistance } from "./coordinates.js";
import {
  enrichContinentFeatures,
  type TileResource,
  type WorldMap,
} from "./features.js";

export type WorldPresetId = "amber-marches" | "twin-straits";

const RESOURCE_TERRAIN_RULES: Record<TileResource, readonly Terrain[]> = {
  fish: ["ocean"],
  grain: ["plains"],
  timber: ["forest"],
  iron: ["hills", "mountains"],
  stone: ["hills", "mountains"],
};

export function validateWorldMap(map: WorldMap): Validation {
  const continentCheck = validateContinent({
    seed: map.seed,
    radius: map.radius,
    tiles: map.tiles,
  });
  const errors = [...continentCheck.errors];
  const tileByKey = new Map(
    map.tiles.map((tile) => [coordinateKey(tile), tile]),
  );

  for (const river of map.rivers) {
    if (river.tiles.length < 2) {
      errors.push(`river ${river.id} must have at least 2 tiles`);
      continue;
    }
    const seen = new Set<string>();
    for (let i = 0; i < river.tiles.length; i += 1) {
      const coord = river.tiles[i]!;
      const key = coordinateKey(coord);
      if (seen.has(key)) {
        errors.push(`river ${river.id} contains a cycle at ${key}`);
        break;
      }
      seen.add(key);
      if (!tileByKey.has(key)) {
        errors.push(`river ${river.id} references missing tile ${key}`);
        break;
      }
      if (i > 0 && hexDistance(river.tiles[i - 1]!, coord) !== 1) {
        errors.push(`river ${river.id} is discontinuous at ${key}`);
        break;
      }
    }
  }

  for (const tile of map.tiles) {
    if (tile.resource !== undefined) {
      const allowed = RESOURCE_TERRAIN_RULES[tile.resource];
      if (!allowed.includes(tile.terrain)) {
        errors.push(
          `tile ${coordinateKey(tile)} has invalid resource ${tile.resource} for terrain ${tile.terrain}`,
        );
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

export function createPresetWorldMap(presetId: WorldPresetId): WorldMap {
  if (presetId === "amber-marches") {
    return enrichContinentFeatures(generateContinent(42042, 4));
  }

  const base = generateContinent(42042, 4);
  const tiles: MapTile[] = base.tiles.map((tile) => {
    if (tile.q === 0 && Math.abs(tile.r) <= 2) {
      return { ...tile, terrain: "plains", elevation: 0.52 };
    }
    return tile;
  });
  return enrichContinentFeatures({
    seed: 77077,
    radius: base.radius,
    tiles,
  });
}
