import { Thrown } from "./coding";
import { isT, type V } from "./values";

export interface LoadRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | null;
  timeout: number;
}

export interface LoadReply {
  status: number;
  url: string;
  headers: Record<string, string>;
  body: string;
}

export interface PreviewHost {
  later(ms: number, run: () => void): () => void;
  load(request: LoadRequest): Promise<LoadReply | { error: string }>;
  file(name: string): Promise<string | null>;
  picture(url: string): Promise<boolean>;
  now?(): number;
}

export interface Settled {
  value?: V;
  error?: V;
}

export interface Need {
  sig: string;
  start: (done: (r: Settled) => void) => () => void;
}

export class Pause extends Error {
  constructor(readonly need: Need) {
    super("waiting");
  }
}

export interface Job {
  key: string;
  run: () => V;
  log: ({ sig: string } & Settled)[];
  at: number;
  floor: number;
  state: "run" | "wait" | "done";
  stop: (() => void) | null;
  result: Settled | null;
  waiters: (() => void)[];
  made: { value: V; next: number }[];
  madeAt: number;
}

const LOG_LIMIT = 4000;

export class Tasks {
  host: PreviewHost | null = null;
  current: Job | null = null;
  private readonly live = new Set<Job>();
  private era = 0;

  constructor(
    private readonly execute: (job: Job) => Settled | Need,
    private readonly wake: () => void,
  ) {}

  get replaying(): boolean {
    return this.current !== null && this.current.at < this.current.log.length;
  }

  frozen(uid?: number): boolean {
    return this.replaying && (uid === undefined || uid < this.current!.floor);
  }

  start(run: () => V, key = ""): Job {
    const job: Job = { key, run, log: [], at: 0, floor: 0, state: "run", stop: null, result: null, waiters: [], made: [], madeAt: 0 };
    this.drive(job);
    return job;
  }

  private drive(job: Job) {
    const outer = this.current;
    this.current = job;
    job.at = 0;
    job.madeAt = 0;
    job.state = "run";
    let out: Settled | Need;
    try {
      out = this.execute(job);
    } finally {
      this.current = outer;
    }
    if (!("start" in out)) return this.settle(job, out);
    const { sig, start } = out;
    if (job.log.length >= LOG_LIMIT) return this.settle(job, { value: null });
    job.state = "wait";
    this.live.add(job);
    const era = this.era;
    job.stop = start((r) => {
      if (era !== this.era || job.state !== "wait") return;
      job.stop = null;
      job.log.push({ sig, ...r });
      this.drive(job);
      this.wake();
    });
  }

  private settle(job: Job, r: Settled) {
    job.state = "done";
    job.result = r;
    this.live.delete(job);
    for (const w of job.waiters.splice(0)) w();
  }

  recall(sig: string): ({ sig: string } & Settled) | undefined {
    const job = this.current;
    if (!job) return undefined;
    for (let i = job.at; i < job.log.length; i++) {
      if (job.log[i].sig !== sig) continue;
      job.at = i + 1;
      return job.log[i];
    }
    job.at = job.log.length;
    return undefined;
  }

  remake(name: string): V {
    const job = this.current;
    if (!job || job.madeAt >= job.made.length) return null;
    const { value, next } = job.made[job.madeAt];
    if (value !== null && this.replaying && isT(value, "obj") && value.type.name === name) {
      job.madeAt = next;
      return value;
    }
    job.made.length = job.madeAt;
    return null;
  }

  making(): (value: V) => void {
    const job = this.current;
    if (!job) return () => undefined;
    const entry = { value: null as V, next: 0 };
    job.made.push(entry);
    job.madeAt = job.made.length;
    return (value) => {
      entry.value = value;
      entry.next = job.madeAt;
    };
  }

  pass(sig: string) {
    const job = this.current;
    if (job && job.log[job.at]?.sig === sig) job.at++;
  }

  record(sig: string, value: V) {
    const job = this.current;
    if (!job) return;
    job.log.push({ sig, value });
    job.at = job.log.length;
  }

  wait(sig: string, start: Need["start"]): V {
    const hit = this.recall(sig);
    if (!hit) throw new Pause({ sig, start });
    if (hit.error !== undefined) throw new Thrown(hit.error);
    return hit.value ?? null;
  }

  join(job: Job, sig: string): V {
    if (job.state === "done") {
      if (job.result?.error !== undefined) throw new Thrown(job.result.error);
      return job.result?.value ?? null;
    }
    return this.wait(sig, (done) => {
      job.waiters.push(() => done(job.result ?? { value: null }));
      return () => undefined;
    });
  }

  cancel(job: Job) {
    if (job.state !== "wait") return;
    job.stop?.();
    job.stop = null;
    this.settle(job, { value: null });
  }

  cancelUnder(prefix: string) {
    for (const job of [...this.live]) if (job.key && job.key.startsWith(prefix)) this.cancel(job);
  }

  waiting(): string[] {
    return [...this.live].map((j) => j.key).filter((k) => k !== "");
  }

  halt() {
    this.era++;
    for (const job of this.live) {
      job.stop?.();
      job.stop = null;
      job.state = "done";
    }
    this.live.clear();
  }

  later(ms: number, run: () => void): () => void {
    if (!this.host) return () => undefined;
    const era = this.era;
    return this.host.later(ms, () => {
      if (era !== this.era) return;
      run();
    });
  }
}
