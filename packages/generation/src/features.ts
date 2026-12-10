import { RandomStreams } from "@epoch/core";
import type { Continent, MapTile, Terrain } from "./continent.js";
import {
  coordinateKey,
  hexDistance,
  neighbors,
  type HexCoordinate,
} from "./coordinates.js";

export type Biome =
  | "coastal_sea"
  | "temperate_grassland"
  | "boreal_forest"
  | "highland_scrub"
  | "alpine_peak";

export type TileResource = "grain" | "timber" | "iron" | "stone" | "fish";

export interface EnrichedTile extends MapTile {
  readonly biome: Biome;
  readonly river: boolean;
  readonly resource?: TileResource;
}

export interface RiverPath {
  readonly id: string;
  readonly tiles: readonly HexCoordinate[];
}

export interface WorldMap {
  readonly seed: number;
  readonly radius: number;
  readonly tiles: readonly EnrichedTile[];
  readonly rivers: readonly RiverPath[];
}

const BIOME_BY_TERRAIN: Record<Terrain, Biome> = {
  ocean: "coastal_sea",
  plains: "temperate_grassland",
  forest: "boreal_forest",
  hills: "highland_scrub",
  mountains: "alpine_peak",
};

function chooseTileResource(
  terrain: Terrain,
  hasRiver: boolean,
  roll: number,
): TileResource | undefined {
  if (terrain === "ocean") return roll > 0.78 ? "fish" : undefined;
  if (terrain === "plains")
    return hasRiver || roll > 0.55 ? "grain" : undefined;
  if (terrain === "forest") return roll > 0.4 ? "timber" : undefined;
  if (terrain === "hills")
    return roll > 0.65 ? "iron" : roll > 0.4 ? "stone" : undefined;
  if (terrain === "mountains") return roll > 0.5 ? "iron" : "stone";
  return undefined;
}

function traceRiver(
  start: MapTile,
  tileByKey: ReadonlyMap<string, MapTile>,
): readonly HexCoordinate[] {
  const path: HexCoordinate[] = [{ q: start.q, r: start.r }];
  const visited = new Set<string>([coordinateKey(start)]);
  let current = start;

  for (let step = 0; step < 12; step += 1) {
    if (current.terrain === "ocean") break;
    const candidates = neighbors(current)
      .map((coord) => tileByKey.get(coordinateKey(coord)))
      .filter(
        (tile): tile is MapTile =>
          tile !== undefined && !visited.has(coordinateKey(tile)),
      )
      .sort((a, b) => {
        if (a.elevation !== b.elevation) return a.elevation - b.elevation;
        return coordinateKey(a).localeCompare(coordinateKey(b));
      });
    const next = candidates[0];
    if (!next) break;
    path.push({ q: next.q, r: next.r });
    visited.add(coordinateKey(next));
    current = next;
    if (next.terrain === "ocean") break;
  }

  return path;
}

export function enrichContinentFeatures(continent: Continent): WorldMap {
  const random = new RandomStreams(continent.seed).stream("resources");
  const tileByKey = new Map(
    continent.tiles.map((tile) => [coordinateKey(tile), tile]),
  );

  const sources = continent.tiles
    .filter((tile) => tile.terrain === "hills" || tile.terrain === "mountains")
    .sort((a, b) => {
      if (b.elevation !== a.elevation) return b.elevation - a.elevation;
      return coordinateKey(a).localeCompare(coordinateKey(b));
    });

  const rivers: RiverPath[] = [];
  const riverTileKeys = new Set<string>();

  for (const source of sources) {
    if (rivers.length >= 2) break;
    const tooClose = rivers.some((existing) =>
      existing.tiles.some((coord) => hexDistance(coord, source) < 2),
    );
    if (tooClose) continue;
    const path = traceRiver(source, tileByKey);
    const endsAtOcean =
      path.length >= 2 &&
      tileByKey.get(coordinateKey(path[path.length - 1]!))?.terrain === "ocean";
    if (!endsAtOcean) continue;
    rivers.push({ id: `river-${rivers.length + 1}`, tiles: path });
    for (const coord of path) riverTileKeys.add(coordinateKey(coord));
  }

  const tiles: EnrichedTile[] = continent.tiles.map((tile) => {
    const hasRiver =
      tile.terrain !== "ocean" && riverTileKeys.has(coordinateKey(tile));
    const resource = chooseTileResource(
      tile.terrain,
      hasRiver,
      random.nextFloat(),
    );
    return {
      ...tile,
      biome: BIOME_BY_TERRAIN[tile.terrain],
      river: hasRiver,
      ...(resource !== undefined ? { resource } : {}),
    };
  });

  return {
    seed: continent.seed,
    radius: continent.radius,
    tiles,
    rivers,
  };
}
