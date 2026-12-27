import type { Method, Property, TypeDecl } from "./parser";
import { Dbl, describe, isNum, isT, keyOf, num, type EvArg, type V } from "./values";

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export class Thrown extends Error {
  constructor(readonly value: V) {
    super(`Uncaught error: ${describe(value) || "Error"}`);
  }
}

const MESSAGES: Record<string, string> = {
  notConnectedToInternet: "The Internet connection appears to be offline.",
  timedOut: "The request timed out.",
  badURL: "unsupported URL",
  cannotFindHost: "A server with the specified hostname could not be found.",
  cannotConnectToHost: "Could not connect to the server.",
  dataLengthExceedsMaximum: "The response is too large for the preview.",
  cancelled: "cancelled",
};

export function errorValue(kind: string, code: string, detail?: string): V {
  const message = kind === "DecodingError" ? "The data couldn\u2019t be read because it isn\u2019t in the correct format." : (MESSAGES[code] ?? "The operation couldn\u2019t be completed.");
  return {
    t: "host",
    kind,
    data: { code, detail },
    get: (name) => {
      if (name === "localizedDescription") return message;
      if (name === "code") return { t: "sym", name: code };
      if (name === "debugDescription" || name === "failureReason") return detail ?? message;
      return undefined;
    },
    call: () => undefined,
  };
}

export interface Blob {
  bytes?: Uint8Array;
  text?: string;
  src?: string;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: false });

export function blobText(b: Blob): string {
  return (b.text ??= b.bytes ? decoder.decode(b.bytes) : "");
}

export function blobBytes(b: Blob): Uint8Array {
  return (b.bytes ??= encoder.encode(b.text ?? ""));
}

export function base64Of(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
}

export function bytesOf(base64: string): Uint8Array {
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export function dataValue(blob: Blob): V {
  return {
    t: "host",
    kind: "Data",
    data: blob,
    key: () => blob.src ?? `${blobBytes(blob).length}:${blobText(blob).slice(0, 400)}`,
    get: (name) => {
      if (name === "count") return blobBytes(blob).length || (blob.src ? 1 : 0);
      if (name === "isEmpty") return !blob.src && blobBytes(blob).length === 0;
      if (name === "description") return `${blobBytes(blob).length} bytes`;
      return undefined;
    },
    call: (name, args) => {
      if (name === "base64EncodedString") return base64Of(blobBytes(blob));
      if (name !== "append") return undefined;
      const more = blobOf(args[0]?.value ?? null);
      if (!more) return null;
      const a = blobBytes(blob);
      const b = blobBytes(more);
      const joined = new Uint8Array(a.length + b.length);
      joined.set(a);
      joined.set(b, a.length);
      blob.bytes = joined;
      blob.text = undefined;
      return null;
    },
  };
}

export function blobOf(v: V): Blob | null {
  return isT(v, "host") && v.kind === "Data" ? (v.data as Blob) : null;
}

export function typeNameOf(v: V | undefined): string {
  if (v === undefined || v === null) return "";
  if (isT(v, "type")) return v.name;
  if (Array.isArray(v)) return `[${typeNameOf(v[0])}]`;
  if (isT(v, "dict")) {
    const [pair] = [...v.m.values()];
    return pair ? `[${typeNameOf(pair[0])}:${typeNameOf(pair[1])}]` : "";
  }
  return "";
}

export function unify(pattern: string, actual: string, names: string[], into: Map<string, string>) {
  const p = pattern.replace(/\s/g, "");
  const a = actual.replace(/\s/g, "");
  if (names.includes(p)) {
    if (a) into.set(p, a);
    return;
  }
  const name = names.find((n) => new RegExp(`\\b${n}\\b`).test(p));
  if (!name) return;
  const [head, tail] = p.split(new RegExp(`\\b${name}\\b`));
  if (a.startsWith(head) && a.endsWith(tail) && a.length > head.length + tail.length) into.set(name, a.slice(head.length, a.length - tail.length));
}

export interface CodingHost {
  decl(name: string): TypeDecl | undefined;
  inner(owner: string, name: string): TypeDecl | undefined;
  stored(decl: TypeDecl): Property[];
  raw(decl: TypeDecl, name: string): V;
  build(decl: TypeDecl, fields: Map<string, V>): V;
  custom(decl: TypeDecl): Method | undefined;
  construct(decl: TypeDecl, args: EvArg[]): V;
  initial(p: Property, decl: TypeDecl): V | undefined;
  encoder(decl: TypeDecl): Method | undefined;
  encode(v: V, method: Method, into: V): void;
  call(fn: V, args: V[]): V;
  warn(message: string): void;
}

export interface CodingOptions {
  snake: boolean;
  dates: string;
  dateFn?: V;
  pretty: boolean;
  sorted: boolean;
}

const INTEGER = /^(U?Int(8|16|32|64)?)$/;
const FLOAT = /^(Double|CGFloat|Float|Float\d+|TimeInterval|Decimal|NSNumber)$/;
const TEXT = /^(String|Substring|URL|UUID|LocalizedStringKey|Character)$/;

function camel(key: string): string {
  const lead = /^_*/.exec(key)![0];
  return lead + key.slice(lead.length).replace(/_+([a-z0-9])/gi, (_, c: string) => c.toUpperCase());
}

function snakeOf(key: string): string {
  return key.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
}

function splitTop(s: string, sep: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < s.length; i++) {
    if ("[<(".includes(s[i])) depth++;
    else if ("]>)".includes(s[i])) depth--;
    else if (s[i] === sep && depth === 0) {
      out.push(s.slice(from, i));
      from = i + 1;
    }
  }
  out.push(s.slice(from));
  return out;
}

export function plainValue(j: Json | undefined): V {
  if (j === null || j === undefined) return null;
  if (typeof j === "number") return Number.isInteger(j) ? j : new Dbl(j);
  if (typeof j !== "object") return j;
  if (Array.isArray(j)) return j.map(plainValue);
  return { t: "dict", m: new Map(Object.entries(j).map(([k, v]) => [keyOf(k), [k, plainValue(v)] as [V, V]])) };
}

function kindOf(j: Json | undefined): string {
  if (j === undefined) return "nothing";
  if (j === null) return "null";
  if (Array.isArray(j)) return "an array";
  return typeof j === "object" ? "a dictionary" : typeof j === "boolean" ? "a Bool" : typeof j === "number" ? "a number" : "a string";
}

export class Coder {
  constructor(
    private readonly host: CodingHost,
    private readonly options: CodingOptions,
  ) {}

  private fail(path: string, code: string, detail: string): never {
    const full = path ? `${detail} at ${path}` : detail;
    this.host.warn(`JSON: ${full}`);
    throw new Thrown(errorValue("DecodingError", code, full));
  }

  private mismatch(path: string, type: string, j: Json | undefined): never {
    return this.fail(path, j === undefined ? "keyNotFound" : j === null ? "valueNotFound" : "typeMismatch", `expected ${type} but found ${kindOf(j)}`);
  }

  decode(type: string, j: Json | undefined, path = ""): V {
    const t = type.replace(/\s/g, "").replace(/!$/, "?");
    if (t.endsWith("?") || /^Optional<.*>$/.test(t)) return j === null || j === undefined ? null : this.decode(t.endsWith("?") ? t.slice(0, -1) : t.slice(9, -1), j, path);
    const generic = /^(Array|Set|ContiguousArray|Dictionary)<(.*)>$/.exec(t);
    const inside = generic ? generic[2] : t.startsWith("[") && t.endsWith("]") ? t.slice(1, -1) : null;
    if (inside !== null) {
      const pair = splitTop(inside, generic ? "," : ":");
      if (pair.length === 2) {
        if (j === null || j === undefined || typeof j !== "object" || Array.isArray(j)) return this.mismatch(path, "a dictionary", j);
        const m = new Map<string, [V, V]>();
        for (const [k, v] of Object.entries(j)) {
          const key: V = INTEGER.test(pair[0]) ? Number(k) : k;
          m.set(keyOf(key), [key, this.decode(pair[1], v, `${path}.${k}`)]);
        }
        return { t: "dict", m };
      }
      if (!Array.isArray(j)) return this.mismatch(path, "an array", j);
      return j.map((x, i) => this.decode(inside, x, `${path}[${i}]`));
    }
    if (TEXT.test(t)) return typeof j === "string" ? j : this.mismatch(path, t, j);
    if (INTEGER.test(t)) return typeof j === "number" && Number.isInteger(j) ? j : this.mismatch(path, t, j);
    if (FLOAT.test(t)) return typeof j === "number" ? new Dbl(j) : this.mismatch(path, t, j);
    if (t === "Bool") return typeof j === "boolean" ? j : this.mismatch(path, t, j);
    if (t === "Date") return this.date(j, path);
    if (t === "Data") return typeof j === "string" ? dataValue({ bytes: bytesOf(j) }) : this.mismatch(path, t, j);
    const name = t.split(".").pop()!.replace(/<.*$/, "");
    const decl = this.host.decl(name);
    if (!decl) return plainValue(j);
    if (this.host.custom(decl)) return this.host.construct(decl, [{ label: "from", value: this.decoderFor(decl, j, path) }]);
    if (decl.kind === "enum") {
      const hit = decl.cases.find((c) => {
        const raw = this.host.raw(decl, c.name);
        return isNum(raw) ? num(raw) === j : raw === j;
      });
      if (!hit) return this.fail(path, "dataCorrupted", `${decl.name} has no case for ${JSON.stringify(j) ?? "nothing"}`);
      return { t: "sym", name: hit.name, type: decl.name };
    }
    if (j === null || j === undefined || typeof j !== "object" || Array.isArray(j)) return this.mismatch(path, decl.name, j);
    const keys = this.keysOf(decl);
    const fields = new Map<string, V>();
    for (const p of this.host.stored(decl)) {
      if ((keys && !keys.has(p.name)) || (!p.mutable && p.init)) {
        fields.set(p.name, this.host.initial(p, decl) ?? null);
        continue;
      }
      const value = this.pick(j, keys?.get(p.name) ?? p.name);
      fields.set(p.name, this.decode(p.type ?? "", value, path ? `${path}.${p.name}` : p.name));
    }
    return this.host.build(decl, fields);
  }

  private keysOf(decl: TypeDecl): Map<string, string> | null {
    const keys = this.host.inner(decl.name, "CodingKeys");
    if (!keys || keys.kind !== "enum") return null;
    return new Map(keys.cases.map((c) => [c.name, describe(this.host.raw(keys, c.name))]));
  }

  private pick(j: { [key: string]: Json }, key: string): Json | undefined {
    if (Object.prototype.hasOwnProperty.call(j, key)) return j[key];
    if (!this.options.snake) return undefined;
    const hit = Object.keys(j).find((k) => camel(k) === key);
    return hit === undefined ? undefined : j[hit];
  }

  private date(j: Json | undefined, path: string): V {
    const how = this.options.dates;
    if (how === "custom" && this.options.dateFn !== undefined) return this.host.call(this.options.dateFn, [this.single(j, path)]);
    if (typeof j === "number") return { t: "date", ms: how === "secondsSince1970" ? j * 1000 : how === "millisecondsSince1970" ? j : (j + 978307200) * 1000 };
    if (typeof j === "string" && (how === "iso8601" || how === "formatted")) {
      const ms = Date.parse(j);
      if (Number.isFinite(ms)) return { t: "date", ms };
    }
    return this.mismatch(path, how === "iso8601" ? "an ISO 8601 date" : "a date", j);
  }

  private keyName(owner: TypeDecl | null, key: V): string {
    if (typeof key === "string") return key;
    if (!isT(key, "sym")) return describe(key);
    const own = (owner ? this.keysOf(owner) : null)?.get(key.name);
    if (own !== undefined) return own;
    const decl = key.type ? this.host.decl(key.type) : undefined;
    return decl ? describe(this.host.raw(decl, key.name)) : key.name;
  }

  private single(j: Json | undefined, path: string): V {
    const box: V = {
      t: "host",
      kind: "SingleValueDecodingContainer",
      get: () => undefined,
      call: (name, args) => (name === "decode" ? this.decode(typeNameOf(args[0]?.value) || "String", j, path) : name === "decodeNil" ? j === null || j === undefined : undefined),
    };
    return { t: "host", kind: "Decoder", get: () => undefined, call: (name) => (name === "singleValueContainer" ? box : undefined) };
  }

  private keyed(owner: TypeDecl, j: Json | undefined, path: string, keys: string): V {
    if (j === null || j === undefined || typeof j !== "object" || Array.isArray(j)) return this.mismatch(path, "a dictionary", j);
    const names = keys ? (this.host.inner(owner.name, keys) ?? this.host.decl(keys)) : undefined;
    const nameOf = (key: V) => (isT(key, "sym") && names?.cases.some((c) => c.name === key.name) ? describe(this.host.raw(names, key.name)) : this.keyName(owner, key));
    return {
      t: "host",
      kind: "KeyedDecodingContainer",
      get: (name) => (name === "allKeys" ? Object.keys(j) : undefined),
      call: (name, args) => {
        const wanted = nameOf(args.find((a) => a.label === "forKey")?.value ?? args[0]?.value ?? null);
        const at = `${path}${path ? "." : ""}${wanted}`;
        const value = this.pick(j, wanted);
        const type = typeNameOf(args[0]?.value) || "String";
        if (name === "decode") return this.decode(type, value, at);
        if (name === "decodeIfPresent") return value === undefined || value === null ? null : this.decode(type, value, at);
        if (name === "contains") return value !== undefined;
        if (name === "decodeNil") return value === null || value === undefined;
        if (name === "nestedContainer") return this.keyed(owner, value, at, typeNameOf(args.find((a) => a.label === "keyedBy")?.value));
        if (name === "nestedUnkeyedContainer") return this.unkeyed(value, at);
        return undefined;
      },
    };
  }

  private unkeyed(j: Json | undefined, path: string): V {
    if (!Array.isArray(j)) return this.mismatch(path, "an array", j);
    let i = 0;
    return {
      t: "host",
      kind: "UnkeyedDecodingContainer",
      get: (name) => (name === "isAtEnd" ? i >= j.length : name === "count" ? j.length : name === "currentIndex" ? i : undefined),
      call: (name, args) => {
        if (name !== "decode" && name !== "decodeIfPresent") return undefined;
        const at = i++;
        return this.decode(typeNameOf(args[0]?.value) || "String", j[at], `${path}[${at}]`);
      },
    };
  }

  private decoderFor(decl: TypeDecl, j: Json | undefined, path: string): V {
    const one = this.single(j, path) as Extract<V, { t: "host" }>;
    return {
      t: "host",
      kind: "Decoder",
      get: () => undefined,
      call: (name, args) => {
        if (name === "container") return this.keyed(decl, j, path, typeNameOf(args.find((a) => a.label === "keyedBy")?.value));
        if (name === "unkeyedContainer") return this.unkeyed(j, path);
        return one.call(name, args, []);
      },
    };
  }

  encode(v: V): Json {
    if (v === null || v === undefined) return null;
    if (typeof v === "string" || typeof v === "boolean" || typeof v === "number") return v;
    if (v instanceof Dbl) return v.v;
    if (Array.isArray(v)) return v.map((x) => this.encode(x));
    if (isT(v, "date")) {
      const how = this.options.dates;
      return how === "iso8601" ? new Date(v.ms).toISOString().replace(/\.\d+Z$/, "Z") : how === "secondsSince1970" ? v.ms / 1000 : how === "millisecondsSince1970" ? v.ms : v.ms / 1000 - 978307200;
    }
    if (isT(v, "dict")) return Object.fromEntries([...v.m.values()].map(([k, x]) => [describe(k), this.encode(x)]));
    if (isT(v, "sym")) {
      const decl = v.type ? this.host.decl(v.type) : undefined;
      return decl ? this.encode(this.host.raw(decl, v.name)) : v.name;
    }
    if (isT(v, "rec") || isT(v, "obj")) {
      const custom = this.host.encoder(v.type);
      if (custom) return this.encodeWith(v, custom);
      const keys = this.keysOf(v.type);
      const out: { [key: string]: Json } = {};
      for (const p of this.host.stored(v.type)) {
        if (keys && !keys.has(p.name)) continue;
        const value = v.fields.get(p.name) ?? null;
        if (value === null) continue;
        out[keys?.get(p.name) ?? (this.options.snake ? snakeOf(p.name) : p.name)] = this.encode(value);
      }
      return out;
    }
    const blob = blobOf(v);
    return blob ? base64Of(blobBytes(blob)) : describe(v);
  }

  private encodeWith(v: Extract<V, { t: "rec" }> | Extract<V, { t: "obj" }>, method: Method): Json {
    let made: Json = null;
    const keyed = (into: { [key: string]: Json }): V => ({
      t: "host",
      kind: "KeyedEncodingContainer",
      get: () => undefined,
      call: (name, args) => {
        const key = this.keyName(v.type, args.find((a) => a.label === "forKey")?.value ?? null);
        const value = args[0]?.value ?? null;
        if (name === "encode" || name === "encodeIfPresent") {
          if (value !== null || name === "encode") into[key] = this.encode(value);
          return null;
        }
        if (name !== "nestedContainer") return undefined;
        const inner: { [key: string]: Json } = {};
        into[key] = inner;
        return keyed(inner);
      },
    });
    this.host.encode(v, method, {
      t: "host",
      kind: "Encoder",
      get: () => undefined,
      call: (name) => {
        if (name === "container") {
          const into: { [key: string]: Json } = {};
          made = into;
          return keyed(into);
        }
        if (name !== "singleValueContainer") return undefined;
        return {
          t: "host",
          kind: "SingleValueEncodingContainer",
          get: () => undefined,
          call: (inner, args) => {
            if (inner !== "encode") return undefined;
            made = this.encode(args[0]?.value ?? null);
            return null;
          },
        };
      },
    });
    return made;
  }

  write(v: V): string {
    const tidy = (x: Json): Json => (x === null || typeof x !== "object" ? x : Array.isArray(x) ? x.map(tidy) : Object.fromEntries(Object.keys(x).sort().map((k) => [k, tidy(x[k])])));
    const j = this.encode(v);
    const text = JSON.stringify(this.options.sorted ? tidy(j) : j, null, this.options.pretty ? 2 : undefined);
    return this.options.pretty ? text.replace(/^(\s*"(?:[^"\\]|\\.)*"):/gm, "$1 :") : text;
  }
}
