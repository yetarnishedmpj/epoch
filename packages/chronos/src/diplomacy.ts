export type DiplomaticStance = "neutral" | "trade_pact" | "allied" | "at_war";

export type DiplomaticAction =
  | "propose_pact"
  | "form_alliance"
  | "declare_war"
  | "make_peace";

export interface DiplomaticRelation {
  readonly id: string;
  readonly civA: string;
  readonly civB: string;
  readonly stance: DiplomaticStance;
  readonly trust: number;
}

export interface DiplomacyEvent {
  readonly type: "diplomacy:stance-changed";
  readonly relationId: string;
  readonly civA: string;
  readonly civB: string;
  readonly previousStance: DiplomaticStance;
  readonly newStance: DiplomaticStance;
}

export function canonicalPair(
  civ1: string,
  civ2: string,
): readonly [string, string] {
  if (!civ1.trim() || !civ2.trim())
    throw new Error("civilization IDs are required");
  if (civ1 === civ2)
    throw new Error("civilization cannot have a relation with itself");
  return civ1 < civ2 ? [civ1, civ2] : [civ2, civ1];
}

export function createDiplomaticRelation(
  civ1: string,
  civ2: string,
  stance: DiplomaticStance = "neutral",
  trust = 50,
): DiplomaticRelation {
  const [civA, civB] = canonicalPair(civ1, civ2);
  if (!Number.isInteger(trust) || trust < 0 || trust > 100)
    throw new Error("diplomatic trust must be an integer between 0 and 100");
  return {
    id: `${civA}::${civB}`,
    civA,
    civB,
    stance,
    trust,
  };
}

export function transitionDiplomacy(
  relation: DiplomaticRelation,
  action: DiplomaticAction,
): { readonly relation: DiplomaticRelation; readonly event?: DiplomacyEvent } {
  let nextStance = relation.stance;
  let nextTrust = relation.trust;

  if (action === "declare_war" && relation.stance !== "at_war") {
    nextStance = "at_war";
    nextTrust = Math.max(0, relation.trust - 40);
  } else if (action === "make_peace" && relation.stance === "at_war") {
    nextStance = "neutral";
    nextTrust = Math.min(100, relation.trust + 15);
  } else if (action === "propose_pact" && relation.stance === "neutral") {
    nextStance = "trade_pact";
    nextTrust = Math.min(100, relation.trust + 10);
  } else if (
    action === "form_alliance" &&
    relation.stance === "trade_pact" &&
    relation.trust >= 60
  ) {
    nextStance = "allied";
    nextTrust = Math.min(100, relation.trust + 15);
  }

  if (nextStance === relation.stance) {
    return { relation };
  }

  return {
    relation: {
      ...relation,
      stance: nextStance,
      trust: nextTrust,
    },
    event: {
      type: "diplomacy:stance-changed",
      relationId: relation.id,
      civA: relation.civA,
      civB: relation.civB,
      previousStance: relation.stance,
      newStance: nextStance,
    },
  };
}
