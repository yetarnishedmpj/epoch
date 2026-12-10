import type { RandomStreams as RandomStreamsContract } from "@epoch/contracts";

export interface RandomState {
  readonly seed: number;
  readonly streams: Readonly<Record<string, number>>;
}

function hash(value: string): number {
  let result = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    result ^= value.charCodeAt(index);
    result = Math.imul(result, 16777619);
  }
  return result >>> 0;
}

export class RandomStream {
  public constructor(private state: number) {}
  public nextUint32(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  }
  public nextFloat(): number {
    return this.nextUint32() / 0x1_0000_0000;
  }
  public serialize(): number {
    return this.state;
  }
}

export class RandomStreams implements RandomStreamsContract {
  private readonly streams = new Map<string, RandomStream>();
  public constructor(
    private readonly seed: number,
    state: Readonly<Record<string, number>> = {},
  ) {
    for (const [name, value] of Object.entries(state))
      this.streams.set(name, new RandomStream(value));
  }
  public stream(name: string): RandomStream {
    let stream = this.streams.get(name);
    if (!stream) {
      stream = new RandomStream(hash(`${this.seed}:${name}`));
      this.streams.set(name, stream);
    }
    return stream;
  }
  public serialize(): RandomState {
    return {
      seed: this.seed,
      streams: Object.fromEntries(
        [...this.streams].map(([name, stream]) => [name, stream.serialize()]),
      ),
    };
  }
  public static restore(state: RandomState): RandomStreams {
    return new RandomStreams(state.seed, state.streams);
  }
}
