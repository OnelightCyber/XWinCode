import { Thrown } from "./coding";
import { arg } from "./swiftui";
import { isT, num, type EvArg, type V } from "./values";

type Emit = (value: V) => void;
type End = (error: V) => void;
export type Source = (emit: Emit, end: End) => () => void;

export interface CombineHost {
  call(fn: V, values: V[]): V;
  equal(a: V, b: V): boolean;
  truthy(v: V): boolean;
  millis(v: V | undefined): number;
  later(ms: number, run: () => void): () => void;
  decode(decoder: V, type: V, data: V): V;
  write(target: V, path: V, value: V): void;
  frozen(): boolean;
  live(): boolean;
}

const SAME = new Set(["receive", "subscribe", "eraseToAnyPublisher", "share", "print", "handleEvents", "setFailureType", "mapError", "multicast", "autoconnect", "retry", "timeout", "breakpoint", "makeConnectable", "buffer"]);
const nothing = () => undefined;

export function sourceOf(v: V | undefined): Source | null {
  return v !== undefined && isT(v, "host") && (v.kind === "Publisher" || v.kind === "Subject") ? (v.data as { source: Source }).source : null;
}

export function cancellable(stop: () => void): V {
  return { t: "host", kind: "AnyCancellable", get: nothing, call: (name) => (name === "cancel" ? (stop(), null) : name === "store" ? null : undefined) };
}

function safely(end: End, run: () => void) {
  try {
    run();
  } catch (e) {
    if (!(e instanceof Thrown)) throw e;
    end(e.value);
  }
}

export function publisher(source: Source, host: CombineHost): V {
  const next = (made: Source) => publisher(made, host);
  const each = (step: (value: V, emit: Emit, end: End) => void): V => next((emit, end) => source((v) => safely(end, () => step(v, emit, end)), end));
  const call = (name: string, args: EvArg[], trailing: V[]): V | undefined => {
    const fn = trailing[0] ?? arg(args, null) ?? null;
    if (SAME.has(name)) return next(source);
    switch (name) {
      case "map":
      case "tryMap":
        return each((v, emit) => emit(host.call(fn, [v])));
      case "compactMap":
      case "tryCompactMap":
        return each((v, emit) => {
          const made = host.call(fn, [v]);
          if (made !== null) emit(made);
        });
      case "filter":
        return each((v, emit) => {
          if (host.truthy(host.call(fn, [v]))) emit(v);
        });
      case "replaceNil":
        return each((v, emit) => emit(v ?? arg(args, "with") ?? null));
      case "decode":
        return each((v, emit) => emit(host.decode(arg(args, "decoder") ?? null, arg(args, "type") ?? null, v)));
      case "removeDuplicates":
        return next((emit, end) => {
          let last: V | undefined;
          return source((v) => {
            if (last !== undefined && host.equal(last, v)) return;
            last = v;
            emit(v);
          }, end);
        });
      case "dropFirst":
        return next((emit, end) => {
          let left = num(arg(args, null) ?? 1);
          return source((v) => (left > 0 ? void left-- : emit(v)), end);
        });
      case "first":
      case "prefix":
        return next((emit, end) => {
          let left = name === "first" ? 1 : num(arg(args, null) ?? 1);
          return source((v) => {
            if (left <= 0 || (name === "first" && fn !== null && !host.truthy(host.call(fn, [v])))) return;
            left--;
            emit(v);
          }, end);
        });
      case "scan":
        return next((emit, end) => {
          let total = arg(args, null) ?? null;
          return source((v) => safely(end, () => emit((total = host.call(trailing[0] ?? arg(args, null, 1) ?? null, [total, v])))), end);
        });
      case "debounce":
      case "throttle":
      case "delay":
        return next((emit, end) => {
          const ms = host.millis(arg(args, "for"));
          let stop = nothing as () => void;
          const off = source((v) => {
            if (!host.live()) return emit(v);
            if (name !== "delay") stop();
            stop = host.later(ms, () => emit(v));
          }, end);
          return () => (stop(), off());
        });
      case "replaceError":
        return next((emit) =>
          source(emit, (error) => {
            if (error !== null) emit(arg(args, "with") ?? null);
          }),
        );
      case "catch":
        return next((emit, end) => source(emit, (error) => (error === null ? end(null) : void sourceOf(host.call(fn, [error]))?.(emit, end))));
      case "flatMap":
        return each((v, emit, end) => void sourceOf(host.call(fn, [v]))?.(emit, end));
      case "switchToLatest":
        return next((emit, end) => {
          let stop = nothing as () => void;
          return source((v) => {
            stop();
            stop = sourceOf(v)?.(emit, end) ?? nothing;
          }, end);
        });
      case "merge":
        return next((emit, end) => {
          const stops = [source, ...args.map((a) => sourceOf(a.value))].map((s) => s?.(emit, end));
          return () => stops.forEach((s) => s?.());
        });
      case "combineLatest":
      case "zip": {
        const parts = [source, ...args.map((a) => sourceOf(a.value)).filter((s): s is Source => !!s)];
        const join = trailing[0] ?? null;
        return next((emit, end) => {
          const seen: V[][] = parts.map(() => []);
          const stops = parts.map((s, i) =>
            s((v) => {
              if (name === "zip") seen[i].push(v);
              else seen[i] = [v];
              if (seen.some((x) => !x.length)) return;
              const values = seen.map((x) => (name === "zip" ? x.shift()! : x[0]));
              safely(end, () => emit(join ? host.call(join, values) : { t: "tuple", items: values, labels: values.map(() => null) }));
            }, end),
          );
          return () => stops.forEach((s) => s());
        });
      }
      case "sink": {
        if (host.frozen()) return cancellable(nothing);
        const done = arg(args, "receiveCompletion") ?? (trailing.length > 1 ? trailing[0] : null);
        const got = arg(args, "receiveValue") ?? trailing[trailing.length - 1] ?? null;
        let open = true;
        const stop = source(
          (v) => {
            if (open && got !== null) host.call(got, [v]);
          },
          (error) => {
            if (open && done !== null && done !== got) host.call(done, [error === null ? { t: "sym", name: "finished" } : { t: "sym", name: "failure", args: [{ label: null, value: error }] }]);
          },
        );
        return cancellable(() => {
          open = false;
          stop();
        });
      }
      case "assign": {
        if (host.frozen()) return cancellable(nothing);
        const to = arg(args, "to") ?? null;
        const target = arg(args, "on") ?? null;
        return cancellable(source((v) => host.write(target ?? to, target === null ? null : to, v), nothing));
      }
    }
    return undefined;
  };
  return { t: "host", kind: "Publisher", data: { source }, get: nothing, call };
}

export function subject(initial: V | undefined, host: CombineHost): V {
  let value = initial;
  const heard = new Set<Emit>();
  const ends = new Set<End>();
  const source: Source = (emit, end) => {
    heard.add(emit);
    ends.add(end);
    if (value !== undefined) emit(value);
    return () => {
      heard.delete(emit);
      ends.delete(end);
    };
  };
  const inner = publisher(source, host);
  const send = (v: V) => {
    if (host.frozen()) return;
    if (value !== undefined) value = v;
    for (const emit of [...heard]) emit(v);
  };
  return {
    t: "host",
    kind: "Subject",
    data: { source },
    get: (name) => (name === "value" ? (value ?? null) : undefined),
    call: (name, args, trailing) => {
      if (name === "set:value") return send(args[0]?.value ?? null), null;
      if (name !== "send") return isT(inner, "host") ? inner.call(name, args, trailing) : undefined;
      if (args[0]?.label === "completion") for (const end of [...ends]) end(null);
      else send(args[0]?.value ?? { t: "tuple", items: [], labels: [] });
      return null;
    },
  };
}
