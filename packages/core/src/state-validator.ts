import type { ValidationResult } from "@epoch/contracts";

export interface StateValidator<TState> {
  readonly id: string;
  validate(state: TState): ValidationResult;
}

export class DuplicateStateValidatorError extends Error {
  public constructor(validatorId: string) {
    super(`state validator already exists: ${validatorId}`);
    this.name = "DuplicateStateValidatorError";
  }
}

function validateDefinition<TState>(validator: StateValidator<TState>): void {
  if (!validator.id.trim()) throw new Error("state validator ID is required");
}

export class StateValidationPipeline<TState> {
  private readonly validators: StateValidator<TState>[] = [];

  public register(validator: StateValidator<TState>): void {
    validateDefinition(validator);
    if (this.validators.some((existing) => existing.id === validator.id))
      throw new DuplicateStateValidatorError(validator.id);
    this.validators.push(validator);
  }

  public validate(state: TState): ValidationResult {
    const errors: string[] = [];
    for (const validator of this.validators) {
      const result = validator.validate(state);
      errors.push(...result.errors);
      if (!result.valid && result.errors.length === 0)
        errors.push(`validator ${validator.id} failed without diagnostics`);
    }
    return { valid: errors.length === 0, errors };
  }
}
