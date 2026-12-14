import {
  advanceSettlementMonth,
  createDiplomaticRelation,
  createSettlement,
  executeTradeRoutes,
  getSeasonForMonth,
  type DiplomacyEvent,
  type DiplomaticRelation,
  type Settlement,
  type SettlementEvent,
  type TradeEvent,
  type TradeRoute,
} from "@epoch/chronos";
import type { WorldDate, WorldEvent } from "@epoch/contracts";
import { advanceMonths } from "@epoch/core";
import {
  advanceCharacterMonth,
  createCharacter,
  type Character,
  type CharacterEvent,
} from "@epoch/director";
import {
  enrichContinentFeatures,
  generateContinent,
  hexDistance,
  validateWorldMap,
  type HexCoordinate,
  type MapTile,
  type WorldMap,
} from "@epoch/generation";
import { createArmy, type Army, type BattleEvent } from "@epoch/wartable";
import { runAutonomousFactionAi } from "./ai-planner.js";

export interface Civilization {
  readonly id: string;
  readonly name: string;
}

export interface WorldSettlement extends Settlement {
  readonly location: HexCoordinate;
}

export interface ArmyMovedEvent {
  readonly type: "army:moved";
  readonly armyId: string;
  readonly to: HexCoordinate;
}

export interface ArmyRestedEvent {
  readonly type: "army:rested";
  readonly armyId: string;
}

export interface TradeRouteCreatedEvent {
  readonly type: "trade:route-created";
  readonly routeId: string;
  readonly fromSettlementId: string;
  readonly toSettlementId: string;
  readonly resource: "food" | "wood";
  readonly amount: number;
}

export interface GodPowerEvent {
  readonly type:
    | "god:terrain-sculpted"
    | "god:blessing-bestowed"
    | "god:meteor-struck"
    | "god:plague-unleashed"
    | "god:settlement-founded"
    | "god:army-spawned";
  readonly q: number;
  readonly r: number;
  readonly detail: string;
}

export type InitialWorldEvent =
  | SettlementEvent
  | CharacterEvent
  | TradeEvent
  | DiplomacyEvent
  | BattleEvent
  | ArmyMovedEvent
  | ArmyRestedEvent
  | TradeRouteCreatedEvent
  | GodPowerEvent;

export interface InitialWorld {
  readonly id: string;
  readonly name: string;
  readonly seed: number;
  readonly tick: number;
  readonly revision: number;
  readonly date: WorldDate;
  readonly continent: WorldMap;
  readonly civilizations: readonly Civilization[];
  readonly settlements: readonly WorldSettlement[];
  readonly characters: readonly Character[];
  readonly relations: readonly DiplomaticRelation[];
  readonly tradeRoutes: readonly TradeRoute[];
  readonly armies: readonly Army[];
}

export interface InitialWorldOptions {
  readonly id: string;
  readonly name: string;
  readonly seed: number;
  readonly startDate?: WorldDate;
}

export interface WorldMonthUpdate {
  readonly world: InitialWorld;
  readonly events: readonly WorldEvent<InitialWorldEvent>[];
}

const civilizationTemplates = [
  { id: "cinder-crown", name: "The Cinder Crown" },
  { id: "river-compact", name: "The River Compact" },
] as const;

const settlementTemplates = [
  {
    civilizationId: "cinder-crown",
    name: "Emberwatch",
    population: 34,
    stock: { food: 12, wood: 8 },
    monthlyProduction: { food: 7, wood: 3 },
  },
  {
    civilizationId: "cinder-crown",
    name: "Ashenford",
    population: 27,
    stock: { food: 9, wood: 10 },
    monthlyProduction: { food: 6, wood: 4 },
  },
  {
    civilizationId: "river-compact",
    name: "Reedhaven",
    population: 31,
    stock: { food: 11, wood: 6 },
    monthlyProduction: { food: 8, wood: 2 },
  },
  {
    civilizationId: "river-compact",
    name: "Willowmere",
    population: 22,
    stock: { food: 7, wood: 12 },
    monthlyProduction: { food: 5, wood: 5 },
  },
] as const;

const characterTemplates = [
  {
    settlementIndex: 0,
    civilizationId: "cinder-crown",
    name: "Kaelen of Emberwatch",
    role: "ruler",
    ageMonths: 384,
    traits: { ambition: 8, prudence: 6, valor: 7 },
    goal: "Consolidate the Cinder Crown heartland",
  },
  {
    settlementIndex: 1,
    civilizationId: "cinder-crown",
    name: "Sera of Ashenford",
    role: "steward",
    ageMonths: 336,
    traits: { ambition: 5, prudence: 9, valor: 4 },
    goal: "Expand Ashenford timber and granary reserves",
  },
  {
    settlementIndex: 2,
    civilizationId: "river-compact",
    name: "Theron of Reedhaven",
    role: "ruler",
    ageMonths: 420,
    traits: { ambition: 7, prudence: 8, valor: 6 },
    goal: "Safeguard River Compact trade along the coast",
  },
  {
    settlementIndex: 3,
    civilizationId: "river-compact",
    name: "Lyra of Willowmere",
    role: "scholar",
    ageMonths: 298,
    traits: { ambition: 6, prudence: 8, valor: 5 },
    goal: "Chronicle the early settlements of Willowmere",
  },
] as const;

function settlementTiles(continent: WorldMap): readonly MapTile[] {
  const candidates = continent.tiles.filter(
    (tile) => tile.terrain === "plains" || tile.terrain === "forest",
  );
  const selected: MapTile[] = [];
  for (const tile of candidates) {
    if (selected.every((existing) => hexDistance(existing, tile) >= 2))
      selected.push(tile);
    if (selected.length === settlementTemplates.length) return selected;
  }
  throw new Error(
    "generated continent has insufficient separated settlement terrain",
  );
}

export function createInitialWorld(options: InitialWorldOptions): InitialWorld {
  if (!options.id.trim()) throw new Error("world id is required");
  if (!options.name.trim()) throw new Error("world name is required");
  const continent = enrichContinentFeatures(generateContinent(options.seed));
  const mapValidation = validateWorldMap(continent);
  if (!mapValidation.valid)
    throw new Error(
      `invalid generated continent: ${mapValidation.errors.join(", ")}`,
    );
  const tiles = settlementTiles(continent);
  const settlements = settlementTemplates.map((template, index) => ({
    ...createSettlement({
      ...template,
      id: `${options.id}:settlement:${index + 1}`,
    }),
    location: { q: tiles[index]!.q, r: tiles[index]!.r },
  }));
  const characters = characterTemplates.map((template, index) =>
    createCharacter({
      id: `${options.id}:character:${index + 1}`,
      name: template.name,
      civilizationId: template.civilizationId,
      settlementId: settlements[template.settlementIndex]!.id,
      role: template.role,
      ageMonths: template.ageMonths,
      traits: template.traits,
      goal: template.goal,
    }),
  );
  const relations = [
    createDiplomaticRelation("cinder-crown", "river-compact", "neutral", 50),
  ];
  const armies = [
    createArmy({
      id: `${options.id}:army:1`,
      name: "Cinder Vanguard",
      civilizationId: "cinder-crown",
      commanderId: characters[0]!.id,
      location: settlements[0]!.location,
      fatigue: 0,
      units: [
        {
          id: `${options.id}:unit:1`,
          type: "infantry",
          count: 45,
          attack: 6,
          defense: 5,
          morale: 85,
        },
        {
          id: `${options.id}:unit:2`,
          type: "cavalry",
          count: 15,
          attack: 8,
          defense: 4,
          morale: 80,
        },
      ],
    }),
    createArmy({
      id: `${options.id}:army:2`,
      name: "River Watch",
      civilizationId: "river-compact",
      commanderId: characters[2]!.id,
      location: settlements[2]!.location,
      fatigue: 0,
      units: [
        {
          id: `${options.id}:unit:3`,
          type: "infantry",
          count: 40,
          attack: 5,
          defense: 6,
          morale: 85,
        },
        {
          id: `${options.id}:unit:4`,
          type: "archers",
          count: 20,
          attack: 7,
          defense: 3,
          morale: 80,
        },
      ],
    }),
  ];
  return {
    id: options.id,
    name: options.name,
    seed: options.seed,
    tick: 0,
    revision: 1,
    date: options.startDate ?? { year: 1, month: 1 },
    continent,
    civilizations: civilizationTemplates.map((civilization) => ({
      ...civilization,
    })),
    settlements,
    characters,
    relations,
    tradeRoutes: [],
    armies,
  };
}

export function advanceInitialWorldMonth(
  world: InitialWorld,
): WorldMonthUpdate {
  const tick = world.tick + 1;
  const season = getSeasonForMonth(world.date.month);
  const settlements: WorldSettlement[] = [];
  const shortfallSettlements = new Set<string>();
  const events: WorldEvent<InitialWorldEvent>[] = [];
  for (const settlement of world.settlements) {
    const update = advanceSettlementMonth(settlement, { season });
    settlements.push({ ...update.settlement, location: settlement.location });
    for (const [eventIndex, event] of update.events.entries()) {
      if (event.type === "settlement:food-shortfall")
        shortfallSettlements.add(settlement.id);
      events.push({
        id: `${world.id}:event:${tick}:${settlement.id}:${eventIndex + 1}`,
        worldId: world.id,
        tick,
        type: event.type,
        payload: event,
      });
    }
  }
  const locationBySettlementId = new Map(
    settlements.map((s) => [s.id, s.location]),
  );
  const tradeResult = executeTradeRoutes(
    settlements,
    world.tradeRoutes,
    world.relations,
  );
  const tradedSettlements: WorldSettlement[] = tradeResult.settlements.map(
    (s) => ({
      ...s,
      location: locationBySettlementId.get(s.id)!,
    }),
  );
  for (const [tradeIndex, tradeEvent] of tradeResult.events.entries()) {
    events.push({
      id: `${world.id}:event:${tick}:trade:${tradeEvent.routeId}:${tradeIndex + 1}`,
      worldId: world.id,
      tick,
      type: tradeEvent.type,
      payload: tradeEvent,
    });
  }
  const characters: Character[] = [];
  for (const character of world.characters) {
    const update = advanceCharacterMonth(character, {
      foodShortfall: shortfallSettlements.has(character.settlementId),
    });
    characters.push(update.character);
    for (const [eventIndex, event] of update.events.entries()) {
      events.push({
        id: `${world.id}:event:${tick}:${character.id}:${eventIndex + 1}`,
        worldId: world.id,
        tick,
        type: event.kind,
        payload: event,
      });
    }
  }
  const nextWorldBase: InitialWorld = {
    ...world,
    tick,
    revision: world.revision + 1,
    date: advanceMonths(world.date),
    settlements: tradedSettlements,
    characters,
  };
  const ai = runAutonomousFactionAi(nextWorldBase, tick);
  events.push(...ai.events);
  return {
    world: {
      ...nextWorldBase,
      relations: ai.relations,
      tradeRoutes: ai.tradeRoutes,
      armies: ai.armies,
    },
    events,
  };
}
