import type { WorldCommand, WorldEvent } from "@epoch/contracts";
import { replayCommands, type ReplayResult } from "@epoch/core";
import type { InitialWorld, InitialWorldEvent } from "./initial-world.js";
import {
  InitialWorldCommandProcessor,
  type InitialWorldCommandProcessorState,
} from "./world-command-processor.js";

export function replayInitialWorld(
  initialWorld: InitialWorld,
  commands: readonly WorldCommand[],
  processorState?: InitialWorldCommandProcessorState,
): ReplayResult<InitialWorld, WorldEvent<InitialWorldEvent>> {
  const processor = new InitialWorldCommandProcessor(
    initialWorld,
    processorState,
  );
  return replayCommands(initialWorld, commands, (_state, command) => {
    const execution = processor.execute(command);
    return {
      accepted: execution.outcome.accepted,
      ...(execution.outcome.reason !== undefined
        ? { reason: execution.outcome.reason }
        : {}),
      state: execution.world,
      events: execution.events,
    };
  });
}

export function branchTimelineFromSnapshot(
  snapshot: InitialWorld,
  branchCommands: readonly WorldCommand[],
): ReplayResult<InitialWorld, WorldEvent<InitialWorldEvent>> {
  return replayInitialWorld(snapshot, branchCommands);
}
