import type { ValidationResult, WorldCommand } from "@epoch/contracts";

export interface ReplayStepOutcome<TState, TEvent> {
  readonly accepted: boolean;
  readonly reason?: string;
  readonly state: TState;
  readonly events: readonly TEvent[];
}

export interface ReplayRejectedCommand {
  readonly commandId: string;
  readonly reason: string;
}

export interface ReplayResult<TState, TEvent> {
  readonly initialState: TState;
  readonly finalState: TState;
  readonly acceptedCommandIds: readonly string[];
  readonly rejectedCommands: readonly ReplayRejectedCommand[];
  readonly events: readonly TEvent[];
  readonly validation?: ValidationResult;
}

export interface ReplayOptions<TState> {
  readonly validateFinalState?: (state: TState) => ValidationResult;
}

export function replayCommands<TState, TEvent>(
  initialState: TState,
  commands: readonly WorldCommand[],
  apply: (
    state: TState,
    command: WorldCommand,
  ) => ReplayStepOutcome<TState, TEvent>,
  options?: ReplayOptions<TState>,
): ReplayResult<TState, TEvent> {
  let currentState = initialState;
  const acceptedCommandIds: string[] = [];
  const rejectedCommands: ReplayRejectedCommand[] = [];
  const events: TEvent[] = [];

  for (const command of commands) {
    const step = apply(currentState, command);
    if (step.accepted) {
      currentState = step.state;
      acceptedCommandIds.push(command.id);
      events.push(...step.events);
    } else {
      rejectedCommands.push({
        commandId: command.id,
        reason: step.reason ?? "rejected",
      });
    }
  }

  const validation = options?.validateFinalState
    ? options.validateFinalState(currentState)
    : undefined;

  return {
    initialState,
    finalState: currentState,
    acceptedCommandIds,
    rejectedCommands,
    events,
    ...(validation !== undefined ? { validation } : {}),
  };
}
