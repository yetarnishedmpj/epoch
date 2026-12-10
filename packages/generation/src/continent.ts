import { RandomStreams } from "@epoch/core";
import {
  coordinateKey,
  hexDistance,
  neighbors,
  type HexCoordinate,
} from "./coordinates.js";

export type Terrain = "ocean" | "plains" | "forest" | "hills" | "mountains";
export interface MapTile extends HexCoordinate {
  readonly terrain: Terrain;
  readonly elevation: number;
}
export interface Continent {
  readonly seed: number;
  readonly radius: number;
  readonly tiles: readonly MapTile[];
}
export interface Validation {
  readonly valid: boolean;
  readonly errors: readonly string[];
}

export function generateContinent(seed: number, radius = 4): Continent {
  if (!Number.isInteger(seed)) throw new Error("seed must be an integer");
  if (!Number.isInteger(radius) || radius < 2)
    throw new Error("radius must be an integer of at least 2");
  const random = new RandomStreams(seed).stream("geography");
  const tiles: MapTile[] = [];
  for (let q = -radius; q <= radius; q += 1) {
    for (let r = -radius; r <= radius; r += 1) {
      const coordinate = { q, r };
      const distance = hexDistance(coordinate, { q: 0, r: 0 });
      if (distance > radius) continue;
      const elevation = Math.max(
        0,
        Math.min(
          1,
          1 - distance / (radius + 0.8) + (random.nextFloat() - 0.5) * 0.35,
        ),
      );
      const terrain: Terrain =
        elevation < 0.32
          ? "ocean"
          : elevation > 0.82
            ? "mountains"
            : elevation > 0.66
              ? "hills"
              : random.nextFloat() > 0.58
                ? "forest"
                : "plains";
      tiles.push({
        ...coordinate,
        terrain,
        elevation: Number(elevation.toFixed(6)),
      });
    }
  }
  return { seed, radius, tiles };
}

export function validateContinent(continent: Continent): Validation {
  const errors: string[] = [];
  const land = continent.tiles.filter((tile) => tile.terrain !== "ocean");
  if (land.length === 0) errors.push("continent has no land");
  const positions = new Map(
    continent.tiles.map((tile) => [coordinateKey(tile), tile]),
  );
  if (positions.size !== continent.tiles.length)
    errors.push("continent has duplicate coordinates");
  if (land.length > 0) {
    const connected = new Set<string>();
    const pending = [land[0]!];
    while (pending.length > 0) {
      const current = pending.pop()!;
      const key = coordinateKey(current);
      if (connected.has(key)) continue;
      connected.add(key);
      for (const neighbor of neighbors(current)) {
        const adjacent = positions.get(coordinateKey(neighbor));
        if (
          adjacent &&
          adjacent.terrain !== "ocean" &&
          !connected.has(coordinateKey(adjacent))
        )
          pending.push(adjacent);
      }
    }
    if (connected.size !== land.length)
      errors.push("land mass is disconnected");
  }
  return { valid: errors.length === 0, errors };
}
