import { describe, expect, it } from "vitest";
import {
  advanceMonths,
  CommandProcessor,
  EventBus,
  RandomStreams,
  replayCommands,
  ScheduledTaskLimitError,
  SimulationScheduler,
  StateValidationPipeline,
} from "./index.js";

describe("deterministic simulation primitives", () => {
  it("restores each named random stream exactly", () => {
    const source = new RandomStreams(42);
    source.stream("economy").nextUint32();
    source.stream("characters").nextUint32();
    const restored = RandomStreams.restore(source.serialize());
    expect(restored.stream("economy").nextUint32()).toBe(
      source.stream("economy").nextUint32(),
    );
    expect(restored.stream("characters").nextUint32()).toBe(
      source.stream("characters").nextUint32(),
    );
  });
  it("uses independent named streams", () => {
    const first = new RandomStreams(7);
    const second = new RandomStreams(7);
    first.stream("economy").nextUint32();
    expect(second.stream("characters").nextUint32()).toBe(
      first.stream("characters").nextUint32(),
    );
  });
  it("advances calendar months across years", () =>
    expect(advanceMonths({ year: 100, month: 12 }, 1)).toEqual({
      year: 101,
      month: 1,
    }));
  it("prevents unbounded event processing", () => {
    const bus = new EventBus();
    bus.publish({ id: "e", worldId: "w", tick: 1, type: "test", payload: {} });
    expect(() => bus.drain(0)).toThrow("positive");
    expect(bus.drain(1)).toHaveLength(1);
  });
  it("rejects duplicate commands", () => {
    const processor = new CommandProcessor();
    const command = { id: "c", worldId: "w", type: "advance", payload: {} };
    expect(processor.process(command, () => undefined).accepted).toBe(true);
    expect(processor.process(command, () => undefined)).toEqual({
      accepted: false,
      reason: "duplicate command",
    });
  });
  it("serializes accepted command IDs deterministically and restores idempotency", () => {
    const first = new CommandProcessor();
    expect(
      first.process(
        { id: "z-command", worldId: "w", type: "advance", payload: {} },
        () => undefined,
      ),
    ).toEqual({ accepted: true });
    expect(
      first.process(
        { id: "a-command", worldId: "w", type: "advance", payload: {} },
        () => undefined,
      ),
    ).toEqual({ accepted: true });
    expect(
      first.process(
        { id: "rejected", worldId: "w", type: "advance", payload: {} },
        () => "invalid command",
      ),
    ).toEqual({ accepted: false, reason: "invalid command" });
    const state = first.serialize();
    expect(state).toEqual({
      processedCommandIds: ["a-command", "z-command"],
    });
    const restored = new CommandProcessor(state);
    expect(
      restored.process(
        { id: "z-command", worldId: "w", type: "advance", payload: {} },
        () => undefined,
      ),
    ).toEqual({ accepted: false, reason: "duplicate command" });
    expect(
      restored.process(
        { id: "rejected", worldId: "w", type: "advance", payload: {} },
        () => undefined,
      ),
    ).toEqual({ accepted: true });
  });
  it("drains due tasks in a stable tick then ID order", () => {
    const scheduler = new SimulationScheduler();
    scheduler.schedule({ id: "later", dueTick: 3, type: "later" });
    scheduler.schedule({ id: "beta", dueTick: 1, type: "monthly" });
    scheduler.schedule({ id: "alpha", dueTick: 1, type: "monthly" });
    expect(scheduler.drainDue(0, 3)).toEqual([]);
    expect(scheduler.drainDue(1, 3).map((task) => task.id)).toEqual([
      "alpha",
      "beta",
    ]);
    expect(scheduler.serialize()).toEqual({
      tasks: [{ id: "later", dueTick: 3, type: "later" }],
    });
  });
  it("reschedules tasks and reproduces serialized queue state", () => {
    const scheduler = new SimulationScheduler();
    scheduler.schedule({ id: "harvest", dueTick: 2, type: "economy" });
    scheduler.reschedule("harvest", 5);
    const restored = new SimulationScheduler(scheduler.serialize());
    expect(restored.drainDue(4, 1)).toEqual([]);
    expect(restored.drainDue(5, 1)).toEqual([
      { id: "harvest", dueTick: 5, type: "economy" },
    ]);
  });
  it("rejects an over-limit drain without losing due tasks", () => {
    const scheduler = new SimulationScheduler();
    scheduler.schedule({ id: "a", dueTick: 1, type: "tick" });
    scheduler.schedule({ id: "b", dueTick: 1, type: "tick" });
    expect(() => scheduler.drainDue(1, 1)).toThrow(ScheduledTaskLimitError);
    expect(scheduler.drainDue(1, 2).map((task) => task.id)).toEqual(["a", "b"]);
  });
  it("runs validators in registration order and retains every diagnostic", () => {
    const executed: string[] = [];
    const pipeline = new StateValidationPipeline<{ value: number }>();
    pipeline.register({
      id: "minimum",
      validate: (state) => {
        executed.push("minimum");
        return state.value < 1
          ? { valid: false, errors: ["value must be positive"] }
          : { valid: true, errors: [] };
      },
    });
    pipeline.register({
      id: "even",
      validate: (state) => {
        executed.push("even");
        return state.value % 2 !== 0
          ? { valid: false, errors: ["value must be even"] }
          : { valid: true, errors: [] };
      },
    });
    expect(pipeline.validate({ value: -3 })).toEqual({
      valid: false,
      errors: ["value must be positive", "value must be even"],
    });
    expect(executed).toEqual(["minimum", "even"]);
  });
  it("reports valid state without diagnostics", () => {
    const pipeline = new StateValidationPipeline<{ population: number }>();
    pipeline.register({
      id: "population",
      validate: (state) =>
        state.population >= 0
          ? { valid: true, errors: [] }
          : { valid: false, errors: ["population cannot be negative"] },
    });
    expect(pipeline.validate({ population: 1 })).toEqual({
      valid: true,
      errors: [],
    });
  });
  it("makes an invalid validator result deterministic", () => {
    const pipeline = new StateValidationPipeline<void>();
    pipeline.register({
      id: "silent",
      validate: () => ({ valid: false, errors: [] }),
    });
    expect(pipeline.validate()).toEqual({
      valid: false,
      errors: ["validator silent failed without diagnostics"],
    });
  });
  it("replays commands deterministically and validates final state", () => {
    const result = replayCommands(
      0,
      [
        { id: "c1", worldId: "w", type: "inc", payload: {} },
        { id: "c2", worldId: "w", type: "bad", payload: {} },
        { id: "c3", worldId: "w", type: "inc", payload: {} },
      ],
      (state, command) =>
        command.type === "inc"
          ? {
              accepted: true,
              state: state + 1,
              events: [`inc:${state + 1}`],
            }
          : {
              accepted: false,
              reason: "unsupported",
              state,
              events: [],
            },
      {
        validateFinalState: (state) => ({
          valid: state === 2,
          errors: state === 2 ? [] : ["unexpected final state"],
        }),
      },
    );
    expect(result).toEqual({
      initialState: 0,
      finalState: 2,
      acceptedCommandIds: ["c1", "c3"],
      rejectedCommands: [{ commandId: "c2", reason: "unsupported" }],
      events: ["inc:1", "inc:2"],
      validation: { valid: true, errors: [] },
    });
  });
});
