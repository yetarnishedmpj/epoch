import { describe, expect, it } from "vitest";
import {
  advanceCharacterMonth,
  createCharacter,
  createRelationship,
  generateDeterministicNarrative,
  proposeCharacterDecision,
  validateNarrativeProposal,
} from "./index.js";

describe("director character simulation", () => {
  it("validates character creation bounds and defaults", () => {
    const kaelen = createCharacter({
      id: "char-1",
      name: "Kaelen",
      civilizationId: "cinder-crown",
      settlementId: "s-1",
      role: "ruler",
      ageMonths: 299,
      traits: { ambition: 8, prudence: 6, valor: 7 },
      goal: "Secure the northern grain stores",
    });
    expect(kaelen.alive).toBe(true);
    expect(kaelen.needs).toEqual({
      sustenance: 80,
      security: 75,
      prestige: 60,
    });
    expect(() =>
      createCharacter({
        id: "bad",
        name: "Bad",
        civilizationId: "c",
        settlementId: "s",
        role: "ruler",
        ageMonths: -1,
        traits: { ambition: 5, prudence: 5, valor: 5 },
        goal: "None",
      }),
    ).toThrow("ageMonths");
  });

  it("ages characters deterministically, reacts to food shortfalls, and emits yearly milestones", () => {
    const kaelen = createCharacter({
      id: "char-1",
      name: "Kaelen",
      civilizationId: "cinder-crown",
      settlementId: "s-1",
      role: "ruler",
      ageMonths: 299,
      traits: { ambition: 8, prudence: 6, valor: 7 },
      goal: "Secure the northern grain stores",
    });
    const result = advanceCharacterMonth(kaelen, { foodShortfall: true });
    expect(result.character.ageMonths).toBe(300);
    expect(result.character.needs).toEqual({
      sustenance: 65,
      security: 70,
      prestige: 60,
    });
    expect(result.events).toEqual([
      {
        kind: "character:milestone",
        characterId: "char-1",
        name: "Kaelen",
        ageYears: 25,
        settlementId: "s-1",
      },
    ]);
  });

  it("proposes deterministic character decisions from needs, traits, and relationships", () => {
    const kaelen = createCharacter({
      id: "char-1",
      name: "Kaelen",
      civilizationId: "cinder-crown",
      settlementId: "s-1",
      role: "ruler",
      ageMonths: 360,
      traits: { ambition: 8, prudence: 5, valor: 8 },
      needs: { sustenance: 40, security: 80, prestige: 60 },
      goal: "Survive winter",
    });
    expect(proposeCharacterDecision(kaelen, []).action).toBe(
      "stabilize_granary",
    );

    const fedKaelen = {
      ...kaelen,
      needs: { sustenance: 80, security: 80, prestige: 60 },
    };
    const rivalry = createRelationship({
      id: "rel-1",
      sourceId: "char-1",
      targetId: "char-2",
      kind: "rival",
      affinity: -40,
    });
    expect(proposeCharacterDecision(fedKaelen, [rivalry]).action).toBe(
      "prepare_defense",
    );
  });

  it("validates non-authoritative narrative proposals and generates deterministic fallbacks", () => {
    const kaelen = createCharacter({
      id: "char-1",
      name: "Kaelen",
      civilizationId: "cinder-crown",
      settlementId: "s-1",
      role: "ruler",
      ageMonths: 360,
      traits: { ambition: 8, prudence: 5, valor: 8 },
      needs: { sustenance: 40, security: 80, prestige: 60 },
      goal: "Survive winter",
    });
    const fallback = generateDeterministicNarrative(kaelen, []);
    expect(fallback.source).toBe("deterministic");
    expect(fallback.proposedAction).toBe("stabilize_granary");

    const accepted = validateNarrativeProposal(
      {
        characterId: "char-1",
        proposedAction: "seek_pact",
        dialogue: "  Let us negotiate terms.  ",
      },
      kaelen,
    );
    expect(accepted).toEqual({
      characterId: "char-1",
      proposedAction: "seek_pact",
      dialogue: "Let us negotiate terms.",
      source: "llm_proposal",
    });

    expect(() =>
      validateNarrativeProposal(
        {
          characterId: "char-1",
          proposedAction: "invent_gold",
          dialogue: "Cheat",
        },
        kaelen,
      ),
    ).toThrow("invalid action");
  });
});
