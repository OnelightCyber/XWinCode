import { arg } from "./swiftui";
import { comparator, comparatorsOf } from "./native";
import type { Arg, Expr, Property, TypeDecl } from "./parser";
import { equals, isT, num, type EvArg, type Obj, type V } from "./values";

export type Model = Obj<"obj">;

export interface Store {
  items: Model[];
  saved: Model[];
  before: Map<Model, Map<string, V>>;
  seeded: Set<string>;
  blank: boolean;
  pass: number;
}

export interface FetchSpec {
  of: string | null;
  filter: V;
  sort: { path: V; reverse: boolean }[];
  limit: number | null;
  offset: number;
}

export interface DataHost {
  frozen(): boolean;
  quiet(store: Store): boolean;
  test(fn: V, item: V): boolean;
  run(fn: V, args: V[]): V;
  sort(list: V[], using: { path: V; reverse: boolean }[]): V[];
  isA(model: Model, name: string): boolean;
  decl(name: string): TypeDecl | undefined;
  props(decl: TypeDecl): Property[];
  open(names: string[]): Store;
}

const NAMES = new Set(["ModelContainer", "ModelContext", "ModelConfiguration", "Schema", "FetchDescriptor", "Query"]);

export const isDataName = (name: string) => NAMES.has(name);

export const isModel = (decl: TypeDecl | undefined) => !!decl && decl.attrs.includes("Model");

export function newStore(blank: boolean, pass: number): Store {
  return { items: [], saved: [], before: new Map(), seeded: new Set(), blank, pass };
}

export const elementOf = (type: string | null) => /^(?:\[\s*([\w.]+)\s*\]|(?:Array|FetchDescriptor|FetchResultsCollection)<\s*([\w.]+)\s*>)[?!]?$/.exec((type ?? "").trim())?.slice(1).find(Boolean)?.split(".").pop() ?? null;

const modelsIn = (v: V | undefined): Model[] => (Array.isArray(v) ? v.filter((x): x is Model => isT(x, "obj")) : v !== undefined && isT(v, "obj") ? [v] : []);

const targetOf = (p: Property) => elementOf(p.type) ?? (p.type ?? "").replace(/[?!]$/, "").trim();

const named = (list: Arg[] | undefined, label: string): Expr | undefined => list?.find((a) => a.label === label)?.value;

function pathOf(e: Expr | undefined): string | undefined {
  return e?.k === "keypath" ? e.path.filter((x) => !x.startsWith("@")).pop() : undefined;
}

const plainProps = (decl: TypeDecl, h: DataHost) => h.props(decl).filter((p) => !p.isStatic && !p.getter);

function inverseOf(decl: TypeDecl, p: Property, h: DataHost): { name: string } | undefined {
  const target = h.decl(targetOf(p));
  if (!isModel(target)) return undefined;
  const own = pathOf(named(p.attrArgs, "inverse"));
  if (own) return { name: own };
  const back = plainProps(target!, h).filter((x) => targetOf(x) === decl.name && x !== p);
  const declared = back.find((x) => pathOf(named(x.attrArgs, "inverse")) === p.name);
  if (declared) return declared;
  const free = back.filter((x) => !named(x.attrArgs, "inverse"));
  const mine = plainProps(decl, h).filter((x) => targetOf(x) === target!.name);
  return free.length === 1 && mine.length === 1 && target !== decl ? free[0] : undefined;
}

function unlink(model: Model, name: string, gone: Model) {
  const v = model.fields.get(name) ?? null;
  if (Array.isArray(v)) {
    if (v.includes(gone)) model.fields.set(name, v.filter((x) => x !== gone));
  } else if (v === gone) model.fields.set(name, null);
}

export function relate(model: Model, decl: TypeDecl, p: Property, old: V, next: V, h: DataHost) {
  const was = modelsIn(old);
  const now = modelsIn(next);
  if (!was.length && !now.length) return;
  const inverse = inverseOf(decl, p, h);
  if (!inverse) return;
  for (const gone of was) if (!now.includes(gone)) unlink(gone, inverse.name, model);
  for (const added of now) {
    if (was.includes(added)) continue;
    const back = added.fields.get(inverse.name);
    if (back === undefined) continue;
    const type = h.props(h.decl(added.type.name) ?? added.type).find((x) => x.name === inverse.name)?.type ?? null;
    if (Array.isArray(back) || elementOf(type)) {
      const list = Array.isArray(back) ? back : [];
      if (!list.includes(model)) added.fields.set(inverse.name, [...list, model]);
    } else if (back !== model) {
      if (isT(back, "obj")) unlink(back, p.name, added);
      added.fields.set(inverse.name, model);
    }
  }
}

export function insert(store: Store, model: Model, h: DataHost) {
  const queue = [model];
  while (queue.length) {
    const next = queue.pop()!;
    const decl = h.decl(next.type.name);
    if (store.items.includes(next) || !isModel(decl)) continue;
    const unique = plainProps(decl!, h).filter((p) => p.attrs.some((a) => /^Attribute\(.*\.unique\b/.test(a)));
    const twin = unique.length ? store.items.findIndex((x) => x.type.name === next.type.name && unique.some((p) => equals(x.fields.get(p.name) ?? null, next.fields.get(p.name) ?? null))) : -1;
    if (twin >= 0) store.items[twin] = next;
    else store.items.push(next);
    for (const v of next.fields.values()) queue.push(...modelsIn(v));
  }
}

export function remove(store: Store, model: Model, h: DataHost) {
  const queue = [model];
  const gone = new Set<Model>();
  while (queue.length) {
    const next = queue.pop()!;
    if (gone.has(next)) continue;
    gone.add(next);
    const decl = h.decl(next.type.name);
    if (!decl) continue;
    for (const p of plainProps(decl, h)) {
      const rule = named(p.attrArgs, "deleteRule");
      if (rule?.k === "member" && rule.name === "cascade") queue.push(...modelsIn(next.fields.get(p.name)));
    }
  }
  store.items = store.items.filter((x) => !gone.has(x));
  for (const item of store.items) {
    for (const [name, v] of item.fields) {
      if (Array.isArray(v) ? v.some((x) => isT(x, "obj") && gone.has(x)) : v !== null && isT(v, "obj") && gone.has(v)) {
        remember(store, item);
        item.fields.set(name, Array.isArray(v) ? v.filter((x) => !(isT(x, "obj") && gone.has(x))) : null);
      }
    }
  }
}

export function remember(store: Store, model: Model) {
  if (!store.before.has(model)) store.before.set(model, new Map(model.fields));
}

function commit(store: Store) {
  store.saved = store.items.slice();
  store.before.clear();
}

export function fetch(store: Store, spec: FetchSpec, h: DataHost): V[] {
  let list: V[] = spec.of === null ? [] : store.items.filter((x) => h.isA(x, spec.of!));
  if (spec.filter !== null) list = list.filter((x) => h.test(spec.filter, x));
  if (spec.sort.length) list = h.sort(list.slice(), spec.sort);
  const end = spec.limit === null ? undefined : spec.offset + spec.limit;
  return spec.offset || end !== undefined ? list.slice(spec.offset, end) : list;
}

export function specOf(args: EvArg[], of: string | null): FetchSpec {
  const first = arg(args, null) ?? null;
  if (isT(first, "host") && (first.kind === "FetchDescriptor" || first.kind === "Query")) {
    const given = first.data as FetchSpec;
    return { ...given, of: given.of ?? of };
  }
  const by = arg(args, "sort") ?? arg(args, "sortBy") ?? null;
  const order = arg(args, "order");
  const sort = comparatorsOf(isT(by, "keypath") ? comparator(by, order) : by);
  const path = isT(by, "keypath") ? by : (sort[0]?.path ?? null);
  const root = isT(path, "keypath") && path.path[0]?.startsWith("@") ? path.path[0].slice(1) : null;
  const named = arg(args, "__of");
  return { of: typeof named === "string" ? named : (of ?? root), filter: arg(args, "filter") ?? arg(args, "predicate") ?? null, sort, limit: null, offset: 0 };
}

export function descriptor(data: FetchSpec): V {
  return {
    t: "host",
    kind: "FetchDescriptor",
    data,
    copy: () => descriptor({ ...data }),
    get: (name) => (name === "fetchLimit" ? data.limit : name === "fetchOffset" ? data.offset : name === "predicate" ? data.filter : name === "sortBy" ? data.sort.map((s) => comparator(s.path, { t: "sym", name: s.reverse ? "reverse" : "forward" })) : undefined),
    call: (name, args) => {
      const v = args[0]?.value ?? null;
      if (name === "set:fetchLimit") data.limit = v === null ? null : num(v);
      else if (name === "set:fetchOffset") data.offset = num(v);
      else if (name === "set:predicate") data.filter = v;
      else if (name === "set:sortBy") data.sort = comparatorsOf(v);
      else return name.startsWith("set:") ? null : undefined;
      return null;
    },
  };
}

export const identifier = (model: Model): V => {
  const id: V = { t: "host", kind: "PersistentIdentifier", data: model, key: () => `m:${model.uid}`, get: (name) => (name === "id" ? id : name === "entityName" ? model.type.name : name === "hashValue" ? model.uid : undefined), call: () => undefined };
  return id;
};

export function contextOf(current: () => Store, h: DataHost): V {
  const free = () => !h.frozen() && !h.quiet(current());
  const self: Obj<"host"> = {
    t: "host",
    kind: "ModelContext",
    key: () => "ModelContext",
    get: (name) => {
      const store = current();
      switch (name) {
        case "container":
          return containerOf(current, h);
        case "hasChanges":
          return store.before.size > 0 || store.items.length !== store.saved.length || store.items.some((x, i) => x !== store.saved[i]);
        case "autosaveEnabled":
          return true;
        case "undoManager":
          return null;
        case "insertedModelsArray":
          return store.items.filter((x) => !store.saved.includes(x));
        case "deletedModelsArray":
          return store.saved.filter((x) => !store.items.includes(x));
        case "changedModelsArray":
          return [...store.before.keys()].filter((x) => store.items.includes(x));
        case "insert":
        case "delete":
          return { t: "fn", name, call: (args, trailing) => self.call(name, args, trailing) ?? null };
      }
      return undefined;
    },
    call: (name, args, trailing) => {
      const store = current();
      const first = arg(args, null) ?? null;
      switch (name) {
        case "insert":
          if (isT(first, "obj") && free()) insert(store, first, h);
          return null;
        case "delete": {
          if (!free()) return null;
          const type = arg(args, "model") ?? null;
          if (isT(type, "type")) {
            const filter = arg(args, "where") ?? null;
            for (const x of fetch(store, { of: type.name, filter, sort: [], limit: null, offset: 0 }, h)) remove(store, x as Model, h);
          } else if (isT(first, "obj")) remove(store, first, h);
          return null;
        }
        case "fetch":
          return fetch(store, specOf(args, null), h);
        case "fetchCount":
          return fetch(store, specOf(args, null), h).length;
        case "fetchIdentifiers":
          return fetch(store, specOf(args, null), h).map((x) => identifier(x as Model));
        case "enumerate":
          for (const x of fetch(store, specOf(args, null), h)) h.run(trailing[0] ?? arg(args, "block") ?? null, [x]);
          return null;
        case "model":
        case "registeredModel": {
          const id = arg(args, "for") ?? null;
          return store.items.find((x) => equals(identifier(x), id)) ?? null;
        }
        case "transaction":
          h.run(trailing[0] ?? arg(args, "block") ?? null, []);
          if (free()) commit(store);
          return null;
        case "save":
          if (free()) commit(store);
          return null;
        case "rollback":
          if (!free()) return null;
          store.items = store.saved.slice();
          for (const [model, fields] of store.before) {
            model.fields.clear();
            for (const [k, v] of fields) model.fields.set(k, v);
          }
          store.before.clear();
          return null;
        case "processPendingChanges":
          return null;
      }
      return name.startsWith("set:") ? null : undefined;
    },
  };
  return self;
}

export function containerOf(current: () => Store, h: DataHost): V {
  return {
    t: "host",
    kind: "ModelContainer",
    data: current,
    key: () => "ModelContainer",
    get: (name) => (name === "mainContext" ? contextOf(current, h) : name === "configurations" ? [] : undefined),
    call: (name) => {
      if (name !== "deleteAllData" && name !== "erase") return undefined;
      if (!h.frozen()) {
        current().items = [];
        commit(current());
      }
      return null;
    },
  };
}

export const storeOf = (v: V | undefined): Store | undefined => (v !== undefined && isT(v, "host") && v.kind === "ModelContainer" ? (v.data as () => Store)() : undefined);

export function typeNames(args: EvArg[]): string[] {
  return args.flatMap((a) => (Array.isArray(a.value) ? a.value : [a.value])).flatMap((v) => (isT(v, "type") ? [v.name] : isT(v, "host") && v.kind === "Schema" ? (v.data as string[]) : []));
}

export function dataCall(name: string, args: EvArg[], want: string | null, h: DataHost): V {
  switch (name) {
    case "ModelContainer": {
      const store = h.open(typeNames(args));
      return containerOf(() => store, h);
    }
    case "ModelContext": {
      const store = storeOf(arg(args, null)) ?? h.open([]);
      return contextOf(() => store, h);
    }
    case "Schema":
      return { t: "host", kind: "Schema", data: typeNames(args), get: () => undefined, call: () => undefined };
    case "FetchDescriptor":
      return descriptor(specOf(args, elementOf(want)));
    case "Query": {
      const spec = specOf(args, elementOf(want));
      return { t: "host", kind: "Query", data: spec, get: () => undefined, call: () => undefined };
    }
    default:
      return { t: "host", kind: name, get: () => undefined, call: () => undefined };
  }
}
