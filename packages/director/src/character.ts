export type CharacterRole = "ruler" | "steward" | "commander" | "scholar";

export interface CharacterTraits {
  readonly ambition: number;
  readonly prudence: number;
  readonly valor: number;
}

export interface CharacterNeeds {
  readonly sustenance: number;
  readonly security: number;
  readonly prestige: number;
}

export interface Character {
  readonly id: string;
  readonly name: string;
  readonly civilizationId: string;
  readonly settlementId: string;
  readonly role: CharacterRole;
  readonly ageMonths: number;
  readonly alive: boolean;
  readonly traits: CharacterTraits;
  readonly needs: CharacterNeeds;
  readonly goal: string;
}

export interface NewCharacter {
  readonly id: string;
  readonly name: string;
  readonly civilizationId: string;
  readonly settlementId: string;
  readonly role: CharacterRole;
  readonly ageMonths: number;
  readonly traits: CharacterTraits;
  readonly needs?: CharacterNeeds;
  readonly goal: string;
}

export interface CharacterEvent {
  readonly kind: "character:milestone";
  readonly characterId: string;
  readonly name: string;
  readonly ageYears: number;
  readonly settlementId: string;
}

export interface CharacterMonthContext {
  readonly foodShortfall: boolean;
}

export interface CharacterMonthResult {
  readonly character: Character;
  readonly events: readonly CharacterEvent[];
}

function clampNeed(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function assertTrait(name: string, value: number): void {
  if (!Number.isInteger(value) || value < 1 || value > 10)
    throw new Error(`character trait ${name} must be an integer from 1 to 10`);
}

export function createCharacter(input: NewCharacter): Character {
  if (!input.id.trim()) throw new Error("character id is required");
  if (!input.name.trim()) throw new Error("character name is required");
  if (!input.civilizationId.trim())
    throw new Error("character civilizationId is required");
  if (!input.settlementId.trim())
    throw new Error("character settlementId is required");
  if (!input.goal.trim()) throw new Error("character goal is required");
  if (!Number.isInteger(input.ageMonths) || input.ageMonths < 0)
    throw new Error("character ageMonths must be a non-negative integer");
  assertTrait("ambition", input.traits.ambition);
  assertTrait("prudence", input.traits.prudence);
  assertTrait("valor", input.traits.valor);

  const needs = input.needs ?? { sustenance: 80, security: 75, prestige: 60 };
  return {
    id: input.id,
    name: input.name,
    civilizationId: input.civilizationId,
    settlementId: input.settlementId,
    role: input.role,
    ageMonths: input.ageMonths,
    alive: true,
    traits: { ...input.traits },
    needs: {
      sustenance: clampNeed(needs.sustenance),
      security: clampNeed(needs.security),
      prestige: clampNeed(needs.prestige),
    },
    goal: input.goal,
  };
}

export function advanceCharacterMonth(
  character: Character,
  context: CharacterMonthContext,
): CharacterMonthResult {
  if (!character.alive) return { character, events: [] };
  const ageMonths = character.ageMonths + 1;
  const sustenanceDelta = context.foodShortfall ? -15 : 5;
  const securityDelta = context.foodShortfall ? -5 : 1;
  const nextCharacter: Character = {
    ...character,
    ageMonths,
    needs: {
      sustenance: clampNeed(character.needs.sustenance + sustenanceDelta),
      security: clampNeed(character.needs.security + securityDelta),
      prestige: character.needs.prestige,
    },
  };
  const events: CharacterEvent[] = [];
  if (ageMonths % 12 === 0) {
    events.push({
      kind: "character:milestone",
      characterId: character.id,
      name: character.name,
      ageYears: ageMonths / 12,
      settlementId: character.settlementId,
    });
  }
  return { character: nextCharacter, events };
}
