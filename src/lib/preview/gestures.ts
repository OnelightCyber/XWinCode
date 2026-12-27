import { point, size } from "./geometry";
import { Dbl, isT, num, type EvArg, type V } from "./values";

export type GestureKind = "drag" | "longPress" | "tap" | "magnify" | "rotate";

export interface GestureSample {
  phase: "began" | "changed" | "ended" | "cancelled";
  x: number;
  y: number;
  startX: number;
  startY: number;
  vx: number;
  vy: number;
  scale: number;
  angle: number;
}

interface GestureSpec {
  kind: GestureKind;
  legacy: boolean;
  min: number;
  duration: number;
  count: number;
  changed: V[];
  ended: V[];
  updating: { binding: V; fn: V }[];
  next: GestureSpec[];
}

export interface GesturePart {
  kind: GestureKind;
  min: number;
  duration: number;
  count: number;
  run: (sample: GestureSample) => void;
}

export interface GestureHost {
  call: (fn: V, args: V[]) => V;
  update: (fn: V, value: V, slot: { get: () => V; set: (v: V) => void }) => void;
}

const KINDS: Record<string, { kind: GestureKind; legacy?: boolean }> = {
  DragGesture: { kind: "drag" },
  LongPressGesture: { kind: "longPress" },
  TapGesture: { kind: "tap", legacy: true },
  SpatialTapGesture: { kind: "tap" },
  MagnifyGesture: { kind: "magnify" },
  MagnificationGesture: { kind: "magnify", legacy: true },
  RotateGesture: { kind: "rotate" },
  RotationGesture: { kind: "rotate", legacy: true },
};

const labeled = (args: EvArg[], label: string) => args.find((a) => a.label === label)?.value;
const plain = (args: EvArg[]) => args.find((a) => a.label === null)?.value;

function wrap(specs: GestureSpec[]): V {
  const edit = (change: (s: GestureSpec) => GestureSpec) => wrap(specs.map(change));
  return {
    t: "host",
    kind: "Gesture",
    data: specs,
    get: () => undefined,
    call: (name, args, trailing) => {
      const fn = trailing[0] ?? labeled(args, "perform") ?? labeled(args, "body") ?? plain(args);
      const other = labeled(args, "with") ?? labeled(args, "before") ?? plain(args);
      switch (name) {
        case "onChanged":
          return fn === undefined ? undefined : edit((s) => ({ ...s, changed: [...s.changed, fn] }));
        case "onEnded":
          return fn === undefined ? undefined : edit((s) => ({ ...s, ended: [...s.ended, fn] }));
        case "updating": {
          const binding = plain(args);
          const body = trailing[0] ?? labeled(args, "body");
          if (binding === undefined || body === undefined) return wrap(specs);
          return edit((s) => ({ ...s, updating: [...s.updating, { binding, fn: body }] }));
        }
        case "simultaneously":
        case "exclusively":
          return wrap([...specs, ...specsOf(other)]);
        case "sequenced":
          return wrap(specs.map((s) => ({ ...s, next: [...s.next, ...specsOf(other)] })));
        case "map":
        case "modifiers":
        case "targetedToAnyEntity":
          return wrap(specs);
      }
      return undefined;
    },
  };
}

function specsOf(v: V | undefined): GestureSpec[] {
  if (v === undefined || v === null || !isT(v, "host") || v.kind !== "Gesture") return [];
  return v.data as GestureSpec[];
}

export function makeGesture(name: string, args: EvArg[]): V | undefined {
  if (name === "SimultaneousGesture" || name === "ExclusiveGesture") return wrap(args.flatMap((a) => specsOf(a.value)));
  if (name === "SequenceGesture") {
    const [head, ...rest] = args.map((a) => specsOf(a.value));
    return wrap((head ?? []).map((s) => ({ ...s, next: [...s.next, ...rest.flat()] })));
  }
  const known = KINDS[name];
  if (!known) return undefined;
  const count = labeled(args, "count");
  const duration = labeled(args, "minimumDuration");
  const distance = labeled(args, "minimumDistance");
  return wrap([
    {
      kind: known.kind,
      legacy: !!known.legacy,
      min: distance === undefined ? 10 : Math.max(0, num(distance)),
      duration: duration === undefined ? 0.5 : Math.max(0, num(duration)),
      count: count === undefined ? 1 : Math.max(1, num(count)),
      changed: [],
      ended: [],
      updating: [],
      next: [],
    },
  ]);
}

function valueOf(spec: GestureSpec, s: GestureSample): V {
  const angle: V = { t: "sym", name: "degrees", args: [{ label: null, value: new Dbl(s.angle) }] };
  const velocity = size(s.vx, s.vy);
  switch (spec.kind) {
    case "drag":
      return {
        t: "tuple",
        items: [
          point(s.x, s.y),
          point(s.startX, s.startY),
          size(s.x - s.startX, s.y - s.startY),
          size(s.x - s.startX + s.vx * 0.25, s.y - s.startY + s.vy * 0.25),
          point(s.x + s.vx * 0.25, s.y + s.vy * 0.25),
          velocity,
          { t: "date", ms: Date.now() },
        ],
        labels: ["location", "startLocation", "translation", "predictedEndTranslation", "predictedEndLocation", "velocity", "time"],
      };
    case "magnify":
      if (spec.legacy) return new Dbl(s.scale);
      return { t: "tuple", items: [new Dbl(s.scale), new Dbl(0), point(s.startX, s.startY)], labels: ["magnification", "velocity", "startLocation"] };
    case "rotate":
      if (spec.legacy) return angle;
      return { t: "tuple", items: [angle, point(s.startX, s.startY)], labels: ["rotation", "startLocation"] };
    case "tap":
      return spec.legacy ? { t: "tuple", items: [], labels: [] } : { t: "tuple", items: [point(s.x, s.y)], labels: ["location"] };
    default:
      return true;
  }
}

const resting = new WeakMap<object, V>();

function part(spec: GestureSpec, host: GestureHost): GesturePart {
  const press = spec.kind === "longPress";
  return {
    kind: spec.kind,
    min: spec.min,
    duration: spec.duration,
    count: spec.count,
    run: (sample) => {
      const value = valueOf(spec, sample);
      const done = sample.phase === "ended" || sample.phase === "cancelled";
      for (const u of spec.updating) {
        if (!isT(u.binding, "binding")) continue;
        const slot = u.binding;
        const key = (isT(u.fn, "closure") ? u.fn.fn : u.fn) as object;
        if (!resting.has(key)) resting.set(key, slot.get());
        if (done) {
          slot.set(resting.get(key) ?? null);
          resting.delete(key);
        } else host.update(u.fn, value, slot);
      }
      if (press ? sample.phase === "began" : !done) for (const fn of spec.changed) host.call(fn, [value]);
      if (press ? sample.phase === "changed" : sample.phase === "ended") for (const fn of spec.ended) host.call(fn, [value]);
    },
  };
}

export function gestureParts(v: V | undefined, host: GestureHost): GesturePart[] {
  const out: GesturePart[] = [];
  for (const spec of specsOf(v)) {
    out.push(part(spec, host));
    for (const next of spec.next) out.push(part(next, host));
  }
  return out;
}

export function pressPart(duration: number, run: () => void, pressing?: (on: boolean) => void): GesturePart {
  return {
    kind: "longPress",
    min: 10,
    duration,
    count: 1,
    run: (sample) => {
      if (sample.phase === "began") pressing?.(true);
      else if (sample.phase === "changed") run();
      else pressing?.(false);
    },
  };
}
