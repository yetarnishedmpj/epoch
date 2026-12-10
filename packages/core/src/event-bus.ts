import type { WorldEvent } from "@epoch/contracts";
export class EventBus {
  private readonly pending: WorldEvent[] = [];
  public publish(event: WorldEvent): void {
    this.pending.push(event);
  }
  public drain(limit: number): WorldEvent[] {
    if (!Number.isInteger(limit) || limit < 1)
      throw new Error("limit must be positive");
    if (this.pending.length > limit)
      throw new Error(`event processing limit ${limit} exceeded`);
    return this.pending.splice(0);
  }
  public get size(): number {
    return this.pending.length;
  }
}
