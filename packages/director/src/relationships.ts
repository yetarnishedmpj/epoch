import type { Character } from "./character.js";

export type RelationshipKind = "kin" | "ally" | "rival";

export interface CharacterRelationship {
  readonly id: string;
  readonly sourceId: string;
  readonly targetId: string;
  readonly kind: RelationshipKind;
  readonly affinity: number;
}

export type CharacterAction =
  | "stabilize_granary"
  | "prepare_defense"
  | "seek_pact"
  | "hold_council";

export interface DecisionProposal {
  readonly characterId: string;
  readonly action: CharacterAction;
  readonly priority: number;
  readonly reason: string;
}

export function createRelationship(
  input: CharacterRelationship,
): CharacterRelationship {
  if (!input.id.trim()) throw new Error("relationship id is required");
  if (!input.sourceId.trim() || !input.targetId.trim())
    throw new Error("relationship character IDs are required");
  if (input.sourceId === input.targetId)
    throw new Error("character cannot have a relationship with themselves");
  if (
    !Number.isInteger(input.affinity) ||
    input.affinity < -100 ||
    input.affinity > 100
  )
    throw new Error("relationship affinity must be an integer in [-100, 100]");
  return input;
}

export function proposeCharacterDecision(
  character: Character,
  relationships: readonly CharacterRelationship[],
): DecisionProposal {
  if (!character.alive) {
    return {
      characterId: character.id,
      action: "hold_council",
      priority: 0,
      reason: "character is deceased",
    };
  }
  if (character.needs.sustenance < 50) {
    return {
      characterId: character.id,
      action: "stabilize_granary",
      priority: 90,
      reason: "low sustenance requires immediate food security",
    };
  }
  const hasRival = relationships.some(
    (r) =>
      (r.sourceId === character.id || r.targetId === character.id) &&
      r.kind === "rival" &&
      r.affinity <= -25,
  );
  if (
    character.needs.security < 50 ||
    (hasRival && character.traits.valor >= 7)
  ) {
    return {
      characterId: character.id,
      action: "prepare_defense",
      priority: 80,
      reason: "security pressure or active rivalry demands readiness",
    };
  }
  const hasAlly = relationships.some(
    (r) =>
      (r.sourceId === character.id || r.targetId === character.id) &&
      r.kind === "ally" &&
      r.affinity >= 40,
  );
  if (character.traits.prudence >= 7 || hasAlly) {
    return {
      characterId: character.id,
      action: "seek_pact",
      priority: 65,
      reason: "prudent temperament or strong alliance favors diplomacy",
    };
  }
  return {
    characterId: character.id,
    action: "hold_council",
    priority: 50,
    reason: "maintain routine governance",
  };
}
