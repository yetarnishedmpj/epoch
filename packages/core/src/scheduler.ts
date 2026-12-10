import type { ScheduledTask } from "@epoch/contracts";

export interface SchedulerState {
  readonly tasks: readonly ScheduledTask[];
}

export class DuplicateScheduledTaskError extends Error {
  public constructor(taskId: string) {
    super(`scheduled task already exists: ${taskId}`);
    this.name = "DuplicateScheduledTaskError";
  }
}

export class MissingScheduledTaskError extends Error {
  public constructor(taskId: string) {
    super(`scheduled task does not exist: ${taskId}`);
    this.name = "MissingScheduledTaskError";
  }
}

export class ScheduledTaskLimitError extends Error {
  public constructor(limit: number, pending: number) {
    super(`scheduled task limit ${limit} exceeded by ${pending} due tasks`);
    this.name = "ScheduledTaskLimitError";
  }
}

function compareTasks(left: ScheduledTask, right: ScheduledTask): number {
  return left.dueTick - right.dueTick || left.id.localeCompare(right.id);
}

function validateTask(task: ScheduledTask): void {
  if (!task.id.trim()) throw new Error("scheduled task ID is required");
  if (!task.type.trim()) throw new Error("scheduled task type is required");
  if (!Number.isInteger(task.dueTick) || task.dueTick < 0)
    throw new Error("scheduled task due tick must be a non-negative integer");
}

export class SimulationScheduler {
  private readonly tasks = new Map<string, ScheduledTask>();

  public constructor(state: SchedulerState = { tasks: [] }) {
    for (const task of state.tasks) this.schedule(task);
  }

  public schedule(task: ScheduledTask): void {
    validateTask(task);
    if (this.tasks.has(task.id)) throw new DuplicateScheduledTaskError(task.id);
    this.tasks.set(task.id, { ...task });
  }

  public reschedule(taskId: string, dueTick: number): void {
    const existing = this.tasks.get(taskId);
    if (!existing) throw new MissingScheduledTaskError(taskId);
    const task = { ...existing, dueTick };
    validateTask(task);
    this.tasks.set(taskId, task);
  }

  public cancel(taskId: string): boolean {
    return this.tasks.delete(taskId);
  }

  public drainDue(tick: number, limit: number): readonly ScheduledTask[] {
    if (!Number.isInteger(tick) || tick < 0)
      throw new Error("tick must be a non-negative integer");
    if (!Number.isInteger(limit) || limit < 1)
      throw new Error("limit must be a positive integer");
    const due = [...this.tasks.values()]
      .filter((task) => task.dueTick <= tick)
      .sort(compareTasks);
    if (due.length > limit)
      throw new ScheduledTaskLimitError(limit, due.length);
    for (const task of due) this.tasks.delete(task.id);
    return due;
  }

  public serialize(): SchedulerState {
    return { tasks: [...this.tasks.values()].sort(compareTasks) };
  }
}
