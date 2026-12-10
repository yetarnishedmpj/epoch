import type { Character } from "./character.js";
import {
  proposeCharacterDecision,
  type CharacterAction,
  type CharacterRelationship,
} from "./relationships.js";

export interface NarrativeProposal {
  readonly characterId: string;
  readonly proposedAction: CharacterAction;
  readonly dialogue: string;
  readonly source: "deterministic" | "llm_proposal";
}

const VALID_ACTIONS = new Set<CharacterAction>([
  "stabilize_granary",
  "prepare_defense",
  "seek_pact",
  "hold_council",
]);

export function validateNarrativeProposal(
  candidate: unknown,
  character: Character,
): NarrativeProposal {
  if (typeof candidate !== "object" || candidate === null) {
    throw new Error("narrative proposal must be an object");
  }
  const record = candidate as Record<string, unknown>;
  if (record.characterId !== character.id) {
    throw new Error("narrative proposal characterId mismatch");
  }
  if (!character.alive) {
    throw new Error("deceased character cannot submit narrative proposals");
  }
  if (
    typeof record.proposedAction !== "string" ||
    !VALID_ACTIONS.has(record.proposedAction as CharacterAction)
  ) {
    throw new Error("narrative proposal contains invalid action");
  }
  if (
    typeof record.dialogue !== "string" ||
    !record.dialogue.trim() ||
    record.dialogue.length > 280
  ) {
    throw new Error(
      "narrative proposal dialogue must be a non-empty string up to 280 chars",
    );
  }
  return {
    characterId: character.id,
    proposedAction: record.proposedAction as CharacterAction,
    dialogue: record.dialogue.trim(),
    source: "llm_proposal",
  };
}

export function generateDeterministicNarrative(
  character: Character,
  relationships: readonly CharacterRelationship[],
): NarrativeProposal {
  const decision = proposeCharacterDecision(character, relationships);
  const dialogueByAction: Record<CharacterAction, string> = {
    stabilize_granary: `${character.name}: "Secure the granaries before winter deepens."`,
    prepare_defense: `${character.name}: "Double the watch and ready the garrison."`,
    seek_pact: `${character.name}: "Send envoys to parley for a lasting pact."`,
    hold_council: `${character.name}: "Convene the council and review the realm."`,
  };
  return {
    characterId: character.id,
    proposedAction: decision.action,
    dialogue: dialogueByAction[decision.action],
    source: "deterministic",
  };
}
