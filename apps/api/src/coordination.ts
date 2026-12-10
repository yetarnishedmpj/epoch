import { createClient } from "redis";

export interface TransientCoordination {
  markPresent(worldId: string, playerId: string): Promise<readonly string[]>;
  removePresent(worldId: string, playerId: string): Promise<readonly string[]>;
  listPresent(worldId: string): Promise<readonly string[]>;
  ping(): Promise<boolean>;
  close(): Promise<void>;
}

export class InMemoryTransientCoordination implements TransientCoordination {
  private readonly rooms = new Map<string, Set<string>>();

  public async markPresent(
    worldId: string,
    playerId: string,
  ): Promise<readonly string[]> {
    let set = this.rooms.get(worldId);
    if (!set) {
      set = new Set();
      this.rooms.set(worldId, set);
    }
    set.add(playerId);
    return [...set].sort();
  }

  public async removePresent(
    worldId: string,
    playerId: string,
  ): Promise<readonly string[]> {
    const set = this.rooms.get(worldId);
    if (!set) return [];
    set.delete(playerId);
    return [...set].sort();
  }

  public async listPresent(worldId: string): Promise<readonly string[]> {
    const set = this.rooms.get(worldId);
    return set ? [...set].sort() : [];
  }

  public async ping(): Promise<boolean> {
    return true;
  }

  public async close(): Promise<void> {
    this.rooms.clear();
  }
}

export class RedisTransientCoordination implements TransientCoordination {
  private readonly client: ReturnType<typeof createClient>;
  private connected = false;
  private closed = false;

  public constructor(url: string) {
    this.client = createClient({ url });
  }

  private async ensureConnected(): Promise<boolean> {
    if (this.closed) return false;
    if (!this.connected) {
      await this.client.connect();
      this.connected = true;
    }
    return !this.closed;
  }

  private key(worldId: string): string {
    return `epoch:presence:${worldId}`;
  }

  public async markPresent(
    worldId: string,
    playerId: string,
  ): Promise<readonly string[]> {
    if (!(await this.ensureConnected())) return [];
    const key = this.key(worldId);
    await this.client.sAdd(key, playerId);
    await this.client.expire(key, 300);
    const members = await this.client.sMembers(key);
    return [...members].sort();
  }

  public async removePresent(
    worldId: string,
    playerId: string,
  ): Promise<readonly string[]> {
    if (!(await this.ensureConnected())) return [];
    const key = this.key(worldId);
    await this.client.sRem(key, playerId);
    const members = await this.client.sMembers(key);
    return [...members].sort();
  }

  public async listPresent(worldId: string): Promise<readonly string[]> {
    if (!(await this.ensureConnected())) return [];
    const members = await this.client.sMembers(this.key(worldId));
    return [...members].sort();
  }

  public async ping(): Promise<boolean> {
    try {
      if (!(await this.ensureConnected())) return false;
      const pong = await this.client.ping();
      return pong === "PONG";
    } catch {
      return false;
    }
  }

  public async close(): Promise<void> {
    this.closed = true;
    if (this.connected) {
      this.connected = false;
      await this.client.quit();
    }
  }
}
