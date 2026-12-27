import { animCurve, arg, sequence, SPRINGS, type Ctx } from "./swiftui";
import type { AnimCurve, ViewNode } from "./types";
import { Dbl, isNum, isT, keyOf, num, type EvArg, type V } from "./values";

export interface MotionHost {
  ctx: Ctx;
  live: boolean;
  now(): number;
  later(ms: number, run: () => void): () => void;
  wake(): void;
  frame(): void;
}

interface Runner {
  index: number;
  trigger: string | null;
  start: number;
  stop: (() => void) | null;
  seen: boolean;
}

interface Segment {
  kind: string;
  to: V;
  ms: number;
}

interface Track {
  path: string[];
  segments: Segment[];
}

const TRACK = Symbol("track");
const FRAME = Symbol("frame");

type Marked = ViewNode & { [TRACK]?: Track; [FRAME]?: Segment };

const KEYFRAMES = new Set(["LinearKeyframe", "SpringKeyframe", "CubicKeyframe", "MoveKeyframe"]);

export const isKeyframe = (name: string) => name === "KeyframeTrack" || KEYFRAMES.has(name);

export const curveMs = (c: AnimCurve): number => ((c.duration ?? (SPRINGS.has(c.kind) ? 0.5 : 0.35)) + (c.delay ?? 0)) * 1000;

export function keyframePart(name: string, args: EvArg[], trailing: V[], ctx: Ctx): ViewNode[] {
  const out: Marked = { id: "", type: name, props: {} };
  if (name === "KeyframeTrack") {
    const path = arg(args, null);
    const segments = ctx.build(trailing[0] ?? arg(args, "content")).flatMap((n) => (n as Marked)[FRAME] ?? []);
    out[TRACK] = { path: path !== undefined && isT(path, "keypath") ? path.path.filter((p) => !p.startsWith("@") && p !== "self") : [], segments };
  } else {
    const duration = arg(args, "duration");
    out[FRAME] = { kind: name, to: arg(args, null) ?? null, ms: name === "MoveKeyframe" ? 0 : duration === undefined || duration === null ? 500 : num(duration) * 1000 };
  }
  return [out];
}

function ease(kind: string, t: number): number {
  if (t >= 1) return 1;
  if (kind === "LinearKeyframe") return t;
  if (kind === "SpringKeyframe") return 1 - Math.exp(-6 * t) * (Math.cos(8 * t) + 0.75 * Math.sin(8 * t)) * (1 - t);
  return t * t * (3 - 2 * t);
}

function mix(a: V, b: V, t: number): V {
  if (t >= 1) return b;
  if (isNum(a) && isNum(b)) return new Dbl(num(a) + (num(b) - num(a)) * t);
  if (isT(a, "tuple") && isT(b, "tuple")) return { ...b, items: b.items.map((x, i) => mix(a.items[i] ?? x, x, t)) };
  if (isT(a, "rec") && isT(b, "rec")) return { ...b, fields: new Map([...b.fields].map(([k, x]) => [k, mix(a.fields.get(k) ?? x, x, t)])) };
  if (isT(a, "sym") && isT(b, "sym") && b.args?.length) {
    const from = a.name === b.name ? a.args : undefined;
    return { ...b, args: b.args.map((x, i) => ({ label: x.label, value: mix(from?.[i]?.value ?? new Dbl(0), x.value, t) })) };
  }
  return a;
}

function read(v: V, path: string[]): V {
  let at = v;
  for (const part of path) at = isT(at, "rec") ? (at.fields.get(part) ?? null) : isT(at, "tuple") ? (at.items[at.labels.indexOf(part)] ?? null) : null;
  return at;
}

function write(v: V, path: string[], x: V): V {
  if (!path.length) return x;
  const [head, ...rest] = path;
  if (isT(v, "rec")) return { ...v, fields: new Map(v.fields).set(head, write(v.fields.get(head) ?? null, rest, x)) };
  if (isT(v, "tuple")) return { ...v, items: v.items.map((item, i) => (v.labels[i] === head ? write(item, rest, x) : item)) };
  return v;
}

function sample(initial: V, tracks: Track[], at: number): V {
  let out = initial;
  for (const { path, segments } of tracks) {
    let from = read(initial, path);
    let left = at;
    for (const s of segments) {
      if (left < s.ms) {
        from = mix(from, s.to, ease(s.kind, left / s.ms));
        break;
      }
      left -= s.ms;
      from = s.to;
    }
    out = write(out, path, from);
  }
  return out;
}

export class Motions {
  private readonly runners = new Map<string, Runner>();

  begin() {
    for (const r of this.runners.values()) r.seen = false;
  }

  clear(prefix = "") {
    for (const [k, r] of this.runners) {
      if (!k.startsWith(prefix)) continue;
      r.stop?.();
      this.runners.delete(k);
    }
  }

  private runner(key: string, trigger: string | null): { r: Runner; fired: boolean } {
    const old = this.runners.get(key);
    if (old) {
      old.seen = true;
      const fired = old.trigger !== trigger;
      old.trigger = trigger;
      return { r: old, fired };
    }
    const r: Runner = { index: 0, trigger, start: -1, stop: null, seen: true };
    this.runners.set(key, r);
    return { r, fired: false };
  }

  phase(key: string, args: EvArg[], animation: V | undefined, h: MotionHost): { value: V; curve: AnimCurve | null } {
    const phases = sequence(arg(args, null) ?? null);
    const trigger = arg(args, "trigger");
    const { r, fired } = this.runner(key, trigger === undefined ? null : keyOf(trigger));
    const n = phases.length;
    const curveAt = (i: number) => (animation === undefined ? { kind: "default" } : animCurve(h.ctx.call(animation, [phases[i]])));
    if (r.index >= n) r.index = 0;
    const loops = trigger === undefined;
    const step = (wait: number) => {
      r.stop?.();
      r.stop = h.later(Math.max(16, wait), () => {
        r.stop = null;
        if (!r.seen) return;
        r.index = (r.index + 1) % n;
        h.wake();
        if (loops || r.index !== 0) {
          const curve = curveAt(r.index);
          step(curve ? curveMs(curve) : 0);
        }
      });
    };
    if (h.live && n > 1) {
      if (loops && !r.stop) step(40);
      else if (fired) {
        r.index = 1;
        const curve = curveAt(1);
        step(curve ? curveMs(curve) : 0);
      }
    }
    return { value: phases[r.index] ?? null, curve: n ? curveAt(r.index) : null };
  }

  keyframes(key: string, args: EvArg[], build: V | undefined, h: MotionHost): V {
    const initial = arg(args, "initialValue") ?? null;
    const trigger = arg(args, "trigger");
    const { r, fired } = this.runner(key, trigger === undefined ? null : keyOf(trigger));
    if (!h.live || build === undefined) return initial;
    const loops = trigger === undefined && arg(args, "repeating") !== false;
    if (fired || (trigger === undefined && r.start === -1)) r.start = h.now();
    if (r.start === -1) return initial;
    const nodes = h.ctx.build(build, [initial]) as Marked[];
    const loose = nodes.flatMap((n) => n[FRAME] ?? []);
    const tracks = [...nodes.flatMap((n) => n[TRACK] ?? []), ...(loose.length ? [{ path: [], segments: loose }] : [])];
    const total = Math.max(0, ...tracks.map((t) => t.segments.reduce((sum, s) => sum + s.ms, 0)));
    let at = r.start === -2 ? total : h.now() - r.start;
    if (loops && total > 0) at %= total;
    if (at >= total) r.start = -2;
    else h.frame();
    return sample(initial, tracks, at);
  }
}
