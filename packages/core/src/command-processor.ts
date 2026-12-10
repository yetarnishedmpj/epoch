import type { WorldCommand } from "@epoch/contracts";
export interface CommandOutcome {
  readonly accepted: boolean;
  readonly reason?: string;
}

export interface CommandProcessorState {
  readonly processedCommandIds: readonly string[];
}

export class CommandProcessor {
  private readonly processed = new Set<string>();

  public constructor(
    state: CommandProcessorState = { processedCommandIds: [] },
  ) {
    for (const commandId of state.processedCommandIds) {
      if (!commandId.trim())
        throw new Error("processed command ID is required");
      this.processed.add(commandId);
    }
  }

  public process(
    command: WorldCommand,
    validate: (command: WorldCommand) => string | undefined,
  ): CommandOutcome {
    if (this.processed.has(command.id))
      return { accepted: false, reason: "duplicate command" };
    const reason = validate(command);
    if (reason) return { accepted: false, reason };
    this.processed.add(command.id);
    return { accepted: true };
  }

  public serialize(): CommandProcessorState {
    return { processedCommandIds: [...this.processed].sort() };
  }
}
