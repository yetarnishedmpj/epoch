export type WorldDate = Readonly<{ year: number; month: number }>;

export interface WorldEvent<TPayload = unknown> {
  readonly id: string;
  readonly worldId: string;
  readonly tick: number;
  readonly type: string;
  readonly payload: TPayload;
}

export interface WorldCommand<TPayload = unknown> {
  readonly id: string;
  readonly worldId: string;
  readonly type: string;
  readonly payload: TPayload;
}

export interface ScheduledTask {
  readonly id: string;
  readonly dueTick: number;
  readonly type: string;
}
export interface EngineDiagnostic {
  readonly code: string;
  readonly message: string;
}
export interface EngineResult {
  readonly commands: WorldCommand[];
  readonly events: WorldEvent[];
  readonly scheduledTasks: ScheduledTask[];
  readonly diagnostics?: EngineDiagnostic[];
}
export interface SimulationDelta {
  readonly ticks: number;
}
export interface ValidationResult {
  readonly valid: boolean;
  readonly errors: readonly string[];
}
export interface WorldReadModel {
  readonly revision: number;
}
export type RepositoryRegistry = Record<string, never>;
export interface RandomStreams {
  stream(name: string): { nextUint32(): number; nextFloat(): number };
}
export interface SimulationContext {
  readonly worldId: string;
  readonly tick: number;
  readonly date: WorldDate;
  readonly seed: number;
  readonly random: RandomStreams;
  readonly world: WorldReadModel;
  readonly repositories: RepositoryRegistry;
}
export interface SimulationEngine {
  readonly id: string;
  readonly version: string;
  initialize(context: SimulationContext): Promise<void>;
  update(
    context: SimulationContext,
    delta: SimulationDelta,
  ): Promise<EngineResult>;
  handleEvent(
    context: SimulationContext,
    event: WorldEvent,
  ): Promise<EngineResult>;
  validate(context: SimulationContext): ValidationResult;
}
