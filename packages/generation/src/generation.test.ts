import { describe, expect, it } from "vitest";
import {
  coordinateKey,
  createPresetWorldMap,
  enrichContinentFeatures,
  generateContinent,
  hexDistance,
  neighbors,
  validateContinent,
  validateWorldMap,
} from "./index.js";

describe("procedural continent generation", () => {
  it("uses stable axial coordinate operations", () => {
    expect(hexDistance({ q: 0, r: 0 }, { q: 2, r: -1 })).toBe(2);
    expect(neighbors({ q: 0, r: 0 })).toHaveLength(6);
    expect(coordinateKey({ q: -2, r: 3 })).toBe("-2,3");
  });
  it("reproduces identical worlds from the same seed", () => {
    expect(generateContinent(42042)).toEqual(generateContinent(42042));
    expect(generateContinent(42042)).not.toEqual(generateContinent(42043));
  });
  it("generates a connected, valid small continent", () => {
    const continent = generateContinent(42042);
    expect(continent.tiles).toHaveLength(61);
    expect(validateContinent(continent)).toEqual({ valid: true, errors: [] });
  });
  it("enriches continents with deterministic biomes, rivers, and valid resources", () => {
    const continent = generateContinent(42042);
    const first = enrichContinentFeatures(continent);
    const second = enrichContinentFeatures(continent);
    expect(first).toEqual(second);
    expect(first.rivers.length).toBeGreaterThan(0);
    expect(first.tiles.some((tile) => tile.resource !== undefined)).toBe(true);
    expect(validateWorldMap(first)).toEqual({ valid: true, errors: [] });
  });
  it("creates valid handcrafted world presets and rejects broken river paths", () => {
    const amber = createPresetWorldMap("amber-marches");
    const straits = createPresetWorldMap("twin-straits");
    expect(validateWorldMap(amber)).toEqual({ valid: true, errors: [] });
    expect(validateWorldMap(straits)).toEqual({ valid: true, errors: [] });

    const broken = {
      ...amber,
      rivers: [
        {
          id: "broken-river",
          tiles: [
            { q: -2, r: 0 },
            { q: 2, r: 0 },
          ],
        },
      ],
    };
    const validation = validateWorldMap(broken);
    expect(validation.valid).toBe(false);
    expect(validation.errors[0]).toContain("discontinuous");
  });
});
