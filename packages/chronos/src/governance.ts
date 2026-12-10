export type PopulationStratum = "peasantry" | "artisans" | "nobility";

export type SuccessionRule = "primogeniture" | "elective" | "seniority";

export interface PopulationCohort {
  readonly id: string;
  readonly settlementId: string;
  readonly stratum: PopulationStratum;
  readonly count: number;
  readonly contentment: number;
}

export interface GovernanceState {
  readonly civilizationId: string;
  readonly rulerCharacterId: string;
  readonly successionRule: SuccessionRule;
  readonly stability: number;
}

export interface CandidateHeir {
  readonly characterId: string;
  readonly ageMonths: number;
  readonly prestige: number;
  readonly alive: boolean;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function createPopulationCohort(
  input: PopulationCohort,
): PopulationCohort {
  if (!input.id.trim()) throw new Error("cohort id is required");
  if (!input.settlementId.trim())
    throw new Error("cohort settlementId is required");
  if (!Number.isInteger(input.count) || input.count < 0)
    throw new Error("cohort count must be a non-negative integer");
  if (
    !Number.isInteger(input.contentment) ||
    input.contentment < 0 ||
    input.contentment > 100
  )
    throw new Error("cohort contentment must be an integer between 0 and 100");
  return input;
}

export function advanceCohortMonth(
  cohort: PopulationCohort,
  foodShortfall: boolean,
): PopulationCohort {
  const contentment = clamp(
    cohort.contentment + (foodShortfall ? -10 : 2),
    0,
    100,
  );
  let count = cohort.count;
  if (foodShortfall && contentment < 30 && count > 0) {
    count = Math.max(0, count - 1);
  } else if (!foodShortfall && contentment >= 85) {
    count += 1;
  }
  return {
    ...cohort,
    count,
    contentment,
  };
}

export function selectSuccessionHeir(
  rule: SuccessionRule,
  candidates: readonly CandidateHeir[],
): CandidateHeir | undefined {
  const living = candidates.filter((c) => c.alive);
  if (living.length === 0) return undefined;
  if (rule === "primogeniture") return living[0];

  const sorted = [...living].sort((a, b) => {
    if (rule === "seniority") {
      if (b.ageMonths !== a.ageMonths) return b.ageMonths - a.ageMonths;
      return a.characterId.localeCompare(b.characterId);
    }
    if (b.prestige !== a.prestige) return b.prestige - a.prestige;
    return a.characterId.localeCompare(b.characterId);
  });
  return sorted[0];
}
