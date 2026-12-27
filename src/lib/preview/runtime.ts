import { isKeyframe, keyframePart, Motions, type MotionHost } from "./motion";
import { containerOf, contextOf, dataCall, elementOf, fetch as fetchModels, identifier, insert as insertModel, isDataName, isModel, newStore, relate, remember, specOf, storeOf, type DataHost, type FetchSpec, type Model, type Store } from "./swiftdata";
import type { Platform } from "./directives";
import { lineCol } from "./lexer";
import { emptyAST, parseSwift, type Accessor, type Closure, type Cond, type Expr, type FileAST, type Method, type Param, type Property, type Stmt, type TypeDecl } from "./parser";
import {
  flattenGroups,
  animCurve,
  applyMod,
  arg,
  attach,
  fontCall,
  fontMethod,
  forEachRows,
  handlerOf,
  isViewName,
  makeColor,
  makeView,
  namedColor,
  keyedNode,
  keyOfNode,
  rowNode,
  sequence,
  symName,
  toColor,
  toFont,
  withOpacity,
  type Ctx,
  type Handler,
} from "./swiftui";
import { cssColor } from "./colors";
import { makeProposal, proposedSize, subviewsOf, viewSpacing, withLayoutValue, type Arrangement, type Gauge, type Placed, type Proposal } from "./layout";
import { publisher, sourceOf, subject, type CombineHost, type Source } from "./combine";
import { blobOf, blobText, bytesOf, base64Of, blobBytes, Coder, dataValue, errorValue, plainValue, Thrown, typeNameOf, unify, type Blob, type CodingHost, type CodingOptions, type Json } from "./coding";
import { makeGesture } from "./gestures";
import { kit, KIT_FILE } from "./kit";
import { bridgedNode, cameraChanged, comparator, comparatorsOf, imageOf, imageValue, isNative, nativeView, photosModifier, type NativeHost, type Region } from "./native";
import { familySize, shownFamilies, widgetBoard, widgetBox } from "./widgets";
import { Pause, Tasks, type Job, type LoadReply, type Need, type PreviewHost, type Settled } from "./tasks";
import { mapModViews, modViews, type AnimCurve, type Diagnostic, type Issue, type Mod, type PreviewEvent, type PreviewTarget, type ViewNode } from "./types";
import { sizeOf, builtinShapePath, hostNodes, makeContext, makePath, makeRect, pathFrom, pathOf, point, rect, rectMember, size, strokeStyle, type DrawOp } from "./geometry";
import {
  coerce,
  compare,
  copyValue,
  Dbl,
  describe,
  equals,
  inRange,
  isNum,
  isT,
  keyOf,
  nodesOf,
  num,
  placeholderFor,
  random,
  rangeEnd,
  resetRandom,
  sprintf,
  truthy,
  views,
  type EvArg,
  type Slot,
  type V,
} from "./values";

interface NavEntry {
  link?: string;
  value?: V;
}

interface Nav {
  key: string;
  path: { get: () => V; set: (v: V) => void } | null;
  entries: NavEntry[];
  routes: { type: string; fn: V }[];
  links: Map<string, () => ViewNode[]>;
  forced: { key: string; build: () => ViewNode[]; close: () => void }[];
  chosen: { on: () => boolean; clear: () => void } | null;
  single: boolean;
}

function hasAnimation(n: ViewNode): boolean {
  return !!n.mods?.some((m) => m.m === "animation") || !!n.children?.some(hasAnimation) || !!n.label?.some(hasAnimation);
}

function hash(s: string): string {
  let a = 5381;
  let b = 52711;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = (a * 33) ^ c;
    b = (b * 31) ^ c;
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}

const BLANK_DECL: TypeDecl = { kind: "struct", name: "", inherits: [], props: [], methods: [], cases: [], inits: [], main: false, attrs: [], pos: 0 };

interface Inst {
  decl: TypeDecl;
  fields: Map<string, Slot>;
  key: string;
  counters: Map<string, number>;
  fresh: Set<string>;
}

type SelfRef = { inst: Inst } | { value: V; decl: TypeDecl | null } | null;

class Env {
  vars = new Map<string, Slot>();
  later: Stmt[][] | null = null;

  constructor(
    readonly parent: Env | null,
    readonly self: SelfRef,
  ) {}

  get(name: string): Slot | undefined {
    for (let e: Env | null = this; e; e = e.parent) {
      const s = e.vars.get(name);
      if (s) return s;
    }
    return undefined;
  }

  define(name: string, v: V) {
    let cur = v;
    this.vars.set(name, {
      get: () => cur,
      set: (x) => {
        cur = x;
      },
    });
  }

  alias(name: string, slot: Slot) {
    this.vars.set(name, slot);
  }

  child(): Env {
    return new Env(this, this.self);
  }
}

class Signal {
  constructor(
    readonly kind: "ret" | "brk" | "cont",
    readonly value: V = null,
  ) {}
}

class Implicit {
  constructor(readonly value: V) {}
}

export class Fault extends Error {}

class Abort extends Fault {}

const MATH1: Record<string, (x: number) => number> = {
  abs: Math.abs,
  fabs: Math.abs,
  sqrt: Math.sqrt,
  cbrt: Math.cbrt,
  floor: Math.floor,
  ceil: Math.ceil,
  round: Math.round,
  trunc: Math.trunc,
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  exp: Math.exp,
  exp2: (x) => Math.pow(2, x),
  log: Math.log,
  log2: Math.log2,
  log10: Math.log10,
};

interface RawIssue {
  kind: Issue["kind"];
  message: string;
  file?: string;
  pos: number;
}

interface FileEntry {
  src: string;
  platform: Platform;
  ast: FileAST;
  errors: { message: string; pos: number }[];
  version: number;
  shape: string;
}

const RENDER_BUDGET = 1200;
const EVENT_BUDGET = 800;
const STATIC_BUDGET = 100;
const SLOW = "This code takes too long to run in the preview";

function ownKind(p: Property, name: string): boolean {
  if (p.type) return p.type.trim() === name;
  const e = p.init;
  return e?.k === "call" && e.callee.k === "id" && e.callee.name === name;
}

function group(into: Map<string, Method[]>, m: Method) {
  const list = into.get(m.name);
  if (list) list.push(m);
  else into.set(m.name, [m]);
}

const SCALAR = /^(String|Substring|Character|Bool|Int\d*|UInt\d*|Double|CGFloat|Float\d*|TimeInterval|Decimal)$/;

const COMMON_MEMBERS = new Set("sorted map compactMap flatMap filter forEach reduce first last contains firstIndex lastIndex index min max prefix suffix dropFirst dropLast drop joined split enumerated reversed shuffled randomElement allSatisfy append insert remove removeAll removeFirst removeLast popLast sort reverse shuffle swapAt zip components replacingOccurrences trimmingCharacters hasPrefix hasSuffix uppercased lowercased capitalized padding formatted rounded round isMultiple distance advanced addingTimeInterval timeIntervalSince".split(" "));
const VIEWISH = /\b(View|Content|Scene|ToolbarContent|Commands|Body|Label)\b/;
const SAMPLE_NAME = /^(preview|sample|example|mock|placeholder|demo|fixture|stub)(data|value|item)?$/i;
const SAMPLE_LIST = /^(previews|samples|examples|mocks|placeholders|demos|fixtures|stubs|sampledata|mockdata|previewdata|all|allitems)$/i;
const OPERATORS = new Set(["+", "-", "*", "/", "%", "<", ">", "<=", ">=", "==", "!=", "&&", "||", "&+", "&-", "&*"]);
const SYSTEM_PREFIX = "(?:CM|CL|AV|CH|LA|NW|CB|UI|NS|MK|HK|SK|WK|GK|EK|PH|CN|AR|RP|ST|SF|MP|CG|CA|CI|PK|SC|UN|AS|CK|CT|MF|MC|GC)[A-Z]";
const PLAIN_TYPES =
  "(?:DateComponents|Measurement|Unit[A-Z]|URL|Notification|Operation|Dispatch|JSON|Property|Index|Character|Decimal|Regex|Logger|Async|Throwing|Checked|Unsafe|AnyCancellable|AnyPublisher|AnyHashable|AnyShapeStyle|AnyTransition|AnyGradient|Passthrough|CurrentValue|Just|Future|Published|Calendar|Locale|Bundle|File|Process|Thread|Mirror|Range|ClosedRange|Optional|Result|Error|State|Binding|Task|Timer|Observation|Predicate|Sort|Fetch|Model|Schema|Persistent)";
const NOT_A_CONTAINER = new RegExp(`^(?:${SYSTEM_PREFIX}|${PLAIN_TYPES})|(?:Manager|Engine|Session|Monitor|Center|Service|Client|Publisher|Subject|Stream|Queue|Handler|Task|Operation|WorkItem|Timer|Action|Observer|Cancellable|Continuation|Descriptor|Configuration|Request)$`);
const NOT_A_VIEW = new RegExp(
  `^(?:${SYSTEM_PREFIX}|${PLAIN_TYPES})|(?:Manager|Engine|Session|Monitor|Center|Store|Service|Client|Controller|Provider|Repository|Formatter|Request|Response|Configuration|Config|Options|Descriptor|Query|Predicate|Error|Model|Context|Container|Delegate|Coordinator|Publisher|Subject|Stream|Token|Key|ID|Style|Record|Info|Settings|Attributes|State|Kind|Type|Value|Result|Data|Date|Time|Queue|Handler|Helper|Factory|Builder|Parser|Encoder|Decoder|Storage|Cache|Database|Bounds|Point|Size|Rect|Vector|Matrix|Transform|Entity|Component|Resource|Material|Mesh|Light|Camera|Anchor|Item|Set|Task|Timer|Action|Observer|Cancellable|Continuation|WorkItem|Operation)$`,
);

function isViewType(type: string | null | undefined): boolean {
  return !!type && VIEWISH.test(type);
}

function alignmentPart(name: string, axis: "horizontal" | "vertical"): V {
  const found = axis === "horizontal" ? /leading|trailing/i.exec(name)?.[0].toLowerCase() : /^(top|bottom)/.exec(name)?.[0];
  return { t: "sym", name: found ?? "center", type: axis === "horizontal" ? "HorizontalAlignment" : "VerticalAlignment" };
}

const SYSTEM_CHOICES = new Set(["HorizontalAlignment", "VerticalAlignment", "TextAlignment", "ColorScheme", "Edge", "Axis", "UserInterfaceSizeClass", "DynamicTypeSize", "ScenePhase", "ContentMode"]);

const tupleNames = new Map<string, (string | null)[] | null>();

function namesIn(type: string): (string | null)[] | null {
  const known = tupleNames.get(type);
  if (known !== undefined) return known;
  const inside = /^\((.*)\)[?!]?$/s.exec(type.trim())?.[1];
  let names: (string | null)[] | null = null;
  if (inside && !/^[^()]*\)\s*(async\s*|throws\s*)*->/.test(inside)) {
    const parts: string[] = [];
    let depth = 0;
    let from = 0;
    for (let i = 0; i <= inside.length; i++) {
      const c = inside[i];
      if (c === "(" || c === "[" || c === "<") depth++;
      else if (c === ")" || c === "]" || (c === ">" && inside[i - 1] !== "-")) depth--;
      else if ((c === "," || c === undefined) && depth === 0) {
        parts.push(inside.slice(from, i));
        from = i + 1;
      }
    }
    names = parts.map((x) => /^\s*(\w+)\s*:/.exec(x)?.[1] ?? null);
    if (!names.some((x) => x !== null)) names = null;
  }
  tupleNames.set(type, names);
  return names;
}

function named(v: V, type: string | null | undefined): V {
  if (!type || v === null || typeof v !== "object" || !isT(v, "tuple") || v.labels.some((x) => x !== null) || type.trimStart()[0] !== "(") return v;
  const labels = namesIn(type);
  return labels && labels.length === v.items.length ? { ...v, labels } : v;
}

function baseName(type: string): string {
  return type
    .replace(/<.*$/, "")
    .replace(/^(any|some)\s+/, "")
    .replace(/^SwiftUI\./, "")
    .replace(/[?!\s]/g, "");
}

function shapeOf(ast: FileAST): string {
  const types = ast.types.map((t) => `${t.kind} ${t.name}:${t.inherits.join(",")}{${t.props.map((p) => p.name).join(",")}|${t.methods.map((m) => m.name).join(",")}|${t.cases.map((c) => c.name).join(",")}|${t.inits.length}}`);
  return `${types.join(";")}#${ast.funcs.map((f) => f.name).join(",")}#${ast.globals.map((g) => g.name).join(",")}#${ast.protocols.map((p) => `${p.name}:${p.inherits.join(",")}`).join(",")}`;
}

function humanize(name: string | undefined): string {
  if (!name) return "Text";
  const words = name.replace(/^_+/, "").replace(/([a-z0-9])([A-Z])/g, "$1 $2").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "Text";
}

const NAMES_DOUBLE = ["Double", "CGFloat", "Float", "BinaryFloatingPoint", "FloatingPoint", "Numeric", "Comparable", "Int", "BinaryInteger"];
const NAMES_INT = ["Int", "BinaryInteger", "SignedInteger", "FixedWidthInteger", "Numeric", "Comparable", "Double", "CGFloat", "BinaryFloatingPoint"];
const NAMES_STRING = ["String", "StringProtocol", "Substring"];
const NAMES_BOOL = ["Bool"];
const NAMES_ARRAY = ["Array", "Collection", "Sequence", "RandomAccessCollection", "MutableCollection", "BidirectionalCollection", "RangeReplaceableCollection", "Set"];
const NAMES_RANGE = ["Range", "ClosedRange", "Collection", "Sequence"];
const NAMES_COLOR = ["Color", "ShapeStyle"];
const NAMES_FONT = ["Font"];
const NAMES_DATE = ["Date"];
const NAMES_DICT = ["Dictionary"];
const NAMES_VIEW = ["View", "Shape"];
const NAMES_NONE: string[] = [];

interface Members {
  props: Map<string, Property[]>;
  methods: Map<string, Method[]>;
}

const dollars = new WeakMap<object, number>();

function maxDollar(fn: { params: string[]; body: Stmt[] }): number {
  const hit = dollars.get(fn);
  if (hit !== undefined) return hit;
  let max = -1;
  const seen = new Set<unknown>();
  const walk = (x: unknown) => {
    if (!x || typeof x !== "object" || seen.has(x)) return;
    seen.add(x);
    if (Array.isArray(x)) {
      for (const y of x) walk(y);
      return;
    }
    const o = x as Record<string, unknown>;
    if (o.k === "closure" && x !== fn) return;
    if (o.k === "id" && typeof o.name === "string") {
      const m = /^\$(\d+)$/.exec(o.name);
      if (m) max = Math.max(max, Number(m[1]));
    }
    for (const key in o) walk(o[key]);
  };
  walk(fn.body);
  dollars.set(fn, max);
  return max;
}

const STATE_ATTRS = ["State", "StateObject", "AppStorage", "SceneStorage", "FocusState", "GestureState", "SceneStorage"];

const BUILTIN_TYPES = new Set([
  "Color",
  "Font",
  "Double",
  "Float",
  "CGFloat",
  "Int",
  "UInt",
  "Int64",
  "Int32",
  "String",
  "Bool",
  "Array",
  "Set",
  "Dictionary",
  "UUID",
  "Date",
  "URL",
  "Calendar",
  "GridItem",
  "EdgeInsets",
  "CGSize",
  "CGPoint",
  "CGRect",
  "Angle",
  "Binding",
  "UIColor",
  "NSColor",
  "UIFont",
  "DispatchQueue",
  "Task",
  "Animation",
  "Edge",
  "Alignment",
  "HorizontalAlignment",
  "VerticalAlignment",
  "UnitPoint",
  "ContentMode",
  "Locale",
  "TimeZone",
  "Timer",
  "UserDefaults",
  "UIScreen",
  "UIDevice",
  "ProcessInfo",
  "LocalizedStringKey",
  "AttributedString",
  "Gradient",
  "ShapeStyle",
  "Material",
  "JSONDecoder",
  "JSONEncoder",
  "Data",
  "NumberFormatter",
  "DateFormatter",
  "Measurement",
  "Duration",
  "ContinuousClock",
  "Bundle",
  "URLSession",
  "MapCameraPosition",
  "MapStyle",
  "KeyPathComparator",
  "SortDescriptor",
  "UIImage",
  "Self",
]);

const MUTATING = new Set([
  "append",
  "insert",
  "remove",
  "removeAll",
  "removeLast",
  "removeFirst",
  "popLast",
  "sort",
  "shuffle",
  "reverse",
  "toggle",
  "negate",
  "removeValue",
  "updateValue",
  "formUnion",
  "subtract",
  "merge",
  "move",
  "reserveCapacity",
  "swapAt",
  "formIntersection",
]);

function parseSafely(src: string, path: string, platform: Platform): ReturnType<typeof parseSwift> {
  try {
    return parseSwift(src, path, platform);
  } catch (e) {
    return { ast: emptyAST(), errors: [{ message: e instanceof Error ? e.message : String(e), pos: 0 }] };
  }
}

export interface StateEntry {
  key: string;
  owner: string;
  name: string;
  attr: string;
  type: string | null;
  value: V;
  cases: string[] | null;
}

export interface RenderResult {
  tree: ViewNode | null;
  errors: Diagnostic[];
  notes: string[];
  issues: Issue[];
  stats: { views: number; depth: number; heavy: number };
  waiting?: boolean;
}

interface Ticker {
  ms: number;
  fn: V;
  stop: () => void;
}

function millis(v: V | undefined): number {
  if (v === undefined || v === null) return 0;
  if (isNum(v)) return num(v) * 1000;
  if (isT(v, "sym")) {
    const x = num(v.args?.[0]?.value ?? 0);
    const unit: Record<string, number> = { seconds: 1000, milliseconds: 1, microseconds: 0.001, nanoseconds: 0.000001 };
    return unit[v.name] !== undefined ? x * unit[v.name] : 0;
  }
  return 0;
}

function mark(nodes: ViewNode[], s: Extract<Stmt, { k: "expr" }>): ViewNode[] {
  if (s.file === undefined || s.end === undefined) return nodes;
  for (const n of nodes) {
    const last = n.src?.[n.src.length - 1];
    if (last && last.f === s.file && last.a === s.pos && last.b === s.end) continue;
    (n.src ??= []).push({ f: s.file, a: s.pos, b: s.end });
  }
  return nodes;
}

function rekey(out: ViewNode[], from: number, tag: string) {
  const alone = out.length - from === 1;
  for (let i = from; i < out.length; i++) {
    const own = keyOfNode(out[i]);
    const key = own === undefined ? (alone ? tag : `${tag}-${i - from}`) : `${tag}-${own}`;
    out[i] = keyedNode(out[i], key.length > 20 ? hash(key) : key);
  }
}

export class Runtime {
  private files = new Map<string, FileEntry>();
  private types = new Map<string, TypeDecl>();
  private exts = new Map<string, TypeDecl[]>();
  private protocols = new Map<string, string[]>();
  private family = new Map<TypeDecl, TypeDecl[]>();
  private index = new Map<TypeDecl, Members>();
  private conformance = new Map<TypeDecl, Map<string, boolean>>();
  private caseOwner = new Map<string, string | null>();
  private clashes = new Set<string>();
  private viewMethods = new Map<string, Method[]>();
  private shapeMethods = new Map<string, Method[]>();
  private context: Ctx | null = null;
  private prefix = "";
  private atFile: string | undefined;
  private atPos = -1;
  private funcs = new Map<string, Method[]>();
  private globalProps = new Map<string, Property>();
  private globals = new Env(null, null);
  private state = new Map<string, V>();
  private statics = new Map<string, { value: V; deps: Map<string, number> }>();
  private tracking: Set<string>[] = [];
  private builtins = new Map<string, V | null>();
  private shape = "";
  private clock = 0;
  private handlers = new Map<string, Handler>();
  private shared = new Map<string, V>();
  private notes = new Set<string>();
  private issues = new Map<string, RawIssue>();
  private carry = new Map<string, RawIssue>();
  private sink = this.issues;
  private appeared = new Set<string>();
  private watched = new Map<string, string>();
  private effects: (() => void)[] = [];
  private stack: Inst[] = [];
  private steps = 0;
  private deadline = Infinity;
  private viewMode = false;
  private curFile: string | undefined;
  private sampleDepth = 0;
  private uid = 1;
  private want: string | null = null;
  private rets: (string | null)[] = [];
  private generics: Map<string, string>[] = [];
  private inner = new Map<string, TypeDecl>();
  private resources = new Map<string, Blob | null>();
  private asked = new Set<string>();
  private pictures = new Map<string, "wait" | "ok" | "fail">();
  private tickers = new Map<string, Ticker>();
  private tickersNow = new Map<string, { ms: number; fn: V }>();
  private tickersBefore = new Map<string, Set<string>>();
  private taskIds = new Map<string, string>();
  private natives = new Map<string, { view: V; coordinator: V }>();
  private readonly mapsSeen = new Map<string, Region & { width: number; height: number }>();
  private frameIn = Infinity;
  private frameStop: (() => void) | null = null;
  private readonly tasks = new Tasks(
    (job) => this.execute(job),
    () => this.onWake?.(),
  );
  onWake: (() => void) | null = null;
  bundle: Set<string> | null = null;

  set host(host: PreviewHost | null) {
    this.halt();
    this.tasks.host = host;
  }

  get host(): PreviewHost | null {
    return this.tasks.host;
  }

  halt() {
    for (const k of this.tasks.waiting()) {
      this.appeared.delete(k);
      this.taskIds.delete(k);
    }
    this.tasks.halt();
    this.widgetEntries.clear();
    for (const t of this.tickers.values()) t.stop();
    this.tickers.clear();
    this.tickersBefore.clear();
    this.frameStop?.();
    this.frameStop = null;
    this.asked.clear();
  }

  private webEra = 0;

  forgetWeb() {
    this.webEra++;
    for (const url of [...this.pictures.keys()]) if (/^https?:/i.test(url)) this.pictures.delete(url);
  }

  forgetFiles() {
    this.resources.clear();
    this.asked.clear();
    this.statics.clear();
  }

  scheme: "light" | "dark" = "light";
  size = { width: 393, height: 852 };
  typeSize = "large";
  pendingAnimation: AnimCurve | null = null;

  takeAnimation(): AnimCurve | null {
    const a = this.pendingAnimation;
    this.pendingAnimation = null;
    return a;
  }
  sizeClass: { h: "compact" | "regular"; v: "compact" | "regular" } = { h: "compact", v: "regular" };
  platform: Platform = "iOS";

  sourceOf(path: string): string | undefined {
    return this.files.get(path)?.src;
  }

  setFiles(list: { path: string; src: string }[]) {
    const seen = new Set<string>();
    let changed = false;
    for (const { path, src } of list) {
      seen.add(path);
      const prev = this.files.get(path);
      if (prev && prev.src === src && prev.platform === this.platform) continue;
      const parsed = parseSafely(src, path, this.platform);
      this.files.set(path, { src, platform: this.platform, ...parsed, version: ++this.clock, shape: shapeOf(parsed.ast) });
      changed = true;
    }
    for (const path of [...this.files.keys()]) {
      if (seen.has(path)) continue;
      this.files.delete(path);
      changed = true;
    }
    if (!changed) return;
    this.halt();
    this.motions.clear();
    this.natives.clear();
    this.types.clear();
    this.inner.clear();
    this.exts.clear();
    this.protocols.clear();
    this.family.clear();
    this.index.clear();
    this.conformance.clear();
    this.caseOwner.clear();
    this.viewMethods.clear();
    this.shapeMethods.clear();
    this.funcs.clear();
    this.globalProps.clear();
    this.carry.clear();
    let shape = "";
    this.clashes.clear();
    const taken = new Map<string, number>();
    for (const { ast } of this.files.values())
      for (const t of ast.types) {
        t.short ??= t.name;
        if (t.kind === "extension") continue;
        taken.set(t.short, (taken.get(t.short) ?? 0) + 1);
        if (!t.owner) this.types.set(t.short, t);
      }
    for (const [path, entry] of this.files) {
      const ast = entry.ast;
      shape += `${path}\n${entry.shape}\n`;
      for (const t of ast.types) {
        if (t.kind === "extension") continue;
        const short = t.short!;
        t.name = short;
        if (t.owner && (taken.get(short) ?? 0) > 1) {
          this.clashes.add(short);
          if (this.types.has(short) && this.types.get(short) !== t) t.name = `${t.owner}.${short}`;
        }
        if (!this.types.has(t.name)) this.types.set(t.name, t);
        if (t.owner) this.inner.set(`${t.owner}.${short}`, t);
      }
    }
    for (const entry of this.files.values()) {
      const ast = entry.ast;
      for (const t of ast.types) {
        if (t.kind !== "extension") continue;
        t.name = t.short!.includes(".") ? (this.typeFor(t.short!)?.name ?? t.short!) : t.short!;
        const list2 = this.exts.get(t.name) ?? [];
        list2.push(t);
        this.exts.set(t.name, list2);
      }
      for (const p of ast.protocols) this.protocols.set(p.name, p.inherits);
      for (const f of ast.funcs) group(this.funcs, f);
      for (const g of ast.globals) this.globalProps.set(g.name, g);
    }
    for (const t of kit().types) if (!this.types.has(t.name)) this.types.set(t.name, t);
    for (const e of this.exts.get("View") ?? []) for (const m of e.methods) group(this.viewMethods, m);
    for (const e of this.exts.get("Shape") ?? []) for (const m of e.methods) group(this.shapeMethods, m);
    if (shape !== this.shape) {
      this.shape = shape;
      this.statics.clear();
      this.stores.clear();
      this.chosen.clear();
    }
  }

  resetState() {
    this.halt();
    this.motions.clear();
    this.taskIds.clear();
    this.natives.clear();
    this.state.clear();
    this.shared.clear();
    this.statics.clear();
    this.stores.clear();
    this.chosen.clear();
    this.appeared.clear();
    this.watched.clear();
    this.previous.clear();
    this.before.clear();
    this.explicit.clear();
    this.carry.clear();
    this.overrides.clear();
    this.effects = [];
    this.navEntries.clear();
    this.editModes.clear();
    this.editBound.clear();
    this.openScopes.clear();
    this.scopesBefore.clear();
  }

  targets(path: string): PreviewTarget[] {
    const file = this.files.get(path);
    if (!file) return [];
    const out: PreviewTarget[] = [];
    const widgets = file.ast.types.filter((t) => t.kind === "struct" && (this.conforms(t, "Widget") || this.conforms(t, "WidgetBundle")));
    file.ast.previews.forEach((p, i) => out.push({ key: `preview:${i}`, label: p.name ?? (file.ast.previews.length > 1 ? `Preview ${i + 1}` : "Preview") }));
    for (const t of file.ast.types) {
      if (t.kind !== "struct" && t.kind !== "class") continue;
      if (t.inherits.some((i) => /\bPreviewProvider\b/.test(i))) out.push({ key: `provider:${t.name}`, label: t.name.replace(/_Previews$/, "") });
    }
    for (const t of widgets) out.push({ key: `widget:${t.name}`, label: t.name });
    for (const t of file.ast.types) {
      if (t.kind !== "struct") continue;
      if (this.conforms(t, "View")) out.push({ key: `view:${t.name}`, label: t.name });
    }
    for (const t of file.ast.types) {
      if (widgets.includes(t)) continue;
      if (t.main || t.inherits.some((i) => /^(SwiftUI\.)?App$/.test(i.trim()))) out.push({ key: `app:${t.name}`, label: t.name });
    }
    return out;
  }

  render(path: string, key: string): RenderResult {
    let result = this.renderPass(path, key);
    const first = this.host && this.effects.length && !this.pendingAnimation ? result : null;
    this.leaveScopes(key);
    for (let pass = 0; pass < 3 && this.effects.length; pass++) {
      this.flushEffects();
      result = this.renderPass(path, key);
      this.leaveScopes(key);
    }
    this.effects = [];
    this.settleTickers(key);
    this.settleReceivers(key);
    if (first?.tree && result.tree && !result.waiting && (this.pendingAnimation || hasAnimation(result.tree)) && JSON.stringify(first.tree) !== JSON.stringify(result.tree)) {
      this.tasks.later(30, () => this.onWake?.());
      return { ...result, tree: first.tree };
    }
    return result;
  }

  private settleTickers(target: string) {
    if (!this.host) return;
    const lens = `${this.prefix}${target}`;
    for (const [k, want] of this.tickersNow) {
      const old = this.tickers.get(k);
      if (old && old.ms === want.ms) old.fn = want.fn;
      else {
        old?.stop();
        this.tickers.set(k, this.ticker(want.ms, want.fn));
      }
    }
    for (const k of this.tickersBefore.get(lens) ?? []) {
      if (this.tickersNow.has(k)) continue;
      this.tickers.get(k)?.stop();
      this.tickers.delete(k);
    }
    this.tickersBefore.set(lens, new Set(this.tickersNow.keys()));
    if (this.frameIn !== Infinity && !this.frameStop) {
      this.frameStop = this.tasks.later(this.frameIn, () => {
        this.frameStop = null;
        this.onWake?.();
      });
    }
    this.frameIn = Infinity;
  }

  private ticker(ms: number, fn: V, once = false, self: V = null): Ticker {
    const t: Ticker = { ms, fn, stop: () => undefined };
    const next = () => {
      t.stop = this.tasks.later(Math.max(16, ms), () => {
        if (!once) next();
        this.guarded(() => void this.callValue(t.fn, [{ label: null, value: self ?? { t: "date", ms: Date.now() } }], []));
        this.onWake?.();
      });
    };
    next();
    return t;
  }

  private renderPass(path: string, key: string): RenderResult {
    this.pass++;
    this.motions.begin();
    this.target = `${path}|${key}`;
    this.opened = 0;
    this.handlers.clear();
    this.notes.clear();
    this.issues = new Map(this.carry);
    this.sink = this.issues;
    this.stack = [];
    this.navs = [];
    this.closers = [];
    this.scopeKeys = [];
    this.rowsSeen.clear();
    this.scopesNow = new Map();
    this.tickersNow = new Map();
    this.receiversNow = new Map();
    this.want = null;
    this.rets = [];
    this.generics = [];
    this.tracking = [];
    this.steps = 0;
    this.viewMode = false;
    this.curFile = path;
    this.atFile = path;
    this.atPos = -1;
    this.context = null;
    this.prefix = `${this.platform}|${this.scheme}|${this.size.width}x${this.size.height}|${this.typeSize}|${this.locale ?? ""}|`;
    this.sampleDepth = 0;
    this.rootCounters.clear();
    this.stateSeen = new Set();
    resetRandom();
    const file = this.files.get(path);
    const errors: Diagnostic[] = (file?.errors ?? []).map((e) => ({ message: e.message, ...lineCol(file!.src, e.pos) }));
    for (const i of this.carry.values()) if (i.kind === "error") errors.push({ message: i.message, line: 0, column: 0 });
    const stats = { views: 0, depth: 0, heavy: 0 };
    if (!file) return { tree: null, errors, notes: [], issues: [], stats };
    this.deadline = performance.now() + RENDER_BUDGET;
    this.rendering = true;
    try {
      const nodes = this.evalTarget(file.ast, key);
      if (!nodes.length) return { tree: null, errors, notes: [...this.notes], issues: this.issueList(), stats };
      const root: ViewNode = nodes.length === 1 ? nodes[0] : { id: "", type: "VStack", props: { alignment: "center" }, children: nodes };
      this.assign(root, "r", 0, stats);
      return { tree: root, errors, notes: [...this.notes], issues: this.issueList(), stats };
    } catch (e) {
      if (e instanceof Pause) {
        for (const [k, { store }] of this.stores) if (store.pass === this.pass) this.stores.delete(k);
        if (!this.asked.has(e.need.sig)) {
          this.asked.add(e.need.sig);
          e.need.start(() => this.onWake?.());
        }
        return { tree: null, errors, notes: [], issues: [], stats, waiting: true };
      }
      const message = e instanceof RangeError ? "This code recurses too deeply to preview" : e instanceof Error ? e.message : String(e);
      this.report("error", message);
      return { tree: null, errors: [...errors, { message, line: 0, column: 0 }], notes: [...this.notes], issues: this.issueList(), stats };
    } finally {
      this.rendering = false;
      this.deadline = Infinity;
    }
  }

  dispatch(ev: PreviewEvent): boolean {
    const h = this.handlers.get(ev.id);
    if (!h) return false;
    this.carry.clear();
    this.guarded(() => {
      if (h.kind === "tap") h.run(ev.value);
      else if (h.kind === "set") h.run(ev.value);
      else if (ev.kind === "increment") h.inc();
      else if (ev.kind === "decrement") h.dec();
    });
    return true;
  }

  private rendering = false;
  private minted = 0;
  private navs: Nav[] = [];
  private navEntries = new Map<string, NavEntry[]>();
  private editModes = new Map<string, boolean>();
  private closers: (() => void)[] = [];
  private scopesNow = new Map<string, (() => void)[]>();
  private openScopes = new Map<string, (() => void)[]>();
  private scopesBefore = new Map<string, Set<string>>();
  private leaveScopes(target: string) {
    const lens = `${this.prefix}${target}`;
    for (const [k, bye] of this.scopesNow) this.openScopes.set(k, bye);
    for (const k of this.scopesBefore.get(lens) ?? []) {
      if (this.scopesNow.has(k)) continue;
      const bye = this.openScopes.get(k);
      if (!bye) continue;
      this.openScopes.delete(k);
      this.forget(k);
      this.effects.push(...bye);
    }
    if (this.scopesBefore.size > 64) this.scopesBefore.clear();
    this.scopesBefore.set(lens, new Set(this.scopesNow.keys()));
  }

  private forget(scope: string) {
    for (const map of [this.state, this.stateMeta, this.watched, this.previous, this.before, this.navEntries, this.editModes] as Map<string, unknown>[]) {
      for (const k of [...map.keys()]) if (k.startsWith(scope)) map.delete(k);
    }
    for (const k of [...this.appeared]) if (k.startsWith(scope)) this.appeared.delete(k);
    for (const k of [...this.taskIds.keys()]) if (k.startsWith(scope)) this.taskIds.delete(k);
    for (const k of [...this.natives.keys()]) if (k.startsWith(scope)) this.natives.delete(k);
    this.tasks.cancelUnder(scope);
    this.motions.clear(scope);
  }

  private inScope(key: string, close: () => void, run: () => ViewNode[], bye?: V): ViewNode[] {
    const parent = this.stack[this.stack.length - 1];
    const inst: Inst = { decl: parent?.decl ?? BLANK_DECL, fields: parent?.fields ?? new Map(), fresh: new Set(), key, counters: new Map() };
    this.scopesNow.set(key, bye === undefined || bye === null ? [] : [() => void this.callValue(bye, [], [])]);
    this.closers.push(close);
    this.scopeKeys.push(key);
    const prevAtFile = this.atFile;
    const prevAtPos = this.atPos;
    try {
      return this.withInst(inst, run);
    } catch (e) {
      if (!(e instanceof Fault) || e instanceof Abort) throw e;
      this.report("error", e.message);
      this.atFile = prevAtFile;
      this.atPos = prevAtPos;
      return [{ id: "", type: "Unsupported", props: { name: e.message, error: true } }];
    } finally {
      this.closers.pop();
      this.scopeKeys.pop();
    }
  }

  private scopeKeys: string[] = [];

  private leaving(fn: V | undefined) {
    if (fn === undefined || fn === null) return;
    const scope = this.scopeKeys[this.scopeKeys.length - 1];
    if (scope !== undefined) this.scopesNow.get(scope)?.push(() => void this.callValue(fn, [], []));
  }

  private present(kind: string, fn: V | undefined, args: V[], close: () => void, bye?: V): ViewNode[] {
    const inst = this.stack[this.stack.length - 1];
    const where = fn !== undefined && isT(fn, "closure") ? `${fn.file ?? ""}:${(fn.fn as Closure).pos ?? 0}` : "";
    const first = args[0];
    const id = first === undefined ? "" : this.rowKey(first, undefined, 0);
    const navs = this.navs;
    this.navs = [];
    try {
      return this.inScope(`${inst ? inst.key : "root"}/~${kind}@${where}(${id})~`, close, () => this.build(fn, args), bye);
    } finally {
      this.navs = navs;
    }
  }

  private follow(from: V, path: string[]): V {
    let v = from;
    for (const part of path) if (part !== "self" && !part.startsWith("@")) v = this.member(v, part, this.globals);
    return v;
  }

  private rowKey(item: V, id: V | undefined, index: number): string {
    let v: V = isT(item, "binding") ? item.get() : item;
    if (id !== undefined && isT(id, "keypath")) v = this.follow(v, id.path);
    else if (isT(v, "rec") || isT(v, "obj") || isT(v, "sym")) {
      const own = this.member(v, "id", this.globals);
      if (own !== null && !isT(own, "opaque")) v = own;
    }
    const key = v === null || isT(v, "opaque") ? `#${index}` : keyOf(v);
    return key.length > 200 ? `#${index}` : key;
  }

  private row(item: V, index: number, base: string, id: V | undefined, fn: V | undefined): ViewNode[] {
    const key = this.rowKey(item, id, index);
    const parent = this.stack[this.stack.length - 1];
    let full = `${base}[${key}]`;
    if (this.rowsSeen.has(full)) full = `${full}#${index}`;
    this.rowsSeen.add(full);
    const inst: Inst = { decl: parent?.decl ?? BLANK_DECL, fields: parent?.fields ?? new Map(), fresh: new Set(), key: full, counters: new Map() };
    const plainValue = isT(item, "binding") ? item.get() : item;
    const nodes = this.withInst(inst, () => this.build(fn, [item]));
    if (!nodes.length) return nodes;
    const value = isT(plainValue, "rec") || isT(plainValue, "obj") ? this.rowValue(plainValue, id) : plainValue;
    return nodes.map((n, i) => keyedNode(rowNode(n, value, index), `${hash(full)}${i ? `-${i}` : ""}`));
  }

  private rowsSeen = new Set<string>();

  private rowValue(item: V, id: V | undefined): V {
    if (id !== undefined && isT(id, "keypath")) return this.follow(item, id.path);
    const own = this.member(item, "id", this.globals);
    return own === null || isT(own, "opaque") ? item : own;
  }

  private editKey(): string {
    const nav = this.navs[this.navs.length - 1];
    return nav ? nav.key : (this.scopeKeys[this.scopeKeys.length - 1] ?? "root");
  }

  private editBound = new Map<string, { set: (v: V) => void }>();

  private setEditing(key: string, on: boolean) {
    this.editModes.set(key, on);
    this.editBound.get(key)?.set({ t: "sym", name: on ? "active" : "inactive" });
  }

  private bindEditing(binding: V) {
    if (!isT(binding, "binding")) return;
    const key = this.editKey();
    const value = binding.get();
    const on = isT(value, "sym") && value.name === "active";
    this.editBound.set(key, binding);
    if ((this.editModes.get(key) === true) === on) return;
    this.editModes.set(key, on);
    this.effects.push(() => {});
  }

  private editModeValue(): V {
    const key = this.editKey();
    return {
      t: "binding",
      get: () => ({ t: "sym", name: this.editModes.get(key) === true ? "active" : "inactive" }),
      set: (v) => this.setEditing(key, isT(v, "sym") && v.name === "active"),
    };
  }

  private navFor(key: string, path: V | undefined, single: boolean): Nav {
    const bound = path !== undefined && isT(path, "binding") ? path : null;
    let entries = this.navEntries.get(key) ?? [];
    if (bound) {
      const values = sequence(bound.get());
      const kept = entries.filter((e) => e.link === undefined);
      const same = kept.length === values.length && kept.every((e, i) => keyOf(e.value ?? null) === keyOf(values[i]));
      if (!same) entries = values.map((value) => ({ value }));
    }
    this.navEntries.set(key, entries);
    return { key, path: bound, entries, routes: [], links: new Map(), forced: [], chosen: null, single };
  }

  private navGo(nav: Nav, entry: NavEntry) {
    const cur = this.navEntries.get(nav.key) ?? [];
    this.navStore(nav, nav.single ? [entry] : [...cur, entry]);
  }

  private navStore(nav: Nav, entries: NavEntry[]) {
    this.navEntries.set(nav.key, entries);
    if (nav.path) nav.path.set(entries.filter((e) => e.link === undefined).map((e) => e.value ?? null));
  }

  private isA(v: V, type: string): boolean {
    const t = baseName(type);
    if (isT(v, "rec") || isT(v, "obj")) return v.type.name === t || this.conforms(this.live(v.type), t);
    if (isT(v, "sym")) return v.type === t || (!v.type && this.enumOf(v.name) === t);
    if (typeof v === "number") return /^U?Int\d*$/.test(t);
    if (v instanceof Dbl) return /^(Double|CGFloat|Float\d*)$/.test(t);
    if (typeof v === "string") return /^(String|Substring|UUID|URL)$/.test(t);
    if (typeof v === "boolean") return t === "Bool";
    if (isT(v, "date")) return t === "Date";
    return false;
  }

  private routeFor(nav: Nav, value: V): () => ViewNode[] {
    const route = nav.routes.find((r) => this.isA(value, r.type)) ?? (nav.routes.length === 1 ? nav.routes[0] : undefined);
    if (route) return () => this.build(route.fn, [value]);
    return () => [{ id: "", type: "Image", props: { system: "exclamationmark.triangle.fill" }, mods: [{ m: "font", font: { size: 40 } }, { m: "foreground", color: { name: "yellow" } }] }];
  }

  private navPage(key: string, close: () => void, build: () => ViewNode[]): ViewNode {
    const children = this.inScope(key, close, build);
    return attach({ id: "", type: "Page", props: {}, children } as ViewNode, { kind: "tap", run: close });
  }

  private navPages(nav: Nav): ViewNode[] {
    const pages: ViewNode[] = [];
    const flush = () => {
      while (nav.forced.length && pages.length < 24) {
        const f = nav.forced.shift()!;
        pages.push(this.navPage(`${nav.key}/page{${f.key}}~`, f.close, f.build));
      }
    };
    flush();
    for (let i = 0; i < nav.entries.length && pages.length < 24; i++) {
      const entry = nav.entries[i];
      const link = entry.link;
      const build = link !== undefined ? nav.links.get(link) : this.routeFor(nav, entry.value ?? null);
      if (!build) {
        this.navEntries.set(nav.key, nav.entries.slice(0, i));
        break;
      }
      const close = () => this.navStore(nav, (this.navEntries.get(nav.key) ?? []).slice(0, i));
      pages.push(this.navPage(`${nav.key}/page{${i}:${link ?? this.rowKey(entry.value ?? null, undefined, i)}}~`, close, build));
      flush();
    }
    return pages;
  }

  private navigationView(args: EvArg[], trailing: V[]): V {
    const nav = this.navFor(this.childKey("<NavigationStack>"), arg(args, "path"), false);
    this.navs.push(nav);
    try {
      const children = this.build(trailing[0] ?? arg(args, "root") ?? arg(args, "content"), []);
      const pages = this.navPages(nav);
      return views([{ id: "", type: "NavigationStack", props: {}, children, ...(pages.length ? { label: pages } : {}) }]);
    } finally {
      this.navs.pop();
    }
  }

  private splitView(args: EvArg[], trailing: V[]): V {
    const nav = this.navFor(this.childKey("<NavigationSplitView>"), undefined, true);
    const wide = this.sizeClass.h === "regular";
    const middle = arg(args, "content");
    const detail = arg(args, "detail");
    const stack = (column: string, children: ViewNode[]): ViewNode => ({ id: "", type: "NavigationStack", props: { column }, children });
    this.navs.push(nav);
    try {
      const sidebar = this.build(trailing[0] ?? arg(args, "sidebar"), []);
      if (!wide) {
        const pages = this.navPages(nav);
        [middle, detail].forEach((fn, i) => {
          const chosen = nav.chosen;
          if (fn === undefined || !chosen || !chosen.on() || (pages.length && i === 0)) return;
          nav.chosen = null;
          pages.push(this.navPage(`${nav.key}/page{stage${i}}~`, chosen.clear, () => this.build(fn, [])));
        });
        return views([{ id: "", type: "NavigationStack", props: {}, children: sidebar, ...(pages.length ? { label: pages } : {}) }]);
      }
      const columns = [stack("sidebar", sidebar)];
      if (middle !== undefined) columns.push(stack("content", this.build(middle, [])));
      const pages = this.navPages(nav);
      const shown = pages[pages.length - 1];
      columns.push(stack("detail", shown ? (shown.children ?? []) : this.build(detail, [])));
      return views([{ id: "", type: "SplitView", props: {}, children: columns }]);
    } finally {
      this.navs.pop();
    }
  }

  private navigationLink(args: EvArg[], trailing: V[]): V {
    const nav = this.navs[this.navs.length - 1];
    const first = arg(args, null);
    const value = arg(args, "value");
    const dest = arg(args, "destination");
    const labelFn = arg(args, "label");
    const active = arg(args, "isActive");
    const props: Record<string, unknown> = {};
    let label: ViewNode[] | undefined;
    let page: V | undefined = dest;
    if (first !== undefined && !isT(first, "closure") && !isT(first, "fn")) props.title = this.titleText(first);
    if (labelFn !== undefined) label = this.build(labelFn, []);
    if (dest === undefined && value === undefined) {
      page = trailing[0];
      if (label === undefined && props.title === undefined && trailing.length > 1) label = this.build(trailing[1], []);
    } else if (label === undefined && props.title === undefined && trailing[0] !== undefined) label = this.build(trailing[0], []);
    const link: ViewNode = { id: "", type: "NavigationLink", props, ...(label ? { label } : {}) };
    const key = this.childKey("<NavigationLink>");
    const build = page === undefined ? undefined : () => this.build(page, []);
    if (nav && build) nav.links.set(key, build);
    if (nav && active !== undefined && isT(active, "binding")) {
      if (build && truthy(active.get())) nav.forced.push({ key, build, close: () => active.set(false) });
      return views([attach(link, { kind: "tap", run: () => active.set(true) })]);
    }
    if (!nav || (value === undefined && !build) || value === null) return views([link]);
    const last = nav.entries[nav.entries.length - 1];
    if (nav.single && last && (value !== undefined ? last.link === undefined && keyOf(last.value ?? null) === keyOf(value) : last.link === key)) props.current = true;
    const node = attach(link, { kind: "tap", run: () => this.navGo(nav, value !== undefined ? { value: copyValue(value) } : { link: key }) });
    return views([value !== undefined ? rowNode(node, value, 0) : node]);
  }

  private titleText(v: V): string {
    const nodes = nodesOf(v);
    return nodes ? nodes.map((n) => String(n.props.text ?? n.props.title ?? "")).join("") : describe(v);
  }

  private navigationDestination(args: EvArg[], trailing: V[]) {
    const nav = this.navs[this.navs.length - 1];
    const fn = trailing[0] ?? arg(args, "destination");
    if (!nav || fn === undefined) return;
    const type = arg(args, "for");
    if (type !== undefined) {
      nav.routes.push({ type: isT(type, "type") ? type.name : describe(type).replace(/\.self$/, ""), fn });
      return;
    }
    const item = arg(args, "item");
    const flag = arg(args, "isPresented");
    const key = this.effectKey("destination", fn);
    if (item !== undefined && isT(item, "binding")) {
      const current = item.get();
      if (current !== null) nav.forced.push({ key: `${key}(${this.rowKey(current, undefined, 0)})`, build: () => this.build(fn, [current]), close: () => item.set(null) });
    } else if (flag !== undefined && isT(flag, "binding") && truthy(flag.get())) nav.forced.push({ key, build: () => this.build(fn, []), close: () => flag.set(false) });
  }

  private errorText(v: V): string {
    if (v === null) return "";
    if (typeof v === "string") return v;
    for (const name of ["errorDescription", "localizedDescription"]) {
      if (!isT(v, "rec") && !isT(v, "obj") && !isT(v, "sym")) break;
      const own = this.member(v, name, this.globals);
      if (typeof own === "string" && own) return own;
    }
    return "The operation couldn\u2019t be completed.";
  }

  private guarded(run: () => void) {
    this.tasks.start(() => (run(), null));
  }

  private execute(job: Job): Settled | Need {
    const prevSink = this.sink;
    const prevMode = this.viewMode;
    const prevDeadline = this.deadline;
    const prevWant = this.want;
    this.sink = this.carry;
    this.viewMode = false;
    this.steps = 0;
    this.want = null;
    this.deadline = performance.now() + EVENT_BUDGET;
    job.floor = this.uid;
    const depth = [this.rets.length, this.generics.length];
    try {
      return { value: job.run() };
    } catch (e) {
      if (e instanceof Pause) return e.need;
      if (e instanceof Thrown) return { error: e.value };
      this.report("error", e instanceof RangeError ? "This code recurses too deeply to preview" : e instanceof Error ? e.message : String(e));
      return { value: null };
    } finally {
      this.rets.length = depth[0];
      this.generics.length = depth[1];
      this.deadline = prevDeadline;
      this.sink = prevSink;
      this.viewMode = prevMode;
      this.want = prevWant;
    }
  }

  private sig(kind: string): string {
    return `${this.atFile ?? ""}:${this.atPos}:${kind}`;
  }

  private task(fn: V, key = ""): V {
    const sig = this.sig("task");
    if (this.tasks.replaying) {
      const hit = this.tasks.recall(sig);
      if (hit) return hit.value ?? null;
    }
    if (key) this.tasks.cancelUnder(key);
    const job = this.tasks.start(() => this.plain(() => this.callValue(fn, [], [])), key);
    let cancelled = false;
    const handle: V = {
      t: "host",
      kind: "Task",
      get: (name) => {
        if (name === "isCancelled") return cancelled;
        if (name === "value") return this.tasks.join(job, this.sig("value"));
        if (name === "result") return { t: "sym", name: "success", args: [{ label: null, value: this.tasks.join(job, this.sig("value")) }] };
        return undefined;
      },
      call: (name) => {
        if (name !== "cancel") return undefined;
        if (this.tasks.frozen()) return null;
        cancelled = true;
        this.tasks.cancel(job);
        return null;
      },
    };
    this.tasks.record(sig, handle);
    return handle;
  }

  private sleep(ms: number): V {
    if (!this.host) return null;
    return this.tasks.wait(this.sig("sleep"), (done) => this.tasks.later(ms, () => done({ value: null })));
  }

  private group(fn: V): V {
    const results: Settled[] = [];
    const take = (r: Settled | undefined): V => {
      if (!r) return null;
      if (r.error !== undefined) throw new Thrown(r.error);
      return r.value ?? null;
    };
    const items: V[] = [];
    const self: V = {
      t: "host",
      kind: "TaskGroup",
      data: items,
      get: (name) => (name === "isEmpty" ? !items.length : name === "isCancelled" ? false : undefined),
      call: (name, args, trailing) => {
        if (name === "addTask" || name === "addTaskUnlessCancelled" || name === "async") {
          const body = trailing[0] ?? args[args.length - 1]?.value ?? null;
          const value = this.callValue(body, [], []);
          results.push({ value });
          items.push(value);
          return null;
        }
        if (name === "next") {
          items.shift();
          return take(results.shift());
        }
        if (name === "waitForAll" || name === "cancelAll") return null;
        return undefined;
      },
    };
    return this.callValue(fn, [{ label: null, value: self }], []);
  }

  private urlText(v: V | undefined): string {
    if (typeof v === "string") return v;
    return v === undefined || v === null || isT(v, "opaque") ? "" : describe(v);
  }

  private fetchData(source: V, upload?: V): V {
    const request = isT(source, "rec") ? source.fields : null;
    const url = this.urlText(request ? request.get("url") : source);
    if (!this.host) throw new Thrown(errorValue("URLError", "notConnectedToInternet"));
    if (!/^https?:\/\//i.test(url)) throw new Thrown(errorValue("URLError", "badURL", url));
    const headers: Record<string, string> = {};
    const given = request?.get("allHTTPHeaderFields") ?? null;
    if (isT(given, "dict")) for (const [k, v] of given.m.values()) if (v !== null) headers[describe(k)] = describe(v);
    const body = blobOf(upload ?? request?.get("httpBody") ?? null);
    const host = this.host;
    const reply = this.tasks.wait(this.sig(`load ${url}`), (done) => {
      let live = true;
      host
        .load({ url, method: describe(request?.get("httpMethod") ?? "GET") || "GET", headers, body: body ? base64Of(blobBytes(body)) : null, timeout: num(request?.get("timeoutInterval") ?? 60) })
        .then(
          (r) => live && done("error" in r ? { error: errorValue("URLError", r.error) } : { value: { t: "host", kind: "Reply", data: r, get: () => undefined, call: () => undefined } }),
          () => live && done({ error: errorValue("URLError", "cannotConnectToHost") }),
        );
      return () => {
        live = false;
      };
    });
    const r = isT(reply, "host") ? (reply.data as LoadReply) : null;
    if (!r) return null;
    return { t: "tuple", items: [dataValue({ bytes: bytesOf(r.body) }), this.response(r)], labels: [null, null] };
  }

  private response(r: LoadReply): V {
    const field = (name: string) => Object.entries(r.headers).find(([k]) => k.toLowerCase() === name.toLowerCase())?.[1] ?? null;
    return {
      t: "host",
      kind: "HTTPURLResponse",
      data: r,
      get: (name) => {
        if (name === "statusCode") return r.status;
        if (name === "url") return r.url;
        if (name === "mimeType") return (field("content-type") ?? "").split(";")[0] || null;
        if (name === "expectedContentLength") return Number(field("content-length") ?? -1);
        if (name === "allHeaderFields") return { t: "dict", m: new Map(Object.entries(r.headers).map(([k, v]) => [keyOf(k), [k, v] as [V, V]])) };
        return undefined;
      },
      call: (name, args) => (name === "value" ? field(describe(args[0]?.value ?? "")) : undefined),
    };
  }

  private session(): V {
    return {
      t: "host",
      kind: "URLSession",
      get: (name) => (name === "configuration" ? { t: "opaque", name: "URLSessionConfiguration" } : undefined),
      call: (name, args, trailing) => {
        const source = arg(args, "from") ?? arg(args, "for") ?? arg(args, "with") ?? arg(args, null) ?? null;
        if (name === "data" || name === "download") return this.fetchData(source);
        if (name === "upload") return this.fetchData(source, arg(args, "from"));
        if (name === "dataTaskPublisher")
          return publisher((emit, end) => {
            const job = this.tasks.start(() => {
              try {
                emit(this.fetchData(source));
                end(null);
              } catch (e) {
                if (!(e instanceof Thrown)) throw e;
                end(e.value);
              }
              return null;
            });
            return () => this.tasks.cancel(job);
          }, this.combineHost);
        if (name === "dataTask") {
          const fn = trailing[0] ?? arg(args, "completionHandler");
          const run = () => {
            let out: V = null;
            let error: V = null;
            try {
              out = this.fetchData(source);
            } catch (e) {
              if (!(e instanceof Thrown)) throw e;
              error = e.value;
            }
            const parts = isT(out, "tuple") ? out.items : [null, null];
            return this.callValue(fn ?? null, [parts[0], parts[1], error].map((value) => ({ label: null, value })), []);
          };
          return { t: "host", kind: "URLSessionDataTask", get: () => undefined, call: (inner) => (inner === "resume" ? (this.tasks.start(run), null) : inner === "cancel" ? null : undefined) };
        }
        return undefined;
      },
    };
  }

  forgetResources(): boolean {
    const had = this.resources.size > 0;
    this.resources.clear();
    return had;
  }

  private resource(name: string): Blob | null {
    const hit = this.resources.get(name);
    if (hit !== undefined) {
      this.tasks.pass(`file ${name}`);
      return hit;
    }
    const host = this.host;
    if (!host || (this.bundle && !this.bundle.has(name.toLowerCase()))) return null;
    this.tasks.wait(`file ${name}`, (done) => {
      host.file(name).then(
        (body) => {
          this.resources.set(name, body === null ? null : { bytes: bytesOf(body) });
          done({ value: null });
        },
        () => {
          this.resources.set(name, null);
          done({ value: null });
        },
      );
      return () => undefined;
    });
    return this.resources.get(name) ?? null;
  }

  private mainBundle(): V {
    const find = (args: EvArg[], ext: string): V => {
      const name = arg(args, "forResource") ?? null;
      const kind = arg(args, ext) ?? null;
      if (name === null) return null;
      const file = `${describe(name)}${kind !== null && describe(kind) ? `.${describe(kind).replace(/^\./, "")}` : ""}`;
      if (this.bundle && !this.bundle.has(file.toLowerCase())) return null;
      return `bundle:${file}`;
    };
    return {
      t: "host",
      kind: "Bundle",
      get: (name) => {
        if (name === "bundleIdentifier") return "com.example.app";
        if (name === "infoDictionary") {
          const pairs: [string, V][] = [["CFBundleShortVersionString", "1.0"], ["CFBundleVersion", "1"], ["CFBundleName", "App"], ["CFBundleDisplayName", "App"]];
          return { t: "dict", m: new Map(pairs.map(([k, v]) => [keyOf(k), [k, v] as [V, V]])) };
        }
        return undefined;
      },
      call: (name, args) => {
        if (name === "url") return find(args, "withExtension");
        if (name === "path") return find(args, "ofType");
        if (name === "object") return ({ CFBundleShortVersionString: "1.0", CFBundleVersion: "1", CFBundleName: "App", CFBundleDisplayName: "App" } as Record<string, V>)[describe(arg(args, "forInfoDictionaryKey") ?? "")] ?? null;
        return undefined;
      },
    };
  }

  private contents(url: V): Blob {
    const at = this.urlText(url);
    if (at.startsWith("bundle:")) {
      const hit = this.resource(at.slice(7));
      if (hit) return hit;
      throw new Thrown(errorValue("NSError", "fileReadNoSuchFile", at.slice(7)));
    }
    const out = this.fetchData(at);
    return (isT(out, "tuple") && blobOf(out.items[0])) || { text: "" };
  }

  private codingHost: CodingHost = {
    decl: (name) => this.types.get(name),
    inner: (owner, name) => this.inner.get(`${owner}.${name}`),
    stored: (decl) => this.stored(this.live(decl)),
    raw: (decl, name) => this.caseRaw(decl, name),
    build: (decl, fields) => (decl.kind === "class" ? { t: "obj", type: decl, fields, uid: this.uid++ } : { t: "rec", type: decl, fields }),
    custom: (decl) => this.related(decl).flatMap((d) => d.inits).find((m) => m.params.length === 1 && m.params[0].label === "from" && /\bDecoder$/.test(m.params[0].type.trim())),
    construct: (decl, args) => this.construct(decl, args, []),
    initial: (prop, decl) => (prop.init ? this.scoped(prop.file, false, () => coerce(this.evalExpr(prop.init!, new Env(this.globals, { value: { t: "type", name: decl.name }, decl })), prop.type)) : undefined),
    encoder: (decl) => this.members(this.live(decl)).methods.get("encode")?.find((m) => m.params.length === 1 && m.params[0].label === "to"),
    encode: (v, method, into) => {
      if (isT(v, "rec") || isT(v, "obj")) this.callMethod(method, [{ label: "to", value: into }], [], new Env(this.globals, { value: v, decl: this.live(v.type) }));
    },
    call: (fn, args) => this.plain(() => this.callValue(fn, args.map((value) => ({ label: null, value })), [])),
    warn: (message) => this.report("error", message),
  };

  private coder(encoding: boolean): V {
    const options: CodingOptions = { snake: false, dates: "deferredToDate", pretty: false, sorted: false };
    const formats = (v: V): string[] => (Array.isArray(v) ? v.flatMap(formats) : isT(v, "sym") ? [v.name] : []);
    return {
      t: "host",
      kind: encoding ? "JSONEncoder" : "JSONDecoder",
      get: () => null,
      call: (name, args) => {
        const v = args[0]?.value ?? null;
        if (name === "set:keyDecodingStrategy" || name === "set:keyEncodingStrategy") options.snake = isT(v, "sym") && /SnakeCase/.test(v.name);
        else if (name === "set:dateDecodingStrategy" || name === "set:dateEncodingStrategy") {
          options.dates = isT(v, "sym") ? v.name : "deferredToDate";
          options.dateFn = isT(v, "sym") ? v.args?.[0]?.value : undefined;
        } else if (name === "set:outputFormatting") {
          const wanted = formats(v);
          options.pretty = wanted.includes("prettyPrinted");
          options.sorted = wanted.includes("sortedKeys");
        } else if (name === "encode" && encoding) return dataValue({ text: new Coder(this.codingHost, options).write(v) });
        else if (name === "decode" && !encoding) {
          const blob = blobOf(arg(args, "from") ?? null);
          if (!blob) return null;
          let json: Json;
          try {
            json = JSON.parse(blobText(blob).replace(/^\uFEFF/, "")) as Json;
          } catch {
            this.report("error", "JSON: this is not valid JSON");
            throw new Thrown(errorValue("DecodingError", "dataCorrupted", "The given data was not valid JSON."));
          }
          return new Coder(this.codingHost, options).decode(typeNameOf(v), json);
        } else return undefined;
        return null;
      },
    };
  }

  private urlParts(text: string): V {
    const at = /^([a-z][\w+.-]*):\/\/([^/?#]*)([^?#]*)(?:\?([^#]*))?(?:#(.*))?$/i.exec(text);
    const parts: Record<string, V> = { scheme: at?.[1] ?? null, host: at?.[2] ?? null, path: at?.[3] ?? text, query: at?.[4] ?? null, fragment: at?.[5] ?? null };
    const item = this.types.get("URLQueryItem")!;
    const make = (name: string, value: string | null): V => ({ t: "rec", type: item, fields: new Map<string, V>([["name", name], ["value", value]]) });
    let items: V = typeof parts.query === "string" ? parts.query.split("&").filter(Boolean).map((q) => make(decodeURIComponent(q.split("=")[0]), q.includes("=") ? decodeURIComponent(q.slice(q.indexOf("=") + 1)) : null)) : null;
    const build = (): string => {
      const query = Array.isArray(items)
        ? items.map((q) => (isT(q, "rec") ? `${encodeURIComponent(describe(q.fields.get("name") ?? ""))}${(q.fields.get("value") ?? null) === null ? "" : `=${encodeURIComponent(describe(q.fields.get("value") ?? ""))}`}` : "")).join("&")
        : parts.query === null
          ? ""
          : describe(parts.query);
      return `${parts.scheme ? `${describe(parts.scheme)}://` : ""}${describe(parts.host)}${describe(parts.path)}${query ? `?${query}` : ""}${parts.fragment ? `#${describe(parts.fragment)}` : ""}`;
    };
    return {
      t: "host",
      kind: "URLComponents",
      get: (name) => (name === "url" || name === "string" ? build() : name === "queryItems" ? items : name in parts ? parts[name] : undefined),
      call: (name, args) => {
        const key = /^set:(.+)$/.exec(name)?.[1];
        if (!key) return undefined;
        if (key === "queryItems") items = args[0]?.value ?? null;
        else {
          parts[key] = args[0]?.value ?? null;
          if (key === "query") items = null;
        }
        return null;
      },
    };
  }

  private timer(args: EvArg[]): V {
    const ms = Math.max(16, num(arg(args, "every") ?? 1) * 1000);
    const data = { ms, off: false };
    const self: V = {
      t: "host",
      kind: "Timer",
      data,
      get: (name) => (name === "upstream" ? self : undefined),
      call: (name) => {
        if (name === "autoconnect" || name === "connect" || name === "share" || name === "eraseToAnyPublisher") return self;
        if (name !== "cancel" && name !== "invalidate") return undefined;
        data.off = true;
        return null;
      },
    };
    return self;
  }

  private receive(args: EvArg[], trailing: V[]) {
    const source = arg(args, null) ?? null;
    const fn = trailing[0] ?? arg(args, "perform");
    const heard = sourceOf(source);
    if (heard && fn) this.receiversNow.set(this.effectKey("receive", fn), { source: heard, fn });
    if (fn === undefined || fn === null || !isT(source, "host") || source.kind !== "Timer") return;
    const data = source.data as { ms: number; off: boolean };
    if (!data.off) this.tickersNow.set(this.effectKey("receive", fn), { ms: data.ms, fn });
  }

  private afterwards(ms: number, fn: V) {
    if (this.tasks.frozen()) return;
    this.tasks.later(ms, () => {
      this.guarded(() => void this.callValue(fn, [], []));
      this.onWake?.();
    });
  }

  private defaults(): V {
    const lens = this.prefix;
    const at = (args: EvArg[]) => `${lens}@app#${describe(arg(args, "forKey") ?? arg(args, "for") ?? "")}`;
    const zero: Record<string, V> = { integer: 0, double: new Dbl(0), float: new Dbl(0), bool: false };
    return {
      t: "host",
      kind: "UserDefaults",
      get: () => undefined,
      call: (name, args) => {
        const k = at(args);
        if (name === "set" || name === "setValue") {
          if (!this.tasks.frozen()) this.state.set(k, copyValue(args[0]?.value ?? null));
          return null;
        }
        if (name === "removeObject") {
          if (!this.tasks.frozen()) this.state.delete(k);
          return null;
        }
        if (name === "synchronize" || name === "register") return null;
        if (["integer", "double", "float", "bool", "string", "array", "data", "object", "value", "stringArray", "dictionary", "url"].includes(name)) return this.state.get(k) ?? zero[name] ?? null;
        return undefined;
      },
    };
  }

  private picture(url: string): "wait" | "ok" | "fail" {
    const hit = this.pictures.get(url);
    if (hit) return hit;
    if (!this.host) return "wait";
    if (!/^(https?:|bundle:|data:image\/|sample:|local:)/i.test(url)) {
      this.pictures.set(url, "fail");
      return "fail";
    }
    this.pictures.set(url, "wait");
    const era = this.webEra;
    const settle = (ok: boolean) => {
      if (era === this.webEra || !/^https?:/i.test(url)) this.pictureDone(url, ok);
    };
    this.host.picture(url).then(settle, () => settle(false));
    return "wait";
  }

  private asyncImage(args: EvArg[], trailing: V[]): V {
    const url = this.urlText(arg(args, "url"));
    const status = url ? this.picture(url) : "wait";
    const image: ViewNode = { id: "", type: "Image", props: { name: `remote:${url}` } };
    const holder = arg(args, "placeholder");
    const content = trailing[0] ?? arg(args, "content");
    if (holder !== undefined) return views(status === "ok" ? this.build(content, [views([image])]) : this.build(holder, []));
    if (content === undefined) return views([status === "ok" ? image : { id: "", type: "Color", props: { color: { name: "systemGray5" } } }]);
    const phase: V = status === "ok" ? { t: "sym", name: "success", args: [{ label: null, value: views([image]) }] } : status === "fail" ? { t: "sym", name: "failure", args: [{ label: null, value: errorValue("URLError", "badServerResponse") }] } : { t: "sym", name: "empty" };
    return views(this.build(content, [phase]));
  }

  private flushEffects() {
    const run = this.effects;
    this.effects = [];
    for (const fx of run) this.guarded(fx);
  }

  private report(kind: Issue["kind"], message: string) {
    const k = `${kind}|${message}|${this.atFile ?? ""}|${this.atPos}`;
    if (!this.sink.has(k) && this.sink.size < 200) this.sink.set(k, { kind, message, file: this.atFile, pos: this.atPos });
  }

  private note(feature: string) {
    this.notes.add(feature);
    this.report("unsupported", feature);
  }

  private issueList(): Issue[] {
    return [...this.issues.values()].map((i) => {
      const src = i.file !== undefined ? this.files.get(i.file)?.src : undefined;
      const at = src !== undefined && i.pos >= 0 ? lineCol(src, i.pos) : { line: 0, column: 0 };
      return { kind: i.kind, message: i.message, file: i.file, ...at };
    });
  }

  private tick() {
    if ((++this.steps & 127) === 0 && performance.now() > this.deadline) throw new Abort(SLOW);
  }

  private touch(file: string | undefined) {
    if (file === undefined) return;
    for (const set of this.tracking) set.add(file);
  }

  private scoped<T>(file: string | undefined, view: boolean, run: () => T): T {
    const prevFile = this.curFile;
    const prevMode = this.viewMode;
    const prevAtFile = this.atFile;
    const prevAtPos = this.atPos;
    if (file !== undefined) {
      this.curFile = file;
      this.touch(file);
    }
    this.viewMode = view;
    try {
      const result = run();
      this.atFile = prevAtFile;
      this.atPos = prevAtPos;
      return result;
    } finally {
      this.curFile = prevFile;
      this.viewMode = prevMode;
    }
  }

  private fresh(k: string): { value: V; deps: Map<string, number> } | undefined {
    const hit = this.statics.get(k);
    if (!hit) return undefined;
    for (const [f, version] of hit.deps) {
      if (this.files.get(f)?.version !== version) {
        this.statics.delete(k);
        return undefined;
      }
    }
    if (this.tracking.length) for (const f of hit.deps.keys()) this.touch(f);
    return hit;
  }

  private cached(key: string, file: string | undefined, label: string, compute: () => V): V {
    if (this.overrides.size) {
      const forced = this.overrides.get(key);
      if (forced !== undefined) return forced;
    }
    const signature = this.prefix + key;
    const hit = this.fresh(key) ?? this.fresh(signature);
    if (hit) return hit.value;
    const deps = new Set<string>();
    if (file !== undefined) deps.add(file);
    this.tracking.push(deps);
    const outer = this.deadline;
    this.deadline = Math.min(outer, performance.now() + STATIC_BUDGET);
    let value: V;
    try {
      value = this.scoped(file, false, compute);
    } catch (e) {
      if (!(e instanceof Abort) || performance.now() > outer) throw e;
      this.report("skipped", label);
      value = { t: "opaque", name: label };
    } finally {
      this.deadline = outer;
      this.tracking.pop();
    }
    for (const f of deps) this.touch(f);
    const stamped = new Map<string, number>();
    for (const f of deps) stamped.set(f, this.files.get(f)?.version ?? 0);
    this.statics.set(isT(value, "obj") || isT(value, "opaque") || (isT(value, "host") && value.kind === "ModelContainer") ? key : signature, { value, deps: stamped });
    return value;
  }

  private assign(n: ViewNode, id: string, depth: number, stats: RenderResult["stats"]) {
    n.id = id;
    stats.views++;
    stats.depth = Math.max(stats.depth, depth);
    const h = handlerOf(n);
    if (h) {
      n.event = id;
      this.handlers.set(id, h);
    }
    const used = new Set<string>();
    n.children?.forEach((c, i) => {
      const key = keyOfNode(c);
      const own = key === undefined || used.has(key) ? String(i) : `~${key}`;
      if (key !== undefined) used.add(key);
      this.assign(c, `${id}.${own}`, depth + 1, stats);
    });
    n.label?.forEach((c, i) => this.assign(c, `${id}.l${i}`, depth + 1, stats));
    const options = n.props.options as { label: ViewNode[] }[] | undefined;
    options?.forEach((o, k) => o.label.forEach((c, i) => this.assign(c, `${id}.o${k}.${i}`, depth + 1, stats)));
    n.mods?.forEach((m, j) => {
      for (const [slot, list] of modViews(m)) list.forEach((c, i) => this.assign(c, `${id}.${slot}${j}.${i}`, depth + 1, stats));
      if (m.m === "shadow" || m.m === "glass" || (m.m === "background" && m.material)) stats.heavy++;
      const mh = handlerOf(m);
      if (mh && "event" in m) {
        m.event = `${id}.e${j}`;
        this.handlers.set(m.event, mh);
      }
    });
  }

  private evalTarget(ast: FileAST, key: string): ViewNode[] {
    const [kind, name] = [key.slice(0, key.indexOf(":")), key.slice(key.indexOf(":") + 1)];
    const env = this.globals.child();
    if (kind === "preview") {
      const p = ast.previews[Number(name)];
      if (!p) return [];
      if (p.family) return this.widgetPreview(p, env);
      return p.traits.reduce((nodes, e) => this.previewTrait(nodes, e), this.toNodes(this.runBody(p.body, env)));
    }
    const decl = this.types.get(name);
    if (!decl) return [];
    if (kind === "view") return this.instantiateView(decl, [], [], `root:${name}`);
    if (kind === "widget") return this.widgetBoxes(this.toNodes(this.construct(decl, [], [])), null, null);
    if (kind === "provider") {
      const prop = this.findProp(decl, "previews");
      if (!prop) return [];
      const run = () => this.toNodes(this.propValue(prop, new Env(this.globals, { value: { t: "type", name }, decl })));
      this.askedFamily = null;
      const nodes = run();
      const asked = this.askedFamily as string | null;
      return asked && asked !== "systemSmall" ? this.inFamily(asked, run) : nodes;
    }
    if (kind === "app") {
      const prop = this.findProp(decl, "body");
      if (!prop) return [];
      const inst: Inst = { decl, fields: new Map(), key: `app:${name}`, counters: new Map(), fresh: new Set() };
      this.initFields(inst, [], [], new Env(this.globals, { inst }));
      return this.withInst(inst, () => this.toNodes(this.propValue(prop, new Env(this.globals, { inst }))));
    }
    return [];
  }

  private widgetFamily = "systemSmall";
  private askedFamily: string | null = null;
  private widgetEntries = new Map<string, { entry: V }>();

  private inFamily<T>(family: string, run: () => T): T {
    const outer = this.widgetFamily;
    this.widgetFamily = family;
    try {
      return run();
    } finally {
      this.widgetFamily = outer;
    }
  }

  private widgetPreview(p: FileAST["previews"][number], env: Env): ViewNode[] {
    const family = symName(this.plain(() => this.evalExpr(p.family!, env)), "systemSmall");
    const first = (body: Stmt[]): V => {
      const at = body.findIndex((s) => s.k === "expr" || s.k === "return");
      const v = this.plain(() => this.runBody(at < 0 ? body : body.slice(0, at + 1), env.child()));
      return Array.isArray(v) ? (v[0] ?? null) : v;
    };
    const nodes = this.toNodes(this.plain(() => this.runBody(p.body, env)));
    const entry = p.timeline ? first(p.timeline) : p.provider ? this.widgetEntry(first(p.provider), family, "preview") : null;
    return this.widgetBoxes(nodes, family, entry);
  }

  private widgetBoxes(nodes: ViewNode[], only: string | null, entry: V): ViewNode[] {
    const boxes = nodes.flatMap((n) => {
      if (n.type !== "WidgetConfig") return [];
      const { provider, content, families, bleed, name } = n.props as { provider: V; content: V; families?: string[]; bleed?: boolean; name?: string };
      return (only ? [only] : shownFamilies(families, this.size.width)).map((family) =>
        this.inFamily(family, () => {
          const given = entry ?? this.widgetEntry(provider, family, String(n.props.kind ?? ""));
          return { box: widgetBox(this.build(content, [given]), family, this.size.width, bleed === true), name: family.startsWith("accessory") ? "" : (name ?? "") };
        }),
      );
    });
    return boxes.length ? [widgetBoard(boxes)] : [];
  }

  private widgetEntry(provider: V, family: string, kind: string): V {
    if (!isT(provider, "rec") && !isT(provider, "obj")) return null;
    const decl = this.live(provider.type);
    const key = `${this.prefix}${kind}|${decl.name}|${family}`;
    const known = this.widgetEntries.get(key);
    const slot = known ?? { entry: null as V };
    const env = new Env(this.globals, { value: provider, decl });
    const sized = this.size;
    const context: V = { t: "host", kind: "TimelineProviderContext", get: (name) => (name === "family" ? { t: "sym", name: family } : name === "isPreview" ? false : name === "displaySize" ? this.widgetSize(family, sized.width) : undefined), call: () => undefined };
    const firstOf = (v: V): V => {
      const list = isT(v, "host") && v.kind === "Timeline" ? (v.data as V) : v;
      return Array.isArray(list) ? (list[0] ?? null) : list;
    };
    const take = (v: V) => {
      const found = firstOf(v);
      if (found !== null) slot.entry = found;
    };
    const done: V = { t: "fn", name: "completion", call: (args) => (take(args[0]?.value ?? null), null) };
    const call = (name: string) => {
      const method = this.findMethod(decl, name, false);
      if (!method) return false;
      const given = method.params.map((p): EvArg => ({ label: p.label, value: p.label === "in" ? context : p.label === "for" ? this.widgetIntent(p.type) : done }));
      const waits = method.params.some((p) => p.label !== "in" && p.label !== "for");
      this.guarded(() => {
        const v = this.callMethod(method, given, [], env);
        if (!waits) take(v);
      });
      return true;
    };
    if (slot !== known) {
      this.widgetEntries.set(key, slot);
      if (!call("getTimeline") && !call("timeline") && !call("getSnapshot")) call("snapshot");
    }
    if (slot.entry !== null) return slot.entry;
    const early = this.findMethod(decl, "placeholder", false);
    return early ? this.plain(() => this.callMethod(early, [{ label: "in", value: context }], [], env)) : null;
  }

  private widgetIntent(type: string): V {
    const decl = this.types.get(type.trim());
    return decl ? this.construct(decl, [], []) : null;
  }

  private widgetSize(family: string, width: number): V {
    const s = familySize(family, width);
    return { t: "host", kind: "CGSize", get: (name) => (name === "width" ? new Dbl(s.width) : name === "height" ? new Dbl(s.height) : undefined), call: () => undefined };
  }

  private ctx(): Ctx {
    return (this.context ??= {
      call: (fn, args) => this.plain(() => this.callValue(fn, args.map((value) => ({ label: null, value })), [])),
      build: (fn, args) => this.build(fn, args ?? []),
      scheme: this.scheme,
      size: this.size,
      wide: this.sizeClass.h === "regular",
      watch: this.platform === "watchOS",
      note: (f) => this.note(f),
      format: (v, style) => this.formatValue(v, style),
      present: (kind, fn, args, close, bye) => this.present(kind, fn, args, close, bye),
      row: (item, index, base, id, fn) => this.row(item, index, base, id, fn),
      rowBase: () => this.childKey("<ForEach>"),
      update: (fn, value, slot) => this.plain(() => this.updateGesture(fn, value, slot)),
      editing: () => this.editModes.get(this.editKey()) === true,
      editToggle: () => {
        const key = this.editKey();
        return () => this.setEditing(key, this.editModes.get(key) !== true);
      },
      choose: (on, clear) => {
        const nav = this.navs[this.navs.length - 1];
        if (nav) nav.chosen = { on, clear };
      },
      failure: (v) => this.errorText(v),
    });
  }

  private nativeHost(): NativeHost {
    return {
      ctx: this.ctx(),
      measure: (kind) => this.measure(kind),
      key: (name) => this.childKey(`<${name}>`),
      make: (type, given) => {
        if (type === "CGPoint") return point(num(given.x ?? 0), num(given.y ?? 0));
        const decl = this.types.get(type);
        if (!decl) return null;
        const fields = new Map<string, V>(Object.entries(given));
        return decl.kind === "class" ? { t: "obj", type: decl, fields, uid: this.uid++ } : { t: "rec", type: decl, fields };
      },
      read: (target, name) => (target === null ? null : this.member(target, name, this.globals)),
      write: (target, name, value) => {
        if (!isT(target, "obj") && !isT(target, "rec")) return;
        const decl = this.live(target.type);
        this.storeField(target, decl, this.findProp(decl, name), name, value);
      },
      seen: this.mapsSeen,
      flag: (key) => ({ get: () => this.state.get(key) === true, set: (on) => void (this.tasks.frozen() || this.state.set(key, on)) }),
    };
  }

  private bridged(decl: TypeDecl, args: EvArg[], trailing: V[]): V {
    const key = this.childKey(decl.name);
    const inst: Inst = { decl, fields: new Map(), key, counters: new Map(), fresh: new Set() };
    const env = new Env(this.globals, { inst });
    const run = (name: string, given: EvArg[]) => {
      const method = this.findMethod(decl, name, false);
      return method ? this.plain(() => this.callMethod(method, given, [], env)) : undefined;
    };
    try {
      const made = this.withInst(inst, () =>
        this.scoped(decl.file, false, () => {
          this.initFields(inst, args, trailing, env);
          const known = this.natives.get(key);
          const coordinator = known?.coordinator ?? run("makeCoordinator", []) ?? null;
          const context: V = { t: "tuple", items: [coordinator, null, null], labels: ["coordinator", "environment", "transaction"] };
          const given = { label: "context", value: context };
          const view = known?.view ?? run("makeUIView", [given]) ?? run("makeUIViewController", [given]) ?? null;
          this.natives.set(key, { view, coordinator });
          if (view !== null) void (run("updateUIView", [{ label: null, value: view }, given]) ?? run("updateUIViewController", [{ label: null, value: view }, given]));
          return view;
        }),
      );
      if (isT(made, "obj")) {
        const base = [this.live(made.type), ...this.related(this.live(made.type))].find((d) => d.file === KIT_FILE);
        if (base) {
          const out = this.withInst(inst, () => bridgedNode(made, base.name, this.nativeHost(), decl.name));
          if (out.type === "Unsupported") this.note(`~${decl.name}`);
          return views([out]);
        }
      }
    } catch (e) {
      if (!(e instanceof Fault) || e instanceof Abort) throw e;
    }
    this.note(`~${decl.name}`);
    return views([{ id: "", type: "Unsupported", props: { name: decl.name, kind: "native" } }]);
  }

  private photo(src: string, type: string): V {
    const status = this.picture(src);
    this.tasks.pass(`photo ${src}`);
    if (status === "wait") {
      if (!this.host) return null;
      this.tasks.wait(`photo ${src}`, (done) => this.pictureReady(src, () => done({ value: null })));
      if (this.picture(src) !== "ok") return null;
    } else if (status === "fail") return null;
    if (type === "Image") return views([{ id: "", type: "Image", props: { name: `remote:${src}` } }]);
    if (type === "UIImage") return imageValue({ src });
    return dataValue({ text: src, src });
  }

  private pictureReady(src: string, done: () => void): () => void {
    let live = true;
    const list = this.pictureWaiters.get(src) ?? [];
    list.push(() => live && done());
    this.pictureWaiters.set(src, list);
    return () => {
      live = false;
    };
  }

  private pictureWaiters = new Map<string, (() => void)[]>();

  private pictureDone(url: string, ok: boolean) {
    this.pictures.set(url, ok ? "ok" : "fail");
    const list = this.pictureWaiters.get(url) ?? [];
    this.pictureWaiters.delete(url);
    for (const run of list) run();
    this.onWake?.();
  }

  private uiImage(args: EvArg[]): V {
    const named = arg(args, "named");
    const system = arg(args, "systemName");
    if (system !== undefined) return imageValue({ system: describe(system) });
    if (named !== undefined) return imageValue({ name: describe(named) });
    const blob = blobOf(arg(args, "data") ?? null);
    if (!blob) {
      const file = arg(args, "contentsOfFile");
      if (file === undefined || file === null) return null;
      return this.picture(describe(file)) === "fail" ? null : imageValue({ src: describe(file) });
    }
    blob.src ??= `data:image/*;base64,${base64Of(blobBytes(blob))}`;
    return this.picture(blob.src) === "fail" ? null : imageValue({ src: blob.src });
  }

  private plain<T>(run: () => T): T {
    const prev = this.viewMode;
    this.viewMode = false;
    try {
      return run();
    } finally {
      this.viewMode = prev;
    }
  }

  private build(fn: V | undefined, args: V[]): ViewNode[] {
    if (fn === undefined || fn === null) return [];
    const prev = this.viewMode;
    this.viewMode = true;
    try {
      const v = isT(fn, "closure") || isT(fn, "fn") ? this.callValue(fn, args.map((value) => ({ label: null, value })), []) : fn;
      return this.toNodes(v);
    } finally {
      this.viewMode = prev;
    }
  }

  private toNodes(v: V): ViewNode[] {
    if (v === null || v === undefined) return [];
    const n = nodesOf(v);
    if (n) return n;
    if (isT(v, "color")) return [{ id: "", type: "Color", props: { color: v.spec } }];
    if (isT(v, "sym")) {
      const c = namedColor(v.name, this.scheme);
      if (c) return [{ id: "", type: "Color", props: { color: c } }];
    }
    if (typeof v === "string") return [{ id: "", type: "Text", props: { text: v } }];
    if (isT(v, "opaque") && v.view) return [this.placeholderNode(v.name)];
    if (isT(v, "host")) return hostNodes(v) ?? [];
    return [];
  }

  private placeholderNode(name: string): ViewNode {
    const base = name.replace(/^<|>$/g, "").split(".")[0];
    this.note(base);
    return { id: "", type: "Unsupported", props: { name: base, kind: "view" } };
  }

  private withInst<T>(inst: Inst, fn: () => T): T {
    this.stack.push(inst);
    try {
      return fn();
    } finally {
      this.stack.pop();
    }
  }

  private rootCounters = new Map<string, number>();
  private stateSeen = new Set<string>();
  private stateMeta = new Map<string, { owner: string; name: string; attr: string; type: string | null }>();

  stateEntries(): StateEntry[] {
    const out: StateEntry[] = [];
    for (const key of this.stateSeen) {
      const meta = this.stateMeta.get(key);
      if (!meta || !this.state.has(key)) continue;
      const value = this.state.get(key) ?? null;
      let cases: string[] | null = null;
      if (isT(value, "sym") && value.type) {
        const decl = this.types.get(value.type);
        if (decl?.kind === "enum" && decl.cases.length) cases = decl.cases.map((c) => c.name).slice(0, 40);
      }
      out.push({ key, ...meta, value, cases });
      if (out.length >= 200) break;
    }
    return out;
  }

  setStateValue(key: string, value: V): boolean {
    const meta = this.stateMeta.get(key);
    if (!meta || !this.state.has(key)) return false;
    this.state.set(key, coerce(value, meta.type));
    this.carry.clear();
    return true;
  }

  private childKey(name: string): string {
    const parent = this.stack[this.stack.length - 1];
    const counters = parent ? parent.counters : this.rootCounters;
    const n = (counters.get(name) ?? 0) + 1;
    counters.set(name, n);
    return parent ? `${parent.key}/${name}#${n}` : n === 1 ? `root:${name}` : `root:${name}#${n}`;
  }

  private measured = new Map<string, { width: number; height: number }>();

  setMeasured(key: string, width: number, height: number): boolean {
    const prev = this.measured.get(key);
    if (prev && Math.abs(prev.width - width) < 0.5 && Math.abs(prev.height - height) < 0.5) return false;
    if (this.measured.size > 4000) this.measured.clear();
    this.measured.set(key, { width, height });
    return true;
  }

  private measure(kind: string): { key: string; width: number; height: number; known: boolean } {
    const key = `${this.childKey(`<${kind}>`)}@${this.size.width}x${this.size.height}`;
    const hit = this.measured.get(key);
    if (hit) return { key, width: hit.width, height: hit.height, known: true };
    return { key, width: this.size.width, height: kind === "GeometryReader" ? this.size.height : this.size.width, known: false };
  }

  private shapeView(value: V, decl: TypeDecl): V {
    const method = this.findMethod(decl, "path", false);
    if (!method) return value;
    const m = this.measure("Shape");
    const made = this.callMethod(method, [{ label: "in", value: rect(0, 0, m.width, m.height) }], [], new Env(this.globals, { value, decl }));
    const cmds = pathOf(made) ?? [];
    return views([{ id: "", type: "Path", props: { cmds: cmds.map((c) => c.slice()), box: [m.width, m.height], measure: m.key } }]);
  }

  private canvasView(args: EvArg[], trailing: V[]): V {
    const fn = trailing[0] ?? arg(args, "renderer");
    const m = this.measure("Canvas");
    const ops: DrawOp[] = [];
    if (fn !== undefined) {
      const painter = {
        color: (v: V | undefined) => toColor(v, this.scheme),
        text: (v: V | undefined) => {
          const nodes = v === undefined ? null : typeof v === "string" ? [{ id: "", type: "Text", props: { text: v } } as ViewNode] : nodesOf(v);
          const n = nodes?.[0];
          if (!n || n.type !== "Text") return null;
          const font = n.mods?.find((x) => x.m === "font") as Extract<Mod, { m: "font" }> | undefined;
          const fg = n.mods?.find((x) => x.m === "foreground") as Extract<Mod, { m: "foreground" }> | undefined;
          return { text: String(n.props.text ?? ""), size: font?.font.size, weight: font?.font.weight, color: fg?.color };
        },
        run: (f: V, values: V[]) => void this.plain(() => this.callValue(f, values.map((value) => ({ label: null, value })), [])),
      };
      this.plain(() => this.callValue(fn, [{ label: null, value: makeContext(ops, painter) }, { label: null, value: size(m.width, m.height) }], []));
    }
    return views([{ id: "", type: "Canvas", props: { ops, box: [m.width, m.height], measure: m.key } }]);
  }

  private geometryView(trailing: V[]): V {
    const m = this.measure("GeometryReader");
    const frame = rect(0, 0, m.width, m.height);
    const proxy: V = {
      t: "host",
      kind: "GeometryProxy",
      get: (name) => {
        if (name === "size") return size(m.width, m.height);
        if (name === "safeAreaInsets") return { t: "tuple", items: [new Dbl(0), new Dbl(0), new Dbl(0), new Dbl(0)], labels: ["top", "leading", "bottom", "trailing"] };
        return undefined;
      },
      call: (name) => (name === "frame" || name === "bounds" ? frame : undefined),
    };
    const children = this.build(trailing[0], [proxy]);
    return views([{ id: "", type: "ZStack", props: { alignment: "topLeading", measure: m.key, geometry: true }, children, mods: [{ m: "frame", maxWidth: "inf", maxHeight: "inf", alignment: "topLeading" }] }]);
  }

  private effectKey(kind: string, fn: V): string {
    const inst = this.stack[this.stack.length - 1];
    const where = isT(fn, "closure") ? `${fn.file ?? ""}:${(fn.fn as Closure).pos ?? 0}` : isT(fn, "fn") ? fn.name : "";
    return `${inst ? inst.key : "root"}!${kind}@${where}`;
  }

  private effect(kind: string, fn: V | undefined) {
    if (fn === undefined || fn === null || !(isT(fn, "closure") || isT(fn, "fn"))) return;
    const k = this.effectKey(kind, fn);
    if (this.appeared.has(k)) return;
    this.appeared.add(k);
    this.effects.push(() => void this.callValue(fn, [], []));
  }

  private longTask(fn: V | undefined, id: V | undefined) {
    if (fn === undefined || fn === null || !(isT(fn, "closure") || isT(fn, "fn"))) return;
    const k = this.effectKey("task", fn);
    const now = id === undefined ? "" : keyOf(id);
    if (this.appeared.has(k) && this.taskIds.get(k) === now) return;
    this.appeared.add(k);
    this.taskIds.set(k, now);
    this.effects.push(() => void this.task(fn, k));
  }

  private watch(args: EvArg[], trailing: V[]) {
    const value = arg(args, "of");
    const fn = trailing[0] ?? arg(args, "perform");
    if (value === undefined || fn === undefined || !isT(fn, "closure")) return;
    const k = this.effectKey("change", fn);
    const now = keyOf(value);
    const before = this.watched.get(k);
    this.watched.set(k, now);
    this.previous.set(k, value);
    const run = () => {
      const old = this.before.get(k) ?? null;
      const values = fn.fn.params.length === 1 ? [value] : [old, value];
      this.callValue(fn, values.map((x) => ({ label: null, value: x })), []);
    };
    if (before === undefined ? arg(args, "initial") === true : before !== now) this.effects.push(run);
    else this.before.set(k, value);
    if (before !== undefined && before !== now) this.effects.push(() => void this.before.set(k, value));
  }

  private previous = new Map<string, V>();
  private before = new Map<string, V>();

  private inject(value: V) {
    if (!isT(value, "obj") && !isT(value, "rec")) return;
    const name = value.type.name;
    if (this.explicit.has(name) || this.shared.get(name) === value) return;
    this.explicit.add(name);
    const had = this.shared.has(name);
    this.shared.set(name, value);
    if (had) this.effects.push(() => {});
  }

  private explicit = new Set<string>();

  private styleButtons(n: ViewNode, style: V, decl: TypeDecl, make: Method): ViewNode {
    if (n.type === "Button") {
      const label = n.label?.length ? n.label : [{ id: "", type: "Text", props: { text: String(n.props.title ?? "") } } as ViewNode];
      const configuration: V = {
        t: "tuple",
        items: [views(label), false, n.props.role ? { t: "sym", name: String(n.props.role) } : null, { t: "fn", name: "trigger", call: () => null }],
        labels: ["label", "isPressed", "role", "trigger"],
      };
      const body = this.toNodes(this.callMethod(make, [{ label: "configuration", value: configuration }], [], new Env(this.globals, { value: style, decl })));
      const props = { ...n.props };
      delete props.title;
      return { ...n, props, label: body, mods: [...(n.mods ?? []), { m: "buttonStyle", value: "custom" }] };
    }
    const walk = (c: ViewNode) => this.styleButtons(c, style, decl, make);
    return { ...n, children: n.children?.map(walk), label: n.label?.map(walk), mods: n.mods?.map((m) => mapModViews(m, walk)) };
  }

  private typeFor(name: string, scope?: TypeDecl | null): TypeDecl | undefined {
    if (name.includes(".")) {
      const parts = name.split(".");
      return this.types.get(name) ?? this.inner.get(parts.slice(-2).join(".")) ?? this.types.get(parts[parts.length - 1]);
    }
    if (this.clashes.has(name)) {
      for (let s = scope ?? undefined, n = 0; s && n < 6; n++) {
        const own = this.inner.get(`${s.short ?? s.name}.${name}`);
        if (own) return own;
        s = s.owner ? this.types.get(s.owner) : undefined;
      }
    }
    return this.types.get(name);
  }

  private scopeOf(env: Env): TypeDecl | null {
    const self = env.self;
    return self ? ("inst" in self ? self.inst.decl : self.decl) : null;
  }

  private live(decl: TypeDecl): TypeDecl {
    return this.types.get(decl.name) ?? decl;
  }

  private superOf(decl: TypeDecl): TypeDecl | undefined {
    if (decl.kind !== "class") return undefined;
    for (const i of decl.inherits) {
      const t = this.types.get(baseName(i));
      if (t && t.kind === "class" && t !== decl) return t;
    }
    return undefined;
  }

  private related(decl: TypeDecl): TypeDecl[] {
    const hit = this.family.get(decl);
    if (hit) return hit;
    const out: TypeDecl[] = [decl];
    const seen = new Set<string>([decl.name]);
    const queue: string[] = [...decl.inherits];
    const add = (d: TypeDecl) => {
      out.push(d);
      queue.push(...d.inherits);
    };
    for (const e of this.exts.get(decl.name) ?? []) add(e);
    while (queue.length) {
      for (const part of queue.shift()!.split("&")) {
        const name = baseName(part);
        if (!name || seen.has(name) || name === "View" || name === "Shape" || name === "ShapeStyle") continue;
        seen.add(name);
        const t = this.types.get(name);
        if (t && t.kind === "class" && decl.kind === "class") add(t);
        for (const e of this.exts.get(name) ?? []) add(e);
        queue.push(...(this.protocols.get(name) ?? []));
      }
    }
    this.family.set(decl, out);
    return out;
  }

  private stored(decl: TypeDecl): Property[] {
    const chain: TypeDecl[] = [];
    for (let d: TypeDecl | undefined = decl, n = 0; d && n < 8; n++) {
      chain.unshift(d);
      d = this.superOf(d);
    }
    return chain.flatMap((d) => d.props.filter((p) => !p.isStatic && !p.getter));
  }

  private members(decl: TypeDecl): Members {
    const hit = this.index.get(decl);
    if (hit) return hit;
    const made: Members = { props: new Map(), methods: new Map() };
    for (const d of this.related(decl)) {
      for (const p of d.props) {
        const list = made.props.get(p.name);
        if (list) list.push(p);
        else made.props.set(p.name, [p]);
      }
      for (const m of d.methods) {
        const list = made.methods.get(m.name);
        if (list) list.push(m);
        else made.methods.set(m.name, [m]);
      }
    }
    this.index.set(decl, made);
    return made;
  }

  private findProp(decl: TypeDecl, name: string, wantStatic?: boolean): Property | undefined {
    const list = this.members(decl).props.get(name);
    if (!list) return undefined;
    if (wantStatic === undefined) return list[0];
    for (const p of list) if (p.isStatic === wantStatic) return p;
    return undefined;
  }

  private findMethod(decl: TypeDecl, name: string, wantStatic?: boolean): Method | undefined {
    const list = this.members(decl).methods.get(name);
    if (!list) return undefined;
    if (wantStatic === undefined) return list[0];
    for (const m of list) if (m.isStatic === wantStatic) return m;
    return undefined;
  }

  private conforms(decl: TypeDecl, proto: string): boolean {
    let known = this.conformance.get(decl);
    if (!known) {
      known = new Map();
      this.conformance.set(decl, known);
    }
    const hit = known.get(proto);
    if (hit !== undefined) return hit;
    const seen = new Set<string>();
    const queue: string[] = [...decl.inherits, ...(this.exts.get(decl.name) ?? []).flatMap((e) => e.inherits)];
    let found = false;
    while (queue.length && !found) {
      for (const part of queue.shift()!.split("&")) {
        const name = baseName(part);
        if (name === proto) {
          found = true;
          break;
        }
        if (!name || seen.has(name)) continue;
        seen.add(name);
        queue.push(...(this.protocols.get(name) ?? []));
        const t = this.types.get(name);
        if (t && t.kind === "class" && t !== decl) queue.push(...t.inherits);
      }
    }
    known.set(proto, found);
    return found;
  }

  private instantiateView(decl: TypeDecl, args: EvArg[], trailing: V[], key: string): ViewNode[] {
    if (this.stack.length > 48) throw new Fault("Views are nested too deeply");
    const inst: Inst = { decl, fields: new Map(), key, counters: new Map(), fresh: new Set() };
    const env = new Env(this.globals, { inst });
    const prevAtFile = this.atFile;
    const prevAtPos = this.atPos;
    try {
      return this.withInst(inst, () =>
        this.scoped(decl.file, false, () => {
          this.initFields(inst, args, trailing, env);
          const body = this.findProp(decl, "body", false);
          if (!body) return [];
          return this.toNodes(this.propValue(body, env));
        }),
      );
    } catch (e) {
      if (!(e instanceof Fault) || e instanceof Abort) throw e;
      const message = `${decl.name}: ${e.message}`;
      this.report("error", message);
      this.atFile = prevAtFile;
      this.atPos = prevAtPos;
      return [{ id: "", type: "Unsupported", props: { name: message, error: true } }];
    }
  }

  private initFields(inst: Inst, args: EvArg[], trailing: V[], env: Env) {
    const decl = inst.decl;
    const init = this.pickInit(decl, args, trailing);
    const pending = [...trailing];
    for (const p of this.stored(decl)) {
      const provided = init ? undefined : this.takeArg(p, args, pending);
      inst.fields.set(p.name, this.fieldSlot(inst, p, provided, env, !!init));
    }
    if (init) this.runInit(init, args, trailing, env);
  }

  private takeArg(p: Property, args: EvArg[], pending: V[]): V | undefined {
    const byLabel = args.find((a) => a.label === p.name);
    if (byLabel) return byLabel.value;
    const isClosureType = !!p.type && (/->/.test(p.type) || /^(Content|Label|Destination|some View|AnyView|Header|Footer)$/.test(p.type.trim()) || /View$/.test(p.type.trim()));
    if (isClosureType && pending.length) {
      const fn = pending.shift()!;
      if (/->/.test(p.type ?? "")) return fn;
      return views(this.build(fn, []));
    }
    return undefined;
  }

  private placeholder(type: string | null, name?: string, scope?: TypeDecl | null): V {
    const raw = (type ?? "").trim();
    if (!raw || /[?!]$/.test(raw) || /->/.test(raw)) return null;
    const list = /^\[\s*([\w.]+)\s*\]$/.exec(raw) ?? /^(?:Array|Set)<\s*([\w.]+)\s*>$/.exec(raw);
    if (list) return this.sampleList(baseName(list[1]), scope);
    const base = baseName(raw);
    const decl = this.typeFor(base, scope);
    if (decl?.kind === "enum" && decl.cases.length) {
      const first = decl.cases[0];
      const args = first.payload?.map((x) => ({ label: x.label, value: this.placeholder(x.type, x.label ?? undefined, decl) }));
      return { t: "sym", name: first.name, type: decl.name, ...(args?.length ? { args } : {}) };
    }
    if (decl && (decl.kind === "struct" || decl.kind === "class") && !this.conforms(decl, "View")) return this.sample(decl);
    if (/^(String|Substring|LocalizedStringKey|LocalizedStringResource)$/.test(base)) return humanize(name);
    return placeholderFor(type);
  }

  private sample(decl: TypeDecl): V {
    for (const d of this.related(decl)) {
      const p = d.props.find((x) => x.isStatic && SAMPLE_NAME.test(x.name)) ?? d.props.find((x) => x.isStatic && !x.getter && ownKind(x, decl.name));
      const m = p ? undefined : d.methods.find((x) => x.isStatic && SAMPLE_NAME.test(x.name) && x.params.every((q) => q.def));
      if (!p && !m) continue;
      const v = p ? this.staticMember(decl.name, p.name) : this.staticCall(decl.name, m!.name, [], [], this.globals);
      if (isT(v, "rec") || isT(v, "obj")) return v;
    }
    if (this.sampleDepth > 3 || this.stack.length >= 32) return null;
    this.sampleDepth++;
    try {
      return this.construct(decl, [], []);
    } catch (e) {
      if (!(e instanceof Fault) || e instanceof Abort) throw e;
      return null;
    } finally {
      this.sampleDepth--;
    }
  }

  private sampleList(element: string, scope?: TypeDecl | null): V {
    const decl = this.typeFor(element, scope);
    if (!decl) return [];
    for (const d of this.related(decl)) {
      const p = d.props.find((x) => x.isStatic && SAMPLE_LIST.test(x.name)) ?? d.props.find((x) => x.isStatic && (x.type ?? "").replace(/\s/g, "") === `[${decl.name}]`);
      const m = p ? undefined : d.methods.find((x) => x.isStatic && SAMPLE_LIST.test(x.name) && x.params.every((q) => q.def));
      if (!p && !m) continue;
      const v = p ? this.staticMember(decl.name, p.name) : this.staticCall(decl.name, m!.name, [], [], this.globals);
      if (Array.isArray(v) && v.length) return v.slice();
    }
    if (decl.kind === "enum") return decl.cases.slice(0, 6).map((c) => ({ t: "sym" as const, name: c.name, type: decl.name }));
    if (this.conforms(decl, "View") || this.sampleDepth > 2) return [];
    const out: V[] = [];
    for (let i = 0; i < (this.sampleDepth ? 1 : 3); i++) {
      const v = this.sample(decl);
      if (v !== null) out.push(v);
    }
    return out;
  }

  private motions = new Motions();
  private motion(): MotionHost {
    return {
      ctx: this.ctx(),
      live: !!this.host,
      now: () => this.host?.now?.() ?? performance.now(),
      later: (ms, run) => this.tasks.later(ms, run),
      wake: () => this.onWake?.(),
      frame: () => void (this.frameIn = Math.min(this.frameIn, 33)),
    };
  }

  private animated(name: string, args: EvArg[], trailing: V[], nodes?: ViewNode[]): ViewNode[] {
    const key = this.childKey(`<${name}>`);
    const show = trailing[0] ?? arg(args, "content");
    const given = nodes ? [views(nodes)] : [];
    if (/^keyframe/i.test(name)) return this.build(show, [...given, this.motions.keyframes(key, args, arg(args, "keyframes") ?? trailing[1], this.motion())]);
    const { value, curve } = this.motions.phase(key, args, arg(args, "animation") ?? trailing[1], this.motion());
    const out = this.build(show, [...given, value]);
    return curve ? out.map((n) => ({ ...n, mods: [...(n.mods ?? []), { m: "animation" as const, curve: { kind: curve.kind, duration: curve.duration, bounce: curve.bounce, ...(curve.delay ? { delay: curve.delay } : {}) } }] })) : out;
  }

  private pass = 0;
  private target = "";
  private stores = new Map<string, { store: Store; file: string; version: number }>();
  private chosen = new Map<string, { store: Store; pass: number }>();
  private opened = 0;
  private dataHost: DataHost | null = null;

  private data(): DataHost {
    return (this.dataHost ??= {
      frozen: () => this.tasks.frozen(),
      quiet: (store) => this.rendering && store.pass !== this.pass,
      test: (fn, item) => truthy(this.plain(() => this.callValue(fn, [{ label: null, value: item }], []))),
      run: (fn, args) => this.plain(() => this.callValue(fn, args.map((value) => ({ label: null, value })), [])),
      sort: (list, using) => this.sortUsing(list, using),
      isA: (model, name) => {
        for (let d: TypeDecl | undefined = this.live(model.type), n = 0; d && n < 8; n++, d = this.superOf(d)) if (d.name === name) return true;
        return false;
      },
      decl: (name) => this.types.get(name),
      props: (decl) => this.stored(decl),
      open: (names) => this.openStore(names),
    });
  }

  private openStore(names: string[]): Store {
    if (!this.rendering || this.tracking.length) return newStore(false, this.pass);
    const file = this.curFile ?? "";
    return this.keptStore(`${this.target}|${file}|${names.join()}|${this.opened++}`, file, false);
  }

  private keptStore(key: string, file: string, blank: boolean): Store {
    const version = blank ? 0 : (this.files.get(file)?.version ?? 0);
    const hit = this.stores.get(key);
    if (hit && hit.version === version) return hit.store;
    const store = newStore(blank, this.pass);
    this.stores.set(key, { store, file, version });
    return store;
  }

  private storeAt(target: string): Store {
    return this.chosen.get(target)?.store ?? this.keptStore(`${target}|blank`, "", true);
  }

  private modelContext(): V {
    const { target } = this;
    return contextOf(() => this.storeAt(target), this.data());
  }

  private useContainer(args: EvArg[], trailing: V[]) {
    const now = this.chosen.get(this.target);
    if (now?.pass === this.pass) return;
    const first = arg(args, null);
    let store = storeOf(first);
    if (!store) {
      if (arg(args, "for") === undefined) return;
      store = this.keptStore(`${this.target}|declared`, "", false);
      const setup = trailing[0] ?? arg(args, "onSetup");
      if (setup !== undefined && !store.seeded.has("")) {
        store.seeded.add("");
        const made = store;
        this.effects.push(() => void this.callValue(setup, [{ label: null, value: { t: "sym", name: "success", args: [{ label: null, value: containerOf(() => made, this.data()) }] } }], []));
      }
    }
    this.chosen.set(this.target, { store, pass: this.pass });
    if (now?.store !== store) this.effects.push(() => {});
  }

  private querySlot(p: Property, provided: V | undefined, env: Env): Slot {
    const { target } = this;
    const of = elementOf(p.type);
    let spec: FetchSpec | null = provided !== undefined && isT(provided, "host") ? specOf([{ label: null, value: provided }], of) : null;
    let seen = -1;
    let list: V = [];
    return {
      get: () => {
        if (seen === this.pass) return list;
        spec ??= this.scoped(p.file, false, () => specOf((p.attrArgs ?? []).map((a) => ({ label: a.label, value: this.evalExpr(a.value, env) })), of));
        const store = this.storeAt(target);
        if (store.blank && spec.of && !store.seeded.has(spec.of)) {
          store.seeded.add(spec.of);
          for (const x of this.sampleList(spec.of) as V[]) if (isT(x, "obj")) insertModel(store, x, this.data());
        }
        list = fetchModels(store, spec, this.data());
        seen = this.pass;
        return list;
      },
      set: (v) => {
        if (!isT(v, "host") || v.kind !== "Query") return;
        spec = specOf([{ label: null, value: v }], of);
        seen = -1;
      },
    };
  }

  private modelWrite(model: Model, decl: TypeDecl, p: Property, old: V, next: V) {
    const h = this.data();
    const touched = [model, ...[old, next].flat().filter((x): x is Model => isT(x, "obj"))];
    for (const { store } of this.stores.values()) for (const x of touched) if (store.items.includes(x)) remember(store, x);
    relate(model, decl, p, old, next, h);
    if (!isT(next, "obj") && !Array.isArray(next)) return;
    const near = (Array.isArray(next) ? next : [next]).filter((x): x is Model => isT(x, "obj"));
    for (const { store } of [...this.stores.values(), ...this.chosen.values()]) if ([model, ...near].some((x) => store.items.includes(x))) for (const x of [model, ...near]) insertModel(store, x, h);
  }

  private traitModifier(e: Expr, depth = 0): V {
    if (e.k === "call" && e.callee.k === "member" && e.callee.name === "modifier" && e.args[0]) return this.evalExpr(e.args[0].value, this.globals);
    if (e.k !== "member" || depth > 3) return null;
    const p = (this.exts.get("PreviewTrait") ?? []).flatMap((x) => x.props).find((x) => x.isStatic && x.name === e.name);
    const last = p?.getter?.[p.getter.length - 1];
    const inner = p?.init ?? (last?.k === "expr" ? last.e : last?.k === "return" ? last.e : null);
    return inner ? this.traitModifier(inner, depth + 1) : null;
  }

  private previewTrait(nodes: ViewNode[], e: Expr): ViewNode[] {
    const m = this.traitModifier(e);
    if (m === null || (!isT(m, "rec") && !isT(m, "obj"))) return nodes;
    const decl = this.live(m.type);
    const body = this.findMethod(decl, "body", false);
    if (!body) return nodes;
    const make = this.findMethod(decl, "makeSharedContext", true);
    const context = make ? this.cached(`${decl.name}.makeSharedContext`, make.file, decl.name, () => this.callMethod(make, [], [], new Env(this.globals, { value: { t: "type", name: decl.name }, decl }))) : null;
    return this.toNodes(this.callMethod(body, [{ label: "content", value: views(nodes) }, { label: "context", value: context }], [], new Env(this.globals, { value: m, decl })));
  }

  private fieldSlot(inst: Inst, p: Property, provided: V | undefined, env: Env, viaInit: boolean): Slot {
    const attr = p.attrs.find((a) => /^[A-Z]/.test(a)) ?? "";
    const attrName = attr.replace(/\(.*$/, "");
    if (attrName === "Query") return this.querySlot(p, provided, env);
    const fallback = () => (viaInit ? placeholderFor(p.type) : this.placeholder(p.type, p.name, inst.decl));
    if (STATE_ATTRS.includes(attrName)) {
      const stored = attrName === "AppStorage" ? /\(\s*"([^"]*)"/.exec(attr)?.[1] : undefined;
      const k = stored !== undefined ? `${this.prefix}@app#${stored}` : `${inst.key}#${p.name}`;
      this.stateSeen.add(k);
      if (!this.stateMeta.has(k)) this.stateMeta.set(k, { owner: inst.decl.name, name: p.name, attr: attrName, type: p.type });
      if (!this.state.has(k)) {
        const v = provided !== undefined ? provided : p.init ? this.wanting(p.type, () => this.evalExpr(p.init!, env)) : fallback();
        this.state.set(k, this.fit(copyValue(v), p.type, inst.decl));
        inst.fresh.add(p.name);
      }
      return {
        get: () => this.state.get(k) ?? null,
        set: (v) => {
          if (!this.tasks.frozen()) this.state.set(k, coerce(v, p.type));
        },
      };
    }
    if (attrName === "Binding") {
      if (provided !== undefined && isT(provided, "binding")) return { get: provided.get, set: provided.set };
      let local: V = provided !== undefined ? provided : p.init ? this.evalExpr(p.init, env) : this.placeholder(p.type, p.name, inst.decl);
      return { get: () => local, set: (v) => void (local = v) };
    }
    if (attrName === "Environment") {
      const v = this.environmentValue(attr, p, env);
      return { get: () => v, set: () => {} };
    }
    if (attrName === "EnvironmentObject" || attrName === "ObservedObject" || attrName === "Bindable") {
      const v = provided !== undefined ? provided : this.sharedObject(p.type, p, env);
      return { get: () => v, set: () => {} };
    }
    if (attrName === "Namespace") {
      const v: V = { t: "sym", name: "namespace" };
      return { get: () => v, set: () => {} };
    }
    let value: V = provided !== undefined ? provided : p.init ? this.wanting(p.type, () => this.evalExpr(p.init!, env)) : fallback();
    value = this.fit(value, p.type, inst.decl);
    return {
      get: () => value,
      set: (v) => void (value = coerce(v, p.type)),
    };
  }

  private environmentValue(attr: string, p: Property, env: Env): V {
    const key = /\\\.(\w+)/.exec(attr)?.[1];
    switch (key) {
      case "colorScheme":
        return this.choice(this.scheme, "ColorScheme");
      case "dismiss": {
        const close = this.closers[this.closers.length - 1];
        return { t: "fn", name: key, call: () => (close?.(), null) };
      }
      case "presentationMode": {
        const close = this.closers[this.closers.length - 1];
        const mode: V = { t: "host", kind: "PresentationMode", get: (name) => (name === "isPresented" ? !!close : name === "wrappedValue" ? mode : undefined), call: (name) => (name === "dismiss" ? (close?.(), null) : undefined) };
        return mode;
      }
      case "isPresented":
        return this.closers.length > 0;
      case "widgetFamily":
        return { t: "sym", name: this.widgetFamily };
      case "widgetRenderingMode":
        return { t: "sym", name: this.widgetFamily.startsWith("accessory") ? "vibrant" : "fullColor" };
      case "showsWidgetContainerBackground":
        return !this.widgetFamily.startsWith("accessory");
      case "openURL":
      case "openWindow":
      case "dismissWindow":
      case "openSettings":
      case "requestReview":
      case "dismissSearch":
      case "refresh":
      case "purchase":
        return { t: "fn", name: key, call: () => null };
      case "horizontalSizeClass":
        return this.choice(this.sizeClass.h, "UserInterfaceSizeClass");
      case "verticalSizeClass":
        return this.choice(this.sizeClass.v, "UserInterfaceSizeClass");
      case "dynamicTypeSize":
        return this.choice(this.typeSize, "DynamicTypeSize");
      case "modelContext":
        return this.modelContext();
      case "scenePhase":
        return this.choice("active", "ScenePhase");
      case "layoutDirection":
        return { t: "sym", name: "leftToRight" };
      case "colorSchemeContrast":
        return { t: "sym", name: "standard" };
      case "displayScale":
        return new Dbl(3);
      case "pixelLength":
        return new Dbl(1 / 3);
      case "isEnabled":
        return true;
      case "isSearching":
      case "isFocused":
      case "accessibilityReduceMotion":
      case "accessibilityReduceTransparency":
      case "accessibilityDifferentiateWithoutColor":
      case "isLuminanceReduced":
        return false;
      case "locale":
      case "calendar":
      case "timeZone":
        return { t: "sym", name: "current" };
      case "editMode":
        return this.editModeValue();
    }
    const typeName = /\(\s*(\w+)\.self\s*\)/.exec(attr)?.[1];
    if (typeName) return this.sharedObject(typeName, p, env);
    return key ? this.opaque(key) : null;
  }

  private sharedObject(typeName: string | null, p: Property, env: Env): V {
    const name = (typeName ?? "").replace(/[?!]/g, "").trim();
    if (!name) return p.init ? this.evalExpr(p.init, env) : null;
    const existing = this.shared.get(name);
    if (existing !== undefined) return existing;
    const decl = this.typeFor(name);
    this.shared.set(name, null);
    const v = decl ? this.sample(decl) : null;
    this.shared.set(name, v);
    return v;
  }

  private bind(params: Param[], args: EvArg[], trailing: V[], strict: boolean): (V | undefined)[] | null {
    const out: (V | undefined)[] = new Array<V | undefined>(params.length).fill(undefined);
    const used = new Array<boolean>(args.length).fill(false);
    let ai = 0;
    params.forEach((param, i) => {
      const a = args[ai];
      if (!a || a.label !== param.label) return;
      if (param.type.endsWith("...")) {
        const items: V[] = [];
        while (ai < args.length && (items.length === 0 || args[ai].label === null)) {
          items.push(args[ai].value);
          used[ai++] = true;
        }
        out[i] = items;
        return;
      }
      out[i] = a.value;
      used[ai++] = true;
    });
    if (used.includes(false)) {
      if (strict) return null;
      args.forEach((a, j) => {
        if (used[j]) return;
        let i = a.label !== null ? params.findIndex((p, k) => out[k] === undefined && (p.label === a.label || p.name === a.label)) : -1;
        if (i < 0 && a.label === null) i = params.findIndex((_p, k) => out[k] === undefined);
        if (i < 0) return;
        out[i] = a.value;
        used[j] = true;
      });
    }
    for (const fn of trailing) {
      let i = params.findIndex((p, k) => out[k] === undefined && /->/.test(p.type));
      if (i < 0) {
        if (strict) return null;
        for (let k = params.length - 1; k >= 0 && i < 0; k--) if (out[k] === undefined) i = k;
      }
      if (i >= 0) out[i] = fn;
    }
    if (strict && params.some((p, i) => out[i] === undefined && !p.def)) return null;
    return out;
  }

  private pickInit(decl: TypeDecl, args: EvArg[], trailing: V[]): Method | undefined {
    const own = decl.inits;
    const extra = this.related(decl).flatMap((d) => (d === decl ? [] : d.inits));
    const inits = [...own, ...extra];
    if (!inits.length) return undefined;
    const exact = inits.find((m) => this.bind(m.params, args, trailing, true));
    if (exact) return exact;
    if (!own.length) return undefined;
    const count = args.length + trailing.length;
    return inits.find((m) => m.params.length === count) ?? inits.find((m) => m.params.filter((p) => !p.def).length <= count && m.params.length >= count) ?? own[0];
  }

  private runInit(init: Method, args: EvArg[], trailing: V[], env: Env) {
    const local = env.child();
    const bound = this.bind(init.params, args, trailing, true) ?? this.bind(init.params, args, trailing, false) ?? [];
    init.params.forEach((param, i) => {
      const given = bound[i];
      const v = given !== undefined ? given : param.def ? this.evalExpr(param.def, local) : this.placeholder(param.type, param.name, this.scopeOf(env));
      local.define(param.name, this.fit(v, param.type, this.scopeOf(env)));
    });
    this.shareSlots(init.params, args, local);
    this.scoped(init.file, false, () => this.runBody(init.body, local));
  }

  private delegateInit(toSuper: boolean, args: EvArg[], trailing: V[], env: Env) {
    const self = env.self;
    if (!self) return;
    const decl = "inst" in self ? self.inst.decl : self.decl;
    if (!decl) return;
    if (decl.kind === "extension" && !toSuper) {
      const holder = this.forming[this.forming.length - 1];
      if (holder) holder.value = this.callType(decl.name, args, trailing, this.globals);
      return;
    }
    const target = toSuper ? this.superOf(decl) : decl;
    if (!target) return;
    const init = [...target.inits, ...(toSuper ? [] : this.related(target).flatMap((d) => (d === target ? [] : d.inits)))].find((m) => this.bind(m.params, args, trailing, true));
    if (init) return this.runInit(init, args, trailing, new Env(this.globals, self));
    if (toSuper) return;
    const pending = [...trailing];
    const fields = "inst" in self ? null : isT(self.value, "rec") || isT(self.value, "obj") ? self.value.fields : undefined;
    if (fields === undefined) return;
    for (const p of this.stored(target)) {
      const provided = this.takeArg(p, args, pending);
      if (provided === undefined) continue;
      if ("inst" in self) self.inst.fields.set(p.name, this.fieldSlot(self.inst, p, provided, env, false));
      else fields!.set(p.name, this.fit(copyValue(provided), p.type, target));
    }
  }

  private forming: { value: V; self: V }[] = [];

  private extensionInit(name: string, args: EvArg[], trailing: V[]): V | undefined {
    const exts = this.exts.get(name);
    if (!exts || this.forming.length > 8) return undefined;
    for (const e of exts) {
      const init = e.inits.find((m) => this.bind(m.params, args, trailing, true));
      if (!init) continue;
      const self: V = { t: "type", name };
      const holder: { value: V; self: V } = { value: null, self };
      this.forming.push(holder);
      try {
        this.runInit(init, args, trailing, new Env(this.globals, { value: self, decl: e }));
      } finally {
        this.forming.pop();
      }
      return holder.value;
    }
    return undefined;
  }

  private isPublished(target: Extract<V, { t: "obj" }>, name: string): boolean {
    return !!this.findProp(this.live(target.type), name, false)?.attrs.some((a) => /^Published\b/.test(a));
  }

  private settleTo(v: V, type: string | null, scope?: TypeDecl | null): V {
    if (!type || v === null || typeof v !== "object") return v;
    if (Array.isArray(v)) {
      const element = /^\[([^:]+)\]$/.exec(type.trim().replace(/[?!]$/, ""))?.[1];
      return element && v.some((x) => (isT(x, "sym") && !x.type) || (isT(x, "tuple") && x.made)) ? v.map((x) => this.settleTo(x, element, scope)) : v;
    }
    const open = isT(v, "sym") && !v.type;
    if (!open && !(isT(v, "tuple") && v.made)) return named(v, type);
    const decl = this.typeFor(baseName(type), scope);
    if (!decl) return isT(v, "sym") && SYSTEM_CHOICES.has(baseName(type)) ? this.choice(v.name, baseName(type)) : v;
    if (isT(v, "tuple")) return decl.kind === "enum" ? v : this.construct(decl, v.items.map((value, i) => ({ label: v.labels[i] || null, value })), []);
    if (!isT(v, "sym")) return v;
    if (decl.kind === "enum" && decl.cases.some((x) => x.name === v.name)) return { ...v, type: decl.name };
    if (this.findProp(decl, v.name, true)) return v.args ? v : this.staticMember(decl.name, v.name);
    if (v.args && this.findMethod(decl, v.name, true)) return this.staticCall(decl.name, v.name, v.args, [], this.globals);
    return v;
  }

  private choice(name: string, type: string): V {
    return this.exts.has(type) ? { t: "sym", name, type } : { t: "sym", name };
  }

  private fit(v: V, type: string | null, scope?: TypeDecl | null): V {
    return coerce(this.settleTo(v, type, scope), type);
  }

  private heard = new WeakMap<Map<string, V>, Map<string, Set<(v: V) => void>>>();
  private receivers = new Map<string, { fn: V; stop: () => void }>();
  private receiversNow = new Map<string, { source: Source; fn: V }>();
  private receiversBefore = new Map<string, Set<string>>();

  private combineHost: CombineHost = {
    call: (fn, values) => (values.length === 1 ? this.keyPathOr(fn, values[0]) : this.plain(() => this.callValue(fn, values.map((value) => ({ label: null, value })), []))),
    equal: equals,
    truthy,
    millis,
    later: (ms, run) => this.tasks.later(ms, () => (run(), this.onWake?.())),
    decode: (decoder, type, data) => this.callMember(decoder, "decode", [{ label: null, value: type }, { label: "from", value: data }], [], this.globals),
    write: (target, path, value) => {
      if (path === null) {
        if (isT(target, "binding")) target.set(value);
        else if (isT(target, "host")) (target.data as { slot?: Slot } | undefined)?.slot?.set(value);
        return;
      }
      if (!isT(path, "keypath") || !path.path.length) return;
      let at = target;
      for (const part of path.path.slice(0, -1)) at = this.member(at, part, this.globals);
      if (isT(at, "obj")) this.fieldSlotOf(at, path.path[path.path.length - 1]).set(value);
    },
    frozen: () => this.tasks.frozen(),
    live: () => !!this.host,
  };

  private published(target: Extract<V, { t: "obj" }>, name: string): V {
    const made = publisher((emit) => {
      let names = this.heard.get(target.fields);
      if (!names) this.heard.set(target.fields, (names = new Map()));
      const set = names.get(name) ?? new Set();
      names.set(name, set);
      set.add(emit);
      emit(this.member(target, name, this.globals));
      return () => void set.delete(emit);
    }, this.combineHost);
    return isT(made, "host") ? { ...made, t: "host", get: (key) => (key === "wrappedValue" ? this.member(target, name, this.globals) : undefined), data: { ...(made.data as object), slot: this.fieldSlotOf(target, name) } } : made;
  }

  private settleReceivers(target: string) {
    if (!this.host) return;
    const lens = `${this.prefix}${target}`;
    for (const [k, want] of this.receiversNow) {
      const old = this.receivers.get(k);
      if (old) {
        old.fn = want.fn;
        continue;
      }
      const entry = { fn: want.fn, stop: () => undefined as void };
      this.receivers.set(k, entry);
      const off = this.tasks.later(0, () => {
        entry.stop = want.source(
          (v) => {
            this.guarded(() => void this.callValue(entry.fn, [{ label: null, value: v }], []));
            this.onWake?.();
          },
          () => undefined,
        );
      });
      entry.stop = off;
    }
    for (const k of this.receiversBefore.get(lens) ?? []) {
      if (this.receiversNow.has(k)) continue;
      this.receivers.get(k)?.stop();
      this.receivers.delete(k);
    }
    this.receiversBefore.set(lens, new Set(this.receiversNow.keys()));
  }

  private resolvedColor(spec: Extract<V, { t: "color" }>["spec"]): V {
    const css = cssColor(spec, this.scheme === "dark") ?? "#000000";
    const hex = /^#([0-9a-f]{6})$/i.exec(css);
    const parts = hex ? [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16)) : (css.match(/[\d.]+/g) ?? ["0", "0", "0"]).map(Number);
    const values = [parts[0] / 255, parts[1] / 255, parts[2] / 255, css === "transparent" ? 0 : (parts[3] ?? 1)];
    return { t: "tuple", items: values.map((x) => new Dbl(x)), labels: ["red", "green", "blue", "opacity"] };
  }

  private lock(initial: V): V {
    let value = initial;
    const slot: Slot = { get: () => value, set: (v) => void (this.tasks.frozen() || (value = v)) };
    return {
      t: "host",
      kind: "Lock",
      get: () => undefined,
      call: (name, args, trailing) => {
        const fn = trailing[0] ?? arg(args, null) ?? null;
        if (name === "lock" || name === "unlock" || name === "try") return null;
        if (!/^with(Lock|LockUnchecked|LockIfAvailable)$/.test(name) || !isT(fn, "closure")) return undefined;
        const env = (fn.env as Env).child();
        env.alias("$0", slot);
        if (fn.fn.params[0]) env.alias(fn.fn.params[0], slot);
        return this.scoped(fn.file, false, () => this.runBody(fn.fn.body, env));
      },
    };
  }

  private propValue(p: Property, env: Env): V {
    if (p.getter) return this.scoped(p.file, isViewType(p.type), () => this.runBody(p.getter!, env.child()));
    if (p.init) return this.scoped(p.file, false, () => this.wanting(p.type, () => this.evalExpr(p.init!, env)));
    return placeholderFor(p.type);
  }

  construct(decl: TypeDecl, args: EvArg[], trailing: V[]): V {
    this.touch(decl.file);
    if (trailing.length && decl.kind !== "enum" && !this.protocols.has("Layout") && this.conforms(decl, "Layout")) return this.arrangedView(this.construct(decl, args, []), decl, trailing[0]);
    if (this.conforms(decl, "View")) return views(this.instantiateView(decl, args, trailing, this.childKey(decl.name)));
    if (this.conforms(decl, "Widget") || this.conforms(decl, "WidgetBundle")) {
      const body = this.findProp(decl, "body");
      const inst: Inst = { decl, fields: new Map(), key: `widget:${decl.name}`, counters: new Map(), fresh: new Set() };
      this.initFields(inst, args, trailing, new Env(this.globals, { inst }));
      return body ? views(this.withInst(inst, () => this.toNodes(this.scoped(body.file, true, () => (body.getter ? this.runBody(body.getter, new Env(this.globals, { inst })) : this.propValue(body, new Env(this.globals, { inst }))))))) : null;
    }
    if (["UIViewRepresentable", "UIViewControllerRepresentable", "NSViewRepresentable", "NSViewControllerRepresentable"].some((p) => this.conforms(decl, p))) return this.bridged(decl, args, trailing);
    if (decl.kind === "enum") {
      const raw = arg(args, "rawValue");
      if (raw !== undefined) {
        const c = decl.cases.find((x) => equals(this.caseRaw(decl, x.name), raw));
        return c ? { t: "sym", name: c.name, type: decl.name } : null;
      }
      return null;
    }
    const again = decl.kind === "class" ? this.tasks.remake(decl.name) : null;
    if (again !== null) return again;
    const made = decl.kind === "class" ? this.tasks.making() : null;
    const fields = new Map<string, V>();
    const value: V = decl.kind === "class" ? { t: "obj", type: decl, fields, uid: this.uid++ } : { t: "rec", type: decl, fields };
    const env = new Env(this.globals, { value, decl });
    this.scoped(decl.file, false, () => {
      const init = this.pickInit(decl, args, trailing);
      const pending = [...trailing];
      for (const p of this.stored(decl)) {
        if (p.isLazy && p.init) continue;
        const provided = init ? undefined : this.takeArg(p, args, pending);
        const v = provided !== undefined ? provided : p.init ? this.wanting(p.type, () => this.evalExpr(p.init!, env)) : init ? placeholderFor(p.type) : this.placeholder(p.type, p.name, decl);
        fields.set(p.name, this.fit(copyValue(v), p.type, decl));
      }
      if (init) this.runInit(init, args, trailing, env);
      else if (isModel(decl) && isT(value, "obj")) for (const p of this.stored(decl)) relate(value, decl, p, null, fields.get(p.name) ?? null, this.data());
    });
    made?.(value);
    if (this.conforms(decl, "Shape") || this.conforms(decl, "InsettableShape")) return this.shapeView(value, decl);
    return value;
  }

  private caseRaw(decl: TypeDecl, name: string): V {
    const c = decl.cases.find((x) => x.name === name);
    if (c?.raw) return this.evalExpr(c.raw, this.globals);
    if (decl.inherits.some((i) => /^(Int|Int\d+|UInt\d*)$/.test(i.trim()))) {
      let n = 0;
      for (const x of decl.cases) {
        if (x.raw) n = num(this.evalExpr(x.raw, this.globals));
        if (x.name === name) return n;
        n++;
      }
    }
    return name;
  }

  runBody(stmts: Stmt[], env: Env): V {
    const out: ViewNode[] = [];
    const r = this.runBlock(stmts, env, out);
    if (r instanceof Signal) return r.kind === "ret" ? r.value : out.length ? views(out) : null;
    if (r instanceof Implicit) return r.value;
    if (out.length) return views(out);
    return null;
  }

  private wanting<T>(type: string | null, run: () => T): T {
    const prev = this.want;
    this.want = type;
    try {
      return run();
    } finally {
      this.want = prev;
    }
  }

  private runBlock(stmts: Stmt[], env: Env, out: ViewNode[]): Signal | Implicit | undefined {
    let result: Signal | Implicit | undefined;
    try {
      result = this.runStmts(stmts, env, out);
    } catch (e) {
      if (env.later && !(e instanceof Pause)) this.runDeferred(env);
      throw e;
    }
    if (env.later) this.runDeferred(env);
    return result;
  }

  private runDeferred(env: Env) {
    const list = env.later ?? [];
    env.later = null;
    for (const body of list.reverse()) this.plain(() => this.runBlock(body, env.child(), []));
  }

  private runStmts(stmts: Stmt[], env: Env, out: ViewNode[]): Signal | Implicit | undefined {
    const state = { last: null as V, exprs: 0 };
    let at = 0;
    let from = out.length;
    for (const s of stmts) {
      const m = s.k === "decl" ? s.fn : undefined;
      if (m) env.define(m.name, { t: "fn", name: m.name, call: (args, trailing) => this.callMethod(m, args, trailing, env) });
    }
    for (const s of stmts) {
      if (stmts.length > 1 && out.length > from) rekey(out, from, String(at - 1));
      from = out.length;
      at++;
      this.tick();
      const file = (s.k === "expr" ? s.file : undefined) ?? this.curFile;
      this.atFile = file;
      this.atPos = s.pos;
      let r: Signal | Implicit | undefined;
      if (this.viewMode) {
        try {
          r = this.step(s, stmts, env, out, state);
        } catch (e) {
          if (!(e instanceof Fault) || e instanceof Abort) throw e;
          this.report("error", e.message);
          this.atFile = file;
          this.atPos = s.pos;
          this.recover(s, env, out, e.message);
          continue;
        }
      } else r = this.step(s, stmts, env, out, state);
      if (r) return r;
    }
    if (stmts.length > 1 && out.length > from) rekey(out, from, String(at - 1));
    if (stmts.length === 1 && state.exprs === 1 && !nodesOf(state.last) && !isT(state.last, "color")) return new Implicit(state.last);
    return undefined;
  }

  private step(s: Stmt, stmts: Stmt[], env: Env, out: ViewNode[], state: { last: V; exprs: number }): Signal | Implicit | undefined {
    if (s.k === "expr") {
      const v = stmts.length === 1 ? this.wanting(this.rets[this.rets.length - 1] ?? null, () => this.evalExpr(s.e, env)) : this.evalExpr(s.e, env);
      state.exprs++;
      state.last = v;
      if (isT(v, "opaque") && !this.viewMode) return undefined;
      const n = this.toNodes(v);
      if (n.length && !(typeof v === "string" && stmts.length === 1 && !this.inBuilder(s.e))) out.push(...mark(n, s));
      return undefined;
    }
    const r = this.exec(s, env, out);
    if (r instanceof Signal) return r;
    if (r instanceof Implicit && stmts.length === 1) return r;
    return undefined;
  }

  private recover(s: Stmt, env: Env, out: ViewNode[], message: string) {
    if (s.k === "decl" || s.k === "seq") {
      const names = s.k === "decl" ? s.names : s.body.flatMap((b) => (b.k === "decl" ? b.names : []));
      for (const n of names) if (!env.vars.has(n)) env.define(n, null);
      return;
    }
    if (s.k === "assign" || s.k === "break" || s.k === "continue") return;
    const node: ViewNode = { id: "", type: "Unsupported", props: { name: message, error: true } };
    const file = (s.k === "expr" ? s.file : undefined) ?? this.curFile;
    if (file !== undefined) node.src = [{ f: file, a: s.pos, b: s.k === "expr" && s.end !== undefined ? s.end : s.pos + 1 }];
    out.push(node);
  }

  private inBuilder(e: Expr): boolean {
    return e.k === "call" || e.k === "member";
  }

  private exec(s: Stmt, env: Env, out: ViewNode[]): Signal | Implicit | undefined {
    switch (s.k) {
      case "decl": {
        if (s.fn) return undefined;
        let v: V = s.init ? copyValue(this.wanting(s.type, () => this.evalExpr(s.init!, env))) : placeholderFor(s.type);
        v = this.fit(v, s.type, this.scopeOf(env));
        if (s.names.length === 1) env.define(s.names[0], v);
        else {
          const items = isT(v, "tuple") ? v.items : Array.isArray(v) ? v : [];
          s.names.forEach((n, i) => env.define(n, items[i] ?? null));
        }
        return undefined;
      }
      case "seq":
        for (const b of s.body) {
          const r = this.exec(b, env, out);
          if (r instanceof Signal) return r;
        }
        return undefined;
      case "assign":
        this.assignTo(s.target, s.op, s.value, env);
        return undefined;
      case "expr": {
        const v = this.evalExpr(s.e, env);
        out.push(...mark(this.toNodes(v), s));
        return undefined;
      }
      case "if": {
        const local = env.child();
        const from = out.length;
        const yes = this.conds(s.conds, local);
        if (!yes && !s.else) return undefined;
        const r = yes ? this.runBlock(s.then, local, out) : this.runBlock(s.else!, env.child(), out);
        if (out.length > from) rekey(out, from, yes ? "t" : "e");
        return r;
      }
      case "guard":
        if (!this.conds(s.conds, env)) return this.runBlock(s.else, env.child(), out);
        return undefined;
      case "for": {
        const source = this.evalExpr(s.seq, env);
        const items = isT(source, "host") && Array.isArray(source.data) ? (source.data as V[]).slice() : sequence(source);
        for (const item of items) {
          this.tick();
          const local = env.child();
          if (s.names.length > 1) {
            const parts = isT(item, "tuple") ? item.items : Array.isArray(item) ? item : [item];
            s.names.forEach((name, i) => local.define(name, parts[i] ?? null));
          } else local.define(s.names[0], item);
          if (s.where && !truthy(this.evalExpr(s.where, local))) continue;
          const r = this.runBlock(s.body, local, out);
          if (r instanceof Signal) {
            if (r.kind === "brk") break;
            if (r.kind === "ret") return r;
          }
        }
        return undefined;
      }
      case "while": {
        for (let held = !!s.after; ; held = false) {
          const local = env.child();
          if (!held && !this.conds(s.conds, local)) break;
          this.tick();
          const r = this.runBlock(s.body, local, out);
          if (r instanceof Signal) {
            if (r.kind === "brk") break;
            if (r.kind === "ret") return r;
          }
        }
        return undefined;
      }
      case "switch": {
        const v = this.evalExpr(s.subject, env);
        for (const c of s.cases) {
          const local = env.child();
          const hit =
            c.patterns === null ||
            c.patterns.some((p, i) => {
              if (!this.matches(p, v, local)) return false;
              const guard = c.guards[i];
              return !guard || truthy(this.evalExpr(guard, local));
            });
          if (hit) {
            const from = out.length;
            const r = this.runBlock(c.body, local, out);
            if (out.length > from) rekey(out, from, `c${s.cases.indexOf(c)}`);
            return r instanceof Signal && r.kind === "brk" ? undefined : r;
          }
        }
        return undefined;
      }
      case "return":
        return new Signal("ret", s.e ? this.wanting(this.rets[this.rets.length - 1] ?? null, () => this.evalExpr(s.e!, env)) : null);
      case "break":
        return new Signal("brk");
      case "continue":
        return new Signal("cont");
      case "throw":
        throw new Thrown(this.evalExpr(s.e, env));
      case "defer":
        (env.later ??= []).push(s.body);
        return undefined;
      case "do":
        try {
          return this.runBlock(s.body, env.child(), out);
        } catch (e) {
          if (!(e instanceof Thrown)) throw e;
          for (const c of s.catches) {
            const local = env.child();
            if (c.type !== null && this.cast(e.value, c.type) === null) continue;
            if (c.pattern && !this.matches(c.pattern, e.value, local)) continue;
            local.define(c.name ?? "error", e.value);
            return this.runBlock(c.body, local, out);
          }
          throw e;
        }
    }
  }

  private conds(conds: Cond[], env: Env): boolean {
    for (const c of conds) {
      if (c.k === "expr") {
        if (!truthy(this.evalExpr(c.e, env))) return false;
      } else if (c.k === "let") {
        const v = this.evalExpr(c.e, env);
        if (v === null || v === undefined || isT(v, "opaque")) return false;
        env.define(c.name, v);
      } else if (!this.matches(c.pattern, this.evalExpr(c.e, env), env)) return false;
    }
    return true;
  }

  private matches(p: Expr, v: V, env: Env): boolean {
    if (p.k === "id" && p.name === "_") return true;
    if (p.k === "member" && p.base === null) {
      if (p.name === "none") return v === null || (isT(v, "sym") && v.name === "none");
      if (v !== null && isNum(v)) return p.name === "infinity" || p.name === "greatestFiniteMagnitude" ? num(v) === Infinity : p.name === "zero" && num(v) === 0;
      return isT(v, "sym") ? v.name === p.name : typeof v === "string" ? v === p.name : false;
    }
    if (p.k === "call" && p.callee.k === "id" && p.callee.name === "__type") {
      return truthy(this.callValue(this.lookup("__is", env), [{ label: null, value: v }, { label: null, value: this.evalExpr(p.args[0].value, env) }], []));
    }
    if (p.k === "call" && p.callee.k === "member" && (p.callee.base === null || (p.callee.base.k === "id" && this.types.get(p.callee.base.name)?.kind === "enum"))) {
      if (p.callee.name === "some") return v !== null && p.args.every((a) => this.matches(a.value, v, env));
      if (!isT(v, "sym") || v.name !== p.callee.name) return false;
      return p.args.every((a, i) => {
        const part = v.args?.[i]?.value ?? null;
        if (a.value.k === "id") {
          if (a.value.name !== "_") env.define(a.value.name, part);
          return true;
        }
        return this.matches(a.value, part, env);
      });
    }
    if (p.k === "id" && !env.get(p.name) && !this.types.has(p.name) && /^[a-z]/.test(p.name)) {
      env.define(p.name, v);
      return true;
    }
    if (p.k === "tuple") {
      const items = isT(v, "tuple") ? v.items : [];
      return p.items.every((a, i) => this.matches(a.value, items[i] ?? null, env));
    }
    const pv = this.evalExpr(p, env);
    if (isT(pv, "range")) return isNum(v) && inRange(pv, num(v));
    return equals(pv, v);
  }

  private assignTo(target: Expr, op: string, valueExpr: Expr, env: Env) {
    if (target.k === "id" && target.name === "_") {
      this.evalExpr(valueExpr, env);
      return;
    }
    const slot = this.lvalue(target, env);
    let v = this.wanting(op === "=" ? this.typeOfTarget(target, env) : null, () => this.evalExpr(valueExpr, env));
    if (op !== "=") v = this.binop(op.slice(0, -1).replace(/^&(?=[+\-*])/, ""), slot.get(), v);
    slot.set(copyValue(v));
  }

  private typeOfTarget(target: Expr, env: Env): string | null {
    const name = target.k === "id" ? target.name : target.k === "member" && target.base?.k === "id" && target.base.name === "self" ? target.name : null;
    if (name === null || !env.self || (target.k === "id" && env.get(name))) return null;
    const decl = "inst" in env.self ? env.self.inst.decl : env.self.decl;
    return decl ? (this.findProp(decl, name)?.type ?? null) : null;
  }

  private overrides = new Map<string, V>();
  private observing = new Set<Accessor>();

  private lvalue(e: Expr, env: Env): Slot {
    if (e.k === "id") {
      const s = this.slotFor(e.name, env);
      if (s) return s;
      if (e.name === "self" && env.self && "value" in env.self) {
        const ref = env.self;
        return {
          get: () => ref.value,
          set: (x) => {
            const cur = ref.value;
            if ((isT(cur, "rec") && isT(x, "rec")) || (isT(cur, "obj") && isT(x, "obj"))) {
              cur.fields.clear();
              for (const [k, value] of x.fields) cur.fields.set(k, value);
            } else ref.value = x;
          },
        };
      }
      if (this.globalProps.has(e.name)) {
        const name = e.name;
        return { get: () => this.lookup(name, env), set: (x) => void (this.tasks.frozen() || this.overrides.set(`global:${name}`, x)) };
      }
      throw new Fault(`Cannot assign to '${e.name}'`);
    }
    if (e.k === "member" && e.base) {
      if (e.base.k === "id" && e.base.name === "self") {
        const s = this.selfSlot(env.self, e.name);
        if (s) return s;
      }
      const baseV = this.evalExpr(e.base, env);
      const name = e.name;
      if (isT(baseV, "obj")) return this.fieldSlotOf(baseV, name);
      if (isT(baseV, "type")) {
        const typeName = baseV.name;
        return { get: () => this.staticMember(typeName, name), set: (x) => void (this.tasks.frozen() || this.overrides.set(`${typeName}.${name}`, x)) };
      }
      if (isT(baseV, "host")) return { get: () => baseV.get(name) ?? null, set: (x) => void baseV.call(`set:${name}`, [{ label: null, value: x }], []) };
      if (isT(baseV, "binding") && name === "wrappedValue") return { get: baseV.get, set: baseV.set };
      if (baseV === null || isT(baseV, "opaque")) return { get: () => null, set: () => {} };
      const baseSlot = this.lvalue(e.base, env);
      return {
        get: () => this.member(baseSlot.get(), name, env),
        set: (x) => {
          const cur = baseSlot.get();
          if (isT(cur, "obj")) this.fieldSlotOf(cur, name).set(x);
          else if (isT(cur, "rec")) {
            const next = { t: "rec" as const, type: cur.type, fields: new Map(cur.fields) };
            const decl = this.live(cur.type);
            this.storeField(next, decl, this.findProp(decl, name, false), name, x);
            baseSlot.set(next);
          } else if (isT(cur, "tuple")) {
            const idx = /^\d+$/.test(name) ? Number(name) : cur.labels.indexOf(name);
            const items = cur.items.slice();
            items[idx] = x;
            baseSlot.set({ ...cur, items });
          } else if (isT(cur, "binding")) {
            const inner = cur.get();
            if (isT(inner, "obj")) this.fieldSlotOf(inner, name).set(x);
            else if (isT(inner, "rec")) {
              const next = { t: "rec" as const, type: inner.type, fields: new Map(inner.fields) };
              const decl = this.live(inner.type);
              this.storeField(next, decl, this.findProp(decl, name, false), name, x);
              cur.set(next);
            }
          }
        },
      };
    }
    if (e.k === "sub") {
      const baseSlot = this.lvalue(e.base, env);
      const args = e.args.map((a) => ({ label: a.label, value: this.evalExpr(a.value, env) }));
      const idx = args[0]?.value ?? null;
      return {
        get: () => this.subscript(baseSlot.get(), args),
        set: (x) => {
          const cur = baseSlot.get();
          if (Array.isArray(cur)) {
            const next = cur.slice();
            next[num(idx)] = x;
            baseSlot.set(next);
          } else if (isT(cur, "dict")) {
            const m = new Map(cur.m);
            if (x === null) m.delete(keyOf(idx));
            else m.set(keyOf(idx), [idx, x]);
            baseSlot.set({ t: "dict", m });
          }
        },
      };
    }
    throw new Fault("Unsupported assignment");
  }

  private storeField(target: Extract<V, { t: "obj" }> | Extract<V, { t: "rec" }>, decl: TypeDecl, p: Property | undefined, name: string, v: V) {
    if (isT(target, "obj") && !p?.setter && this.tasks.frozen(target.uid)) return;
    if (p?.setter) {
      this.runAccessor(p.setter, v, target, decl, p);
      return;
    }
    const old = target.fields.get(name) ?? null;
    const next = this.fit(v, p?.type ?? null, decl);
    if (p?.willSet) this.runAccessor(p.willSet, next, target, decl, p);
    if (p && isT(target, "obj") && isModel(decl)) this.modelWrite(target, decl, p, old, next);
    target.fields.set(name, next);
    const ears = isT(target, "obj") ? this.heard.get(target.fields)?.get(name) : undefined;
    if (ears) for (const ear of [...ears]) ear(next);
    if (p?.didSet) this.runAccessor(p.didSet, old, target, decl, p);
  }

  private runAccessor(a: Accessor, value: V, self: V, decl: TypeDecl, p: Property) {
    if (this.observing.has(a)) return;
    this.observing.add(a);
    try {
      const local = new Env(this.globals, { value: self, decl }).child();
      local.define(a.param, value);
      this.scoped(p.file, false, () => this.runBody(a.body, local));
    } finally {
      this.observing.delete(a);
    }
  }

  private fieldSlotOf(obj: Extract<V, { t: "obj" }>, name: string): Slot {
    const decl = this.live(obj.type);
    const p = this.findProp(decl, name, false);
    return {
      get: () => this.member(obj, name, this.globals),
      set: (v) => this.storeField(obj, decl, p, name, v),
    };
  }

  private selfSlot(self: SelfRef, name: string): Slot | undefined {
    if (!self) return undefined;
    if ("inst" in self) {
      const inst = self.inst;
      const direct = inst.fields.get(name);
      if (direct) return direct;
      if (!name.startsWith("_")) return undefined;
      const key = name.slice(1);
      const inner = inst.fields.get(key);
      if (!inner) return undefined;
      return {
        get: inner.get,
        set: (v) => {
          if (isT(v, "binding")) inst.fields.set(key, { get: v.get, set: v.set });
          else if (inst.fresh.has(key) || !this.state.has(`${inst.key}#${key}`)) inner.set(v);
        },
      };
    }
    const v = self.value;
    if (isT(v, "obj") || isT(v, "rec")) {
      const decl = this.live(v.type);
      const p = this.findProp(decl, name, false);
      if (!v.fields.has(name) && !(p && (!p.getter || p.setter))) return undefined;
      if (isT(v, "obj")) return this.fieldSlotOf(v, name);
      return {
        get: () => (p?.getter ? this.member(v, name, this.globals) : (v.fields.get(name) ?? null)),
        set: (x) => this.storeField(v, decl, p, name, x),
      };
    }
    return undefined;
  }

  private slotFor(name: string, env: Env): Slot | undefined {
    const local = env.get(name);
    if (local) return local;
    return this.selfSlot(env.self, name);
  }

  evalExpr(e: Expr, env: Env): V {
    switch (e.k) {
      case "num":
        return e.float ? new Dbl(e.v) : e.v;
      case "str": {
        let s = "";
        for (const p of e.parts) {
          if (typeof p === "string") s += p;
          else {
            const v = this.evalExpr(p.e, env);
            s += p.fmt ? sprintf(p.fmt, [v]) : p.style ? this.formatValue(v, this.evalExpr(p.style, env)) : describe(v);
          }
        }
        return s;
      }
      case "bool":
        return e.v;
      case "nil":
        return null;
      case "id":
        return this.lookup(e.name, env);
      case "member":
        if (e.base === null) return { t: "sym", name: e.name };
        return this.member(this.evalExpr(e.base, env), e.name, env);
      case "call":
        return this.evalCall(e, env);
      case "sub":
        return this.subscript(
          this.evalExpr(e.base, env),
          e.args.map((a) => ({ label: a.label, value: this.evalExpr(a.value, env) })),
        );
      case "closure":
        return { t: "closure", fn: e, env, file: this.curFile };
      case "bin": {
        if (e.op === "&&") return truthy(this.evalExpr(e.l, env)) && truthy(this.evalExpr(e.r, env));
        if (e.op === "||") return truthy(this.evalExpr(e.l, env)) || truthy(this.evalExpr(e.r, env));
        if (e.op === "??") {
          const l = this.evalExpr(e.l, env);
          return l === null || l === undefined || isT(l, "opaque") ? this.evalExpr(e.r, env) : l;
        }
        return this.binop(e.op, this.evalExpr(e.l, env), this.evalExpr(e.r, env));
      }
      case "un": {
        const v = this.evalExpr(e.e, env);
        if (e.op === "!") return !truthy(v);
        if (e.op === "-") return v instanceof Dbl ? new Dbl(-v.v) : -num(v);
        if (e.op === "~") return ~num(v);
        return v;
      }
      case "tern":
        return truthy(this.wanting(null, () => this.evalExpr(e.c, env))) ? this.evalExpr(e.a, env) : this.evalExpr(e.b, env);
      case "try":
        try {
          return this.evalExpr(e.e, env);
        } catch (err) {
          if (!(err instanceof Thrown)) throw err;
          if (e.force) throw new Fault(`'try!' failed: ${this.errorText(err.value)}`);
          return null;
        }
      case "array":
        return e.items.map((x) => this.evalExpr(x, env));
      case "dict": {
        const m = new Map<string, [V, V]>();
        for (const [k, x] of e.entries) {
          const kv = this.evalExpr(k, env);
          m.set(keyOf(kv), [kv, this.evalExpr(x, env)]);
        }
        return { t: "dict", m };
      }
      case "keypath":
        return { t: "keypath", path: e.path };
      case "tuple":
        return { t: "tuple", items: e.items.map((a) => this.evalExpr(a.value, env)), labels: e.items.map((a) => a.label) };
      case "ifexpr": {
        const local = env.child();
        if (this.conds(e.conds, local)) return this.runBody(e.a, local);
        return e.b ? this.runBody(e.b, env.child()) : null;
      }
    }
  }

  private lookup(name: string, env: Env): V {
    if (name.startsWith("$") && !/^\$\d+$/.test(name)) {
      const base = name.slice(1);
      const local = env.get(name);
      if (local) return local.get();
      const holder = env.self && "value" in env.self ? env.self.value : null;
      if (isT(holder, "obj") && this.isPublished(holder, base)) return this.published(holder, base);
      const slot = this.slotFor(base, env);
      if (slot) {
        const cur = slot.get();
        if (isT(cur, "binding")) return cur;
        return { t: "binding", get: () => slot.get(), set: (v) => slot.set(v) };
      }
      return { t: "binding", get: () => null, set: () => {} };
    }
    const local = env.get(name);
    if (local) return local.get();
    const generic = this.generics[this.generics.length - 1]?.get(name);
    if (generic !== undefined) return { t: "type", name: generic };
    if (name === "self" || name === "Self" || name === "super") return name === "Self" ? this.selfType(env.self) : this.selfValue(env.self);
    const fromSelf = this.selfMember(env.self, name, env);
    if (fromSelf !== undefined) return fromSelf;
    const g = this.globalProps.get(name);
    if (g) return g.getter ? this.propValue(g, this.globals) : this.cached(`global:${name}`, g.file, name, () => this.propValue(g, this.globals));
    if (this.clashes.has(name)) {
      const own = this.typeFor(name, this.scopeOf(env));
      if (own) return { t: "type", name: own.name };
    }
    if (this.types.has(name) || BUILTIN_TYPES.has(name) || isViewName(name) || isNative(name) || name === "ForEach" || name === "WindowGroup" || name === "GeometryReader" || name === "Canvas" || name === "Path") return { t: "type", name };
    const f = this.funcs.get(name);
    if (f) return { t: "fn", name, call: (args, trailing) => this.callMethod(this.overload(f, args, trailing), args, trailing, this.globals) };
    const builtin = this.builtinFunction(name);
    if (builtin) return builtin;
    if (/^\$\d+$/.test(name)) return null;
    if (OPERATORS.has(name)) return this.operator(name);
    if (/^[A-Z]/.test(name) || /^k[A-Z]/.test(name)) return this.opaque(name);
    throw new Fault(`Unknown name '${name}'`);
  }

  private sortUsing(list: V[], using: { path: V; reverse: boolean }[]): V[] {
    const at = (v: V, path: V) => (isT(path, "keypath") ? this.keyPathOr(path, v) : v);
    return list.sort((x, y) => {
      for (const { path, reverse } of using) {
        const c = compare(at(x, path), at(y, path));
        if (c !== 0) return reverse ? -c : c;
      }
      return 0;
    });
  }

  private operator(name: string): V {
    return {
      t: "fn",
      name,
      call: (args) => {
        const a = args[0]?.value ?? null;
        const b = args[1]?.value ?? null;
        if (name === "&&") return truthy(a) && truthy(b);
        if (name === "||") return truthy(a) || truthy(b);
        if (args.length === 1 && name === "-") return this.binop("-", 0, a);
        return this.binop(name, a, b);
      },
    };
  }

  private enumOf(caseName: string): string | undefined {
    const hit = this.caseOwner.get(caseName);
    if (hit !== undefined) return hit ?? undefined;
    let found: string | null = null;
    for (const t of this.types.values()) {
      if (t.kind === "enum" && t.cases.some((c) => c.name === caseName)) {
        if (found) {
          found = null;
          break;
        }
        found = t.name;
      }
    }
    this.caseOwner.set(caseName, found);
    return found ?? undefined;
  }

  private opaque(name: string, view = false): V {
    const base = name.replace(/^<|>$/g, "").split(".")[0];
    if (/^(CM|CL|AV|CH|LA|NW|CB|UI|NS|MK|HK|SK|WK|GK|EK|PH|CN|AR|RP|ST|SF|MP)[A-Z]/.test(base) || /Manager$|Engine$|Session$|Monitor$|Center$/.test(base)) this.note(`~${base}`);
    return view ? { t: "opaque", name, view: true } : { t: "opaque", name };
  }

  private typeNamesOf(v: V): string[] {
    if (v instanceof Dbl) return NAMES_DOUBLE;
    if (typeof v === "number") return NAMES_INT;
    if (typeof v === "string") return NAMES_STRING;
    if (typeof v === "boolean") return NAMES_BOOL;
    if (Array.isArray(v)) return NAMES_ARRAY;
    if (v === null || typeof v !== "object") return NAMES_NONE;
    switch (v.t) {
      case "range":
        return NAMES_RANGE;
      case "color":
        return NAMES_COLOR;
      case "font":
        return NAMES_FONT;
      case "date":
        return NAMES_DATE;
      case "dict":
        return NAMES_DICT;
      case "views":
        return NAMES_VIEW;
      case "sym":
        if (!v.type) {
          if (toFont(v)) return NAMES_FONT;
          if (toColor(v, this.scheme)) return NAMES_COLOR;
          return NAMES_NONE;
        }
        return this.types.has(v.type) ? NAMES_NONE : [v.type];
      case "host":
        return v.kind === "Data" || v.kind === "Bundle" || v.kind === "URLSession" || v.kind === "JSONDecoder" ? [v.kind] : NAMES_NONE;
      default:
        return NAMES_NONE;
    }
  }

  private suits(v: V, declared: string): number {
    const optional = /[?!]$/.test(declared.trim());
    const type = declared.trim().replace(/^(?:inout|some|any|borrowing|consuming|__owned)\s+/, "").replace(/@\w+\s*(?:\([^)]*\)\s*)?/g, "").replace(/[?!]+$/, "").trim();
    if (v === null || v === undefined) return optional ? 2 : 1;
    const makes = /->/.test(type);
    if (isT(v, "closure") || isT(v, "fn")) return makes ? 2 : SCALAR.test(type) || /KeyPath\b/.test(type) || type.startsWith("[") ? 0 : 1;
    if (makes) return isT(v, "opaque") || (typeof v === "object" && "t" in v && String(v.t).includes("path")) ? 1 : 0;
    const base = baseName(type);
    if (typeof v === "string") return /^(String|Substring|StringProtocol|LocalizedStringKey|LocalizedStringResource|Character)$/.test(base) ? 2 : SCALAR.test(type) || type.startsWith("[") ? 0 : 1;
    if (typeof v === "boolean") return base === "Bool" ? 2 : SCALAR.test(type) || type.startsWith("[") ? 0 : 1;
    if (v instanceof Dbl) return /^(Double|CGFloat|Float\d*|TimeInterval|Decimal|BinaryFloatingPoint|FloatingPoint)$/.test(base) ? 2 : SCALAR.test(type) || type.startsWith("[") ? 0 : 1;
    if (typeof v === "number") return /^(Int\d*|UInt\d*|BinaryInteger|FixedWidthInteger)$/.test(base) ? 2 : /^(String|Substring|Character|Bool)$/.test(base) || type.startsWith("[") ? 0 : 1;
    if (Array.isArray(v)) return /^\[[^:]*\]$/.test(type) || /^(Array|Set|ArraySlice|Collection|Sequence|RandomAccessCollection|BidirectionalCollection|MutableCollection)$/.test(base) ? 2 : SCALAR.test(type) || type.startsWith("[") ? 0 : 1;
    const named = this.typeFor(base);
    if (isT(v, "sym")) {
      if (v.type) return v.type === base || v.type === named?.name ? 2 : SCALAR.test(type) || named ? 0 : 1;
      if (named?.kind === "enum") return named.cases.some((c) => c.name === v.name) ? 2 : this.findProp(named, v.name, true) || this.findMethod(named, v.name, true) ? 2 : 0;
      return SCALAR.test(type) || type.startsWith("[") ? 0 : 1;
    }
    if (isT(v, "rec") || isT(v, "obj")) {
      if (v.type.name === base || this.live(v.type) === named || this.conforms(this.live(v.type), base)) return 2;
      return SCALAR.test(type) || type.startsWith("[") || (named && !this.protocols.has(base)) ? 0 : 1;
    }
    if (isT(v, "color")) return base === "Color" || base === "ShapeStyle" ? 2 : SCALAR.test(type) || named ? 0 : 1;
    if (isT(v, "date")) return base === "Date" ? 2 : SCALAR.test(type) || named ? 0 : 1;
    return 1;
  }

  private choose(list: Method[], args: EvArg[], trailing: V[]): Method | undefined {
    let best: Method | undefined;
    let top = -1;
    for (const m of list) {
      const bound = this.bind(m.params, args, trailing, true);
      if (!bound) continue;
      let score = 0;
      for (let i = 0; i < bound.length && score >= 0; i++) {
        const v = bound[i];
        const type = m.params[i].type;
        if (v === undefined) continue;
        const fit = type.endsWith("...") || m.generics?.includes(baseName(type)) ? 1 : this.suits(v, type);
        score = fit ? score + fit * 8 : -1;
      }
      if (score < 0) continue;
      score -= Math.min(7, bound.filter((v) => v === undefined).length);
      if (score > top || !best) {
        best = m;
        top = score;
      }
    }
    return best;
  }

  private overload(list: Method[], args: EvArg[], trailing: V[]): Method {
    return list.length < 2 ? list[0] : (this.choose(list, args, trailing) ?? list[0]);
  }

  private ownCall(self: SelfRef, name: string, args: EvArg[], trailing: V[], env: Env): V | undefined {
    const decl = this.scopeOf(new Env(this.globals, self));
    if (decl && self) {
      const home = decl.kind === "extension" ? decl : this.live(decl);
      const list = this.members(home).methods.get(name);
      const m = list && this.members(home).props.has(name) ? this.choose(list, args, trailing) : undefined;
      if (m) {
        const run = () => this.callMethod(m, args, trailing, new Env(this.globals, m.isStatic ? { value: { t: "type", name: home.name }, decl: home } : self));
        return "inst" in self ? this.withInst(self.inst, run) : run();
      }
    }
    const found = this.selfMember(self, name, env);
    return found !== undefined && (isT(found, "fn") || isT(found, "closure")) ? this.callValue(found, args, trailing) : undefined;
  }

  private sibling(decl: TypeDecl, m: Method, args: EvArg[], trailing: V[]): Method {
    const all = this.members(decl).methods.get(m.name);
    if (!all || all.length < 2) return m;
    return this.choose(all.filter((x) => x.isStatic === m.isStatic), args, trailing) ?? m;
  }

  private extMember(v: V, name: string, kind: "method" | "prop", call?: { args: EvArg[]; trailing: V[] }): { m?: Method; p?: Property } | undefined {
    if (!this.exts.size) return undefined;
    if (call) {
      const all = this.typeNamesOf(v).flatMap((t) => (this.exts.get(t) ?? []).flatMap((e) => e.methods.filter((x) => x.name === name && !x.isStatic)));
      const m = all.length ? (this.choose(all, call.args, call.trailing) ?? (COMMON_MEMBERS.has(name) ? undefined : all[0])) : undefined;
      return m && { m };
    }
    for (const t of this.typeNamesOf(v)) {
      for (const e of this.exts.get(t) ?? []) {
        if (kind === "method") {
          const m = e.methods.find((x) => x.name === name && !x.isStatic);
          if (m) return { m };
        } else {
          const p = e.props.find((x) => x.name === name && !x.isStatic && !!x.getter);
          if (p) return { p };
        }
      }
    }
    return undefined;
  }

  private selfValue(self: SelfRef): V {
    if (!self) return null;
    if ("inst" in self) return { t: "sym", name: "self" };
    return self.value;
  }

  private selfType(self: SelfRef): V {
    if (!self) return null;
    if ("inst" in self) return { t: "type", name: self.inst.decl.name };
    return self.decl ? { t: "type", name: self.decl.name } : null;
  }

  private selfMember(self: SelfRef, name: string, env: Env): V | undefined {
    if (!self) return undefined;
    if ("inst" in self) {
      const inst = self.inst;
      const f = inst.fields.get(name) ?? (name.startsWith("_") ? inst.fields.get(name.slice(1)) : undefined);
      if (f) return f.get();
      const p = this.findProp(inst.decl, name, false);
      if (p?.getter) return this.withInst(inst, () => this.propValue(p, new Env(this.globals, self)));
      const m = this.findMethod(inst.decl, name, false);
      if (m) return { t: "fn", name, call: (args, trailing) => this.withInst(inst, () => this.callMethod(this.sibling(inst.decl, m, args, trailing), args, trailing, new Env(this.globals, self))) };
      if (this.findProp(inst.decl, name, true) || this.findMethod(inst.decl, name, true)) return this.staticMember(inst.decl.name, name);
      return undefined;
    }
    const v = self.value;
    const decl = self.decl ? (self.decl.kind === "extension" ? self.decl : this.live(self.decl)) : null;
    if (!decl || this.typeNamesOf(v).length) {
      const ext = this.extMember(v, name, "prop");
      if (ext?.p) return this.propValue(ext.p, new Env(this.globals, self));
      const extM = this.extMember(v, name, "method");
      if (extM?.m) {
        const m = extM.m;
        return {
          t: "fn",
          name,
          call: (args, trailing) => {
            const fit = this.extMember(v, name, "method", { args, trailing });
            if (!fit) return this.callMember(v, name, args, trailing, env);
            return this.callMethod(fit.m ?? m, args, trailing, new Env(this.globals, self));
          },
        };
      }
      if (!decl && /^[a-z]/.test(name)) {
        if (nodesOf(v)) return { t: "fn", name, call: (args, trailing) => this.callMember(v, name, args, trailing, env) };
        try {
          return this.member(v, name, env);
        } catch (e) {
          if (!(e instanceof Fault) || e instanceof Abort) throw e;
        }
        if (this.typeNamesOf(v).length) return { t: "fn", name, call: (args, trailing) => this.callMember(v, name, args, trailing, env) };
        return undefined;
      }
      if (!decl) return undefined;
    }
    if (isT(v, "type")) {
      const st = this.staticMember(decl.name, name);
      if (!isT(st, "sym") || st.type !== undefined || decl.cases.some((c) => c.name === name)) {
        if (!(isT(st, "sym") && st.type === decl.name && !decl.cases.some((c) => c.name === name))) return st;
      }
    }
    if ((isT(v, "rec") || isT(v, "obj")) && v.fields.has(name)) return v.fields.get(name) ?? null;
    const p = this.findProp(decl, name);
    if (p && !p.isStatic) {
      if (p.getter) return this.propValue(p, new Env(this.globals, self));
      if (p.isLazy && p.init && (isT(v, "rec") || isT(v, "obj"))) {
        const made = coerce(this.propValue(p, new Env(this.globals, self)), p.type);
        v.fields.set(name, made);
        return made;
      }
    }
    if (p?.isStatic) return this.staticMember(decl.name, name);
    const m = this.findMethod(decl, name);
    if (m) return { t: "fn", name, call: (args, trailing) => this.callMethod(this.sibling(decl, m, args, trailing), args, trailing, new Env(this.globals, self)) };
    if (decl.kind === "enum") {
      if (decl.cases.some((c) => c.name === name)) return { t: "sym", name, type: decl.name };
      if (isT(v, "sym") && name === "rawValue") return this.caseRaw(decl, v.name);
    }
    return undefined;
  }

  private callMethod(m: Method, args: EvArg[], trailing: V[], env: Env): V {
    const want = this.want;
    this.want = null;
    const local = env.child();
    const bound = this.bind(m.params, args, trailing, false) ?? [];
    const outer = this.generics[this.generics.length - 1];
    const known = new Map<string, string>();
    if (m.generics?.length) {
      m.params.forEach((param, i) => {
        const given = bound[i];
        const meta = /^(.+)\.Type$/.exec(param.type.trim());
        if (meta && given !== undefined) unify(meta[1].replace(/^\((.*)\)$/, "$1"), typeNameOf(given), m.generics!, known);
      });
      if (m.ret && want) unify(m.ret.replace(/[?!]$/, ""), want.replace(/[?!]$/, ""), m.generics, known);
    }
    const ret = m.ret && known.has(m.ret.trim()) ? known.get(m.ret.trim())! : m.ret && outer?.has(m.ret.trim()) ? outer.get(m.ret.trim())! : m.ret;
    m.params.forEach((param, i) => {
      const given = bound[i];
      const v = given !== undefined ? given : param.def ? this.evalExpr(param.def, local) : placeholderFor(param.type);
      local.define(param.name, this.fit(v, param.type, this.scopeOf(env)));
    });
    this.shareSlots(m.params, args, local);
    this.rets.push(ret);
    this.generics.push(known);
    try {
      return named(this.scoped(m.file, isViewType(m.ret), () => this.runBody(m.body, local)), m.ret);
    } finally {
      this.rets.pop();
      this.generics.pop();
      this.want = want;
    }
  }

  private shareSlots(params: Param[], args: EvArg[], local: Env) {
    const given = args.filter((a) => a.slot);
    if (!given.length) return;
    for (const param of params) {
      if (!param.inout) continue;
      const slot = given.shift()?.slot;
      if (slot) local.alias(param.name, slot);
    }
  }

  private layouts = new Map<string, { value: V; decl: TypeDecl; children: ViewNode[] }>();

  private arrangedView(value: V, decl: TypeDecl, content: V | undefined): V {
    const children = flattenGroups(content === undefined ? [] : this.build(content, []));
    const key = `${this.prefix}${this.childKey("<Layout>")}`;
    if (this.layouts.size > 400) this.layouts.clear();
    this.layouts.set(key, { value, decl, children });
    return views([{ id: "", type: "Layout", props: { layout: key }, children }]);
  }

  arrange(key: string, proposal: Proposal, gauge: Gauge): Arrangement | null {
    const layout = this.layouts.get(key);
    if (!layout) return null;
    const decl = this.live(layout.decl);
    const places: (Placed | null)[] = layout.children.map(() => null);
    const made: Arrangement = { width: 0, height: 0, places };
    this.guarded(() => {
      const env = () => new Env(this.globals, { value: layout.value, decl });
      const subviews = subviewsOf(layout.children, gauge, places, (name) => this.staticMember(name, "defaultValue"));
      const prepare = this.findMethod(decl, "makeCache");
      let cache: V = prepare ? this.callMethod(prepare, [{ label: "subviews", value: subviews }], [], env()) : null;
      const shared = { label: "cache", value: cache, slot: { get: () => cache, set: (v: V) => void (cache = v) } };
      const run = (name: string, first: EvArg[]): V => {
        const m = this.findMethod(decl, name);
        return m ? this.callMethod(m, [...first, { label: "proposal", value: proposedSize(proposal) }, { label: "subviews", value: subviews }, { ...shared, value: cache }], [], env()) : null;
      };
      const box = sizeOf(run("sizeThatFits", []));
      made.width = Number.isFinite(box.width) ? box.width : (proposal.width ?? 0);
      made.height = Number.isFinite(box.height) ? box.height : (proposal.height ?? 0);
      places.fill(null);
      run("placeSubviews", [{ label: "in", value: rect(0, 0, made.width, made.height) }]);
    });
    return made;
  }

  callValue(fn: V, args: EvArg[], trailing: V[]): V {
    if (isT(fn, "fn")) return fn.call(args, trailing);
    if (isT(fn, "host") && fn.kind === "StackLayout") return fn.call("callAsFunction", args, trailing) ?? null;
    if (isT(fn, "rec") || isT(fn, "obj")) {
      const decl = this.live(fn.type);
      const m = this.findMethod(decl, "callAsFunction");
      if (m) return this.callMethod(this.sibling(decl, m, args, trailing), args, trailing, new Env(this.globals, { value: fn, decl }));
      return this.conforms(decl, "Layout") ? this.arrangedView(fn, decl, trailing[0] ?? args[0]?.value) : null;
    }
    if (isT(fn, "closure")) {
      const env = (fn.env as Env).child();
      const params = fn.fn.params;
      const values = [...args.map((a) => a.value), ...trailing];
      if (params.length === 1 && values.length > 1) values.splice(0, values.length, { t: "tuple", items: values.slice(), labels: values.map(() => null) });
      const wanted = params.length > 1 ? params.length : params.length === 0 ? maxDollar(fn.fn) + 1 : 1;
      if (wanted > 1 && values.length === 1 && isT(values[0], "tuple")) values.splice(0, 1, ...(values[0] as Extract<V, { t: "tuple" }>).items);
      params.forEach((p, i) => {
        const v = values[i] ?? null;
        env.define(p, v);
        if (p.startsWith("$") && isT(v, "binding")) env.alias(p.slice(1), { get: v.get, set: v.set });
      });
      values.forEach((v, i) => env.define(`$${i}`, v));
      args.forEach((a, i) => {
        if (a.slot && params[i]) env.alias(params[i], a.slot);
      });
      const prevFile = this.curFile;
      const prevWant = this.want;
      if (fn.file !== undefined) this.curFile = fn.file;
      this.want = null;
      this.rets.push(null);
      try {
        return this.runBody(fn.fn.body, env);
      } finally {
        this.rets.pop();
        this.curFile = prevFile;
        this.want = prevWant;
      }
    }
    if (isT(fn, "type")) return this.callType(fn.name, args, trailing, this.globals);
    return null;
  }

  private updateGesture(fn: V, value: V, slot: Slot) {
    if (!isT(fn, "closure")) return;
    const env = (fn.env as Env).child();
    const params = fn.fn.params;
    env.define("$0", value);
    env.alias("$1", slot);
    env.define("$2", null);
    if (params[0]) env.define(params[0], value);
    if (params[1]) env.alias(params[1], slot);
    if (params[2]) env.define(params[2], { t: "opaque", name: "Transaction" });
    this.scoped(fn.file, false, () => this.runBody(fn.fn.body, env));
  }

  private reduceInto(fn: V | undefined, initial: V, list: V[]): V {
    let acc = copyValue(initial);
    const slot: Slot = { get: () => acc, set: (v) => void (acc = v) };
    if (!fn || !isT(fn, "closure")) return acc;
    const params = fn.fn.params;
    for (const x of list) {
      this.tick();
      const env = (fn.env as Env).child();
      env.alias("$0", slot);
      env.define("$1", x);
      if (params[0]) env.alias(params[0], slot);
      if (params[1]) env.define(params[1], x);
      this.runBody(fn.fn.body, env);
    }
    return acc;
  }

  private referred(e: Expr, env: Env): Slot | undefined {
    try {
      return this.lvalue(e, env);
    } catch (err) {
      if (err instanceof Abort || !(err instanceof Fault)) throw err;
      return undefined;
    }
  }

  private evalCall(e: Extract<Expr, { k: "call" }>, env: Env): V {
    const want = this.want;
    this.want = null;
    try {
      return this.performCall(e, env, want);
    } finally {
      this.want = want;
    }
  }

  private performCall(e: Extract<Expr, { k: "call" }>, env: Env, want: string | null): V {
    const lazy = e.callee.k === "id" && e.callee.name === "NavigationLink";
    const args: EvArg[] = e.args.map((a) => ({
      label: a.label,
      value: lazy && a.label === "destination" && a.value.k !== "closure" ? { t: "closure", fn: { params: [], body: [{ k: "expr", e: a.value, pos: a.value.pos }] }, env, file: this.curFile } : this.evalExpr(a.value, env),
      ...(a.ref ? { slot: this.referred(a.value, env) } : {}),
    }));
    const trailing: V[] = [];
    for (const t of e.trailing) {
      const fn: V = { t: "closure", fn: t.fn, env, file: this.curFile };
      if (t.label === null) trailing.push(fn);
      else args.push({ label: t.label, value: fn });
    }
    const callee = e.callee;
    if (callee.k === "member" && callee.base === null) {
      if (callee.name === "constant") {
        const v = args[0]?.value ?? null;
        return { t: "binding", get: () => v, set: () => {} };
      }
      if (callee.name === "init") {
        const target = want ? baseName(want) : "";
        const decl = target ? this.typeFor(target, this.scopeOf(env)) : undefined;
        if (decl && decl.kind !== "extension") return this.construct(decl, args, trailing);
        if (/^(OSAllocatedUnfairLock|Mutex|NSLock|NSRecursiveLock|PassthroughSubject|CurrentValueSubject)$/.test(target)) return this.callType(target, args, trailing, env);
        return args.length && args.every((a) => a.label) ? { t: "tuple", items: args.map((a) => a.value), labels: args.map((a) => a.label ?? ""), made: true } : null;
      }
      return { t: "sym", name: callee.name, args: trailing.length ? [...args, ...trailing.map((value) => ({ label: "trailing", value }))] : args };
    }
    if (callee.k === "member" && callee.base) {
      const name = callee.name;
      const owner = env.self && "value" in env.self ? env.self.value : null;
      if (name === "init" && callee.base.k === "id" && callee.base.name === "self" && isT(owner, "type") && !this.forming.some((h) => h.self === owner)) return this.callType(owner.name, args, trailing, env);
      if (name === "init" && callee.base.k === "id" && (callee.base.name === "self" || callee.base.name === "super")) {
        this.delegateInit(callee.base.name === "super", args, trailing, env);
        return null;
      }
      if (MUTATING.has(name)) {
        let slot: Slot | null = null;
        try {
          slot = this.lvalue(callee.base, env);
        } catch (err) {
          if (err instanceof Abort || !(err instanceof Fault)) throw err;
          slot = null;
        }
        if (slot) {
          const cur = slot.get();
          if (Array.isArray(cur) || typeof cur === "boolean" || isT(cur, "dict") || isNum(cur)) return this.mutate(slot, cur, name, args, trailing);
        }
      }
      const base = this.evalExpr(callee.base, env);
      this.want = want;
      return this.callMember(base, name, args, trailing, env, callee.base);
    }
    this.want = want;
    if (callee.k === "id") {
      const name = callee.name;
      const local = env.get(name);
      if (local) return this.callValue(local.get(), args, trailing);
      const self = env.self;
      const own = name === "Self" ? this.selfType(self) : null;
      if (isT(own, "type")) return this.callType(own.name, args, trailing, env);
      const implicit = self && "value" in self && /^[a-z]/.test(name) ? self.value : undefined;
      if (implicit !== undefined && (isT(implicit, "rec") || isT(implicit, "obj") || (isT(implicit, "sym") && implicit.type) || isT(implicit, "type"))) {
        const fromSelf = this.ownCall(self, name, args, trailing, env);
        if (fromSelf !== undefined) return fromSelf;
        return this.callType(name, args, trailing, env);
      }
      if (implicit !== undefined && !this.types.has(name) && !isViewName(name)) {
        const extM = this.extMember(implicit, name, "method", { args, trailing });
        if (extM?.m) return this.callMethod(extM.m, args, trailing, new Env(this.globals, self));
        const collection = Array.isArray(implicit) || isT(implicit, "range") || isT(implicit, "dict");
        const global = this.funcs.has(name) || (!!this.builtinFunction(name) && !((name === "min" || name === "max") && args.length < 2 && collection));
        if (!global) {
          try {
            return this.callMember(implicit, name, args, trailing, env);
          } catch (err) {
            if (!(err instanceof Fault) || err instanceof Abort) throw err;
          }
        }
        return this.callType(name, args, trailing, env);
      }
      const fromSelf = this.ownCall(self, name, args, trailing, env);
      if (fromSelf !== undefined) return fromSelf;
      return this.callType(name, args, trailing, env);
    }
    if (callee.k === "array" || callee.k === "dict") return this.callType(callee.k === "array" ? "Array" : "Dictionary", args, trailing, env);
    return this.callValue(this.evalExpr(callee, env), args, trailing);
  }

  private callType(name: string, args: EvArg[], trailing: V[], env: Env): V {
    const user = this.typeFor(name, this.scopeOf(env));
    if (user) return this.construct(user, args, trailing);
    const generic = /^[A-Z]/.test(name) ? this.generics[this.generics.length - 1]?.get(name) : undefined;
    if (generic !== undefined && this.types.has(generic)) return this.construct(this.types.get(generic)!, args, trailing);
    const f = this.funcs.get(name);
    if (f) return this.callMethod(this.overload(f, args, trailing), args, trailing, this.globals);
    if (name === "PhaseAnimator" || name === "KeyframeAnimator") return views(this.animated(name, args, trailing));
    if (isKeyframe(name)) return views(keyframePart(name, args, trailing, this.ctx()));
    if (isDataName(name)) return dataCall(name, args, this.want, this.data());
    const ctx = this.ctx();
    const first = arg(args, null);
    if (name === "ForEach") {
      const data = arg(args, null);
      const fn = trailing[0] ?? arg(args, "content");
      return views(forEachRows(data ?? null, fn, ctx, arg(args, "id")));
    }
    if (name === "NavigationStack" || name === "NavigationView") return this.navigationView(args, trailing);
    if (name === "NavigationSplitView") return this.splitView(args, trailing);
    if (name === "NavigationLink") return this.navigationLink(args, trailing);
    if (name === "AsyncImage") return this.asyncImage(args, trailing);
    if (name === "Alert" || name === "ActionSheet") return { t: "tuple", items: args.map((a) => a.value), labels: args.map((a) => a.label) };
    const gesture = makeGesture(name, args);
    if (gesture) return gesture;
    if (name === "StaticConfiguration" || name === "AppIntentConfiguration" || name === "IntentConfiguration") return views([{ id: "", type: "WidgetConfig", props: { kind: arg(args, "kind") ?? "", provider: arg(args, "provider") ?? null, content: trailing[0] ?? arg(args, "content") ?? null } }]);
    if (name === "Timeline") return { t: "host", kind: "Timeline", get: (field) => (field === "entries" ? (arg(args, "entries") ?? null) : undefined), call: () => undefined, data: arg(args, "entries") ?? [] };
    if (name === "WidgetPreviewContext") return { t: "sym", name: symName(arg(args, "family") ?? null, "systemSmall") };
    if (name === "WindowGroup" || name === "Settings" || name === "DocumentGroup" || name === "MenuBarExtra" || name === "Window") return views(this.build(trailing[0] ?? arg(args, "content"), []));
    const custom = this.extensionInit(name, args, trailing);
    if (custom !== undefined) return custom;
    if (name === "AnyLayout" && first !== undefined) return first;
    if (/^(HStack|VStack|ZStack|Grid)Layout$/.test(name)) {
      const stack = name.slice(0, -6);
      const lay = (content: V[]): V => views(makeView(stack, args, content, this.ctx()) ?? []);
      return trailing.length ? lay(trailing) : { t: "host", kind: "StackLayout", get: () => undefined, call: (method, given, content) => (method === "callAsFunction" ? lay(content.length ? content : given.map((a) => a.value)) : undefined) };
    }
    if (name === "ProposedViewSize") return makeProposal(args);
    if (name === "ViewSpacing") return viewSpacing();
    if (name === "GeometryReader") return this.geometryView(trailing);
    if (name === "Canvas") return this.canvasView(args, trailing);
    if (isNative(name)) return views(nativeView(name, args, trailing, this.nativeHost()));
    if (name === "Image" && arg(args, "uiImage") !== undefined) return views([imageOf(arg(args, "uiImage")) ?? { id: "", type: "Image", props: { system: "photo" } }]);
    if (isViewName(name)) {
      const nodes = makeView(name, args, trailing, ctx);
      if (nodes) return views(nodes);
    }
    const builtin = this.builtinCall(name, args, trailing, env);
    if (builtin !== undefined) return builtin;
    const fn = this.builtinFunction(name);
    if (fn && isT(fn, "fn")) return fn.call(args, trailing);
    if (!/^[A-Z]/.test(name)) return this.opaque(name);
    const closures = [...trailing, ...args.filter((a) => a.label !== null && /^(content|label|header|footer|title|icon|actions)$/.test(a.label) && isT(a.value, "closure")).map((a) => a.value)];
    if (closures.length && !NOT_A_CONTAINER.test(name)) {
      this.note(name);
      return views([{ id: "", type: "Group", props: {}, children: closures.flatMap((c) => this.build(c, [])) }]);
    }
    return this.opaque(name, !closures.length && !NOT_A_VIEW.test(name));
  }

  private mutate(slot: Slot, cur: V, name: string, args: EvArg[], trailing: V[]): V {
    const a0 = args[0]?.value ?? null;
    if (typeof cur === "boolean" && name === "toggle") {
      slot.set(!cur);
      return null;
    }
    if (isNum(cur) && name === "negate") {
      slot.set(cur instanceof Dbl ? new Dbl(-cur.v) : -num(cur));
      return null;
    }
    if (isT(cur, "dict")) {
      const m = new Map(cur.m);
      if (name === "removeValue") m.delete(keyOf(a0));
      if (name === "updateValue") m.set(keyOf(args[1]?.value ?? null), [args[1]?.value ?? null, a0]);
      if (name === "removeAll") m.clear();
      slot.set({ t: "dict", m });
      return null;
    }
    if (!Array.isArray(cur)) return null;
    const next = cur.slice();
    let result: V = null;
    switch (name) {
      case "append":
        if (arg(args, "contentsOf") !== undefined) next.push(...sequence(arg(args, "contentsOf") ?? null));
        else next.push(copyValue(a0));
        break;
      case "insert": {
        const at = arg(args, "at");
        if (at === undefined) {
          if (!next.some((x) => equals(x, a0))) next.push(copyValue(a0));
        } else if (arg(args, "contentsOf") !== undefined) next.splice(num(at), 0, ...sequence(arg(args, "contentsOf") ?? null));
        else next.splice(num(at), 0, copyValue(a0));
        break;
      }
      case "remove": {
        const at = arg(args, "at");
        if (at !== undefined) result = next.splice(num(at), 1)[0] ?? null;
        else if (isT(arg(args, "atOffsets") ?? null, "range") || Array.isArray(arg(args, "atOffsets") ?? null)) {
          const drop = sequence(arg(args, "atOffsets") ?? null).map(num);
          next.splice(0, next.length, ...next.filter((_x, i) => !drop.includes(i)));
        } else {
          const i = next.findIndex((x) => equals(x, a0));
          if (i >= 0) result = next.splice(i, 1)[0] ?? null;
        }
        break;
      }
      case "removeAll": {
        const pred = arg(args, "where") ?? trailing[0];
        if (pred !== undefined) {
          const kept = next.filter((x) => !truthy(this.callValue(pred, [{ label: null, value: x }], [])));
          next.splice(0, next.length, ...kept);
        } else next.length = 0;
        break;
      }
      case "removeLast":
      case "popLast":
        result = next.pop() ?? null;
        break;
      case "removeFirst":
        result = next.shift() ?? null;
        break;
      case "sort": {
        const using = comparatorsOf(arg(args, "using"));
        if (using.length) {
          this.sortUsing(next, using);
          break;
        }
        const by = arg(args, "by") ?? trailing[0];
        next.sort((x, y) => (by !== undefined ? (truthy(this.callValue(by, [{ label: null, value: x }, { label: null, value: y }], [])) ? -1 : 1) : compare(x, y)));
        break;
      }
      case "shuffle":
        next.sort(() => random() - 0.5);
        break;
      case "reverse":
        next.reverse();
        break;
      case "move": {
        const fromOffsets = arg(args, "fromOffsets");
        const to = num(arg(args, "toOffset") ?? 0);
        const idxs = sequence(fromOffsets ?? null).map(num);
        const moving = idxs.map((i) => next[i]);
        const rest = next.filter((_x, i) => !idxs.includes(i));
        rest.splice(Math.max(0, Math.min(to - idxs.filter((i) => i < to).length, rest.length)), 0, ...moving);
        next.splice(0, next.length, ...rest);
        break;
      }
      case "swapAt": {
        const i = num(args[0]?.value ?? 0);
        const j = num(args[1]?.value ?? 0);
        if (i >= 0 && j >= 0 && i < next.length && j < next.length) [next[i], next[j]] = [next[j], next[i]];
        break;
      }
      case "formUnion":
        for (const x of sequence(a0)) if (!next.some((y) => equals(x, y))) next.push(x);
        break;
      case "subtract": {
        const drop = sequence(a0);
        next.splice(0, next.length, ...next.filter((x) => !drop.some((y) => equals(x, y))));
        break;
      }
      case "formIntersection": {
        const keep = sequence(a0);
        next.splice(0, next.length, ...next.filter((x) => keep.some((y) => equals(x, y))));
        break;
      }
      default:
        return null;
    }
    slot.set(next);
    return result;
  }

  private member(v: V, name: string, env: Env): V {
    if (v === null || v === undefined) return null;
    if (name === "self") return v;
    if (name === "isEditing" && isT(v, "sym") && !v.type) return v.name === "active" || v.name === "transient";
    if (isT(v, "opaque")) return this.opaque(`${v.name}.${name}`, v.view);
    if (isT(v, "type")) return this.staticMember(v.name, name);
    if (isT(v, "host")) {
      const direct = v.get(name);
      if (direct !== undefined) return direct;
    }
    if ((name === "degrees" || name === "radians") && isT(v, "sym") && /^(degrees|radians|zero)$/.test(v.name)) {
      const size = num(v.args?.[0]?.value ?? 0);
      const degrees = v.name === "radians" ? (size * 180) / Math.PI : size;
      return new Dbl(name === "degrees" ? degrees : (degrees * Math.PI) / 180);
    }
    const ext = this.extMember(v, name, "prop");
    if (ext?.p) return this.propValue(ext.p, new Env(this.globals, { value: v, decl: null }));
    if (isT(v, "binding")) {
      if (name === "wrappedValue") return v.get();
      if (name === "projectedValue") return v;
      return {
        t: "binding",
        get: () => this.member(v.get(), name, env),
        set: (x) => {
          const cur = v.get();
          if (isT(cur, "obj")) this.fieldSlotOf(cur, name).set(x);
          else if (isT(cur, "rec")) {
            const next = { t: "rec" as const, type: cur.type, fields: new Map(cur.fields) };
            const decl = this.live(cur.type);
            this.storeField(next, decl, this.findProp(decl, name, false), name, x);
            v.set(next);
          }
        },
      };
    }
    if (isT(v, "sym") && v.name === "self" && env.self && "inst" in env.self) {
      const r = this.selfMember(env.self, name, env);
      if (r !== undefined) return r;
    }
    if (isT(v, "obj") && name.startsWith("$") && this.isPublished(v, name.slice(1))) return this.published(v, name.slice(1));
    if (isT(v, "rec") || isT(v, "obj")) {
      if (v.fields.has(name)) return v.fields.get(name) ?? null;
      const r = this.selfMember({ value: v, decl: this.live(v.type) }, name, env);
      if (r !== undefined) return r;
      if (isT(v, "obj") && isModel(this.live(v.type))) {
        if (name === "id" || name === "persistentModelID") return identifier(v);
        const home = [...this.chosen.values(), ...this.stores.values()].find((s) => s.store.items.includes(v))?.store;
        if (name === "isDeleted") return !home;
        if (name === "hasChanges") return !!home?.before.has(v);
        if (name === "modelContext") return home ? contextOf(() => home, this.data()) : null;
      }
    }
    const owner = isT(v, "sym") && !v.type ? this.enumOf(v.name) : undefined;
    const typed: V = owner && isT(v, "sym") ? { ...v, type: owner } : v;
    if (isT(typed, "sym") && typed.type) {
      const decl = this.types.get(typed.type);
      if (name === "rawValue" && decl) return this.caseRaw(decl, typed.name);
      if (name === "id" && decl && !this.findProp(decl, "id", false)) return typed.name;
      if (decl) {
        const r = this.selfMember({ value: typed, decl }, name, env);
        if (r !== undefined) return r;
      }
    }
    if (isT(v, "views") && name === "body") return v;
    if (isT(v, "sym") && (name === "horizontal" || name === "vertical") && /^(center|leading|trailing|top|bottom|(top|bottom)(Leading|Trailing))$/.test(v.name)) return alignmentPart(v.name, name);
    if (name === "localizedDescription" && (isT(v, "rec") || isT(v, "obj") || isT(v, "sym"))) {
      const kind = isT(v, "sym") ? (v.type ?? owner) : v.type.name;
      const type = kind ? this.types.get(kind) : undefined;
      const own = type && this.findProp(type, "errorDescription") ? this.selfMember({ value: typed, decl: type }, "errorDescription", env) : null;
      return typeof own === "string" ? own : "The operation couldn\u2019t be completed.";
    }
    if (isT(v, "sym") && !v.type && (name === "image" || name === "error") && (v.name === "success" || v.name === "failure" || v.name === "empty")) return (name === "image") === (v.name === "success") && v.name !== "empty" ? (v.args?.[0]?.value ?? null) : null;
    return this.builtinMember(v, name, undefined, [], env);
  }

  private callMember(base: V, name: string, args: EvArg[], trailing: V[], env: Env, target?: Expr): V {
    if (base === null || base === undefined) return null;
    if (isT(base, "type")) return name === "init" ? this.callType(base.name, args, trailing, env) : this.staticCall(base.name, name, args, trailing, env);
    if (name === "init") return null;
    if (name === "evaluate" && isT(base, "closure")) return this.callValue(base, args, trailing);
    if (isT(base, "opaque")) {
      if (base.view) {
        const out = applyMod([this.placeholderNode(base.name)], name, args, trailing, this.ctx());
        if (out) return views(out);
      }
      if ((name === "run" || name === "async") && trailing[0] !== undefined && !base.view) {
        this.plain(() => this.callValue(trailing[0], [], []));
        return null;
      }
      return this.opaque(`${base.name}.${name}`, base.view);
    }
    if (isT(base, "host")) {
      const direct = base.call(name, args, trailing);
      if (direct !== undefined) return direct;
      const drawn = hostNodes(base);
      if (drawn) return this.applyModifier(drawn, base, name, args, trailing, env);
      const ext = this.extMember(base, name, "method", { args, trailing });
      if (ext?.m) return this.callMethod(ext.m, args, trailing, new Env(this.globals, { value: base, decl: null }));
      return null;
    }
    if (!nodesOf(base)) {
      const ext = this.extMember(base, name, "method", { args, trailing });
      if (ext?.m) return this.callMethod(ext.m, args, trailing, new Env(this.globals, { value: base, decl: null }));
    }
    if (isT(base, "sym") && base.name === "self" && env.self && "inst" in env.self) {
      const r = this.selfMember(env.self, name, env);
      if (r !== undefined) return this.callValue(r, args, trailing);
    }
    let nodes = nodesOf(base);
    if (!nodes && (isT(base, "color") || (isT(base, "sym") && !base.type && namedColor(base.name, this.scheme) && !["opacity", "gradient", "mix", "resolve"].includes(name)))) {
      if (!["opacity", "gradient", "mix", "secondary", "resolve"].includes(name)) nodes = this.toNodes(base);
    }
    if (nodes) return this.applyModifier(nodes, base, name, args, trailing, env);
    if (isT(base, "sym") && !base.type) {
      const owner = this.enumOf(base.name);
      if (owner && this.findMethod(this.types.get(owner)!, name)) base = { ...base, type: owner };
    }
    if (isT(base, "rec") || isT(base, "obj") || (isT(base, "sym") && base.type)) {
      const decl = isT(base, "sym") ? this.types.get(base.type!) : this.live(base.type);
      if (decl) {
        const m = this.findMethod(decl, name);
        if (m) {
          const ref = { value: base, decl };
          const result = this.callMethod(this.sibling(decl, m, args, trailing), args, trailing, new Env(this.globals, ref));
          if (ref.value !== base && target) {
            try {
              this.lvalue(target, env).set(ref.value);
            } catch (err) {
              if (!(err instanceof Fault) || err instanceof Abort) throw err;
            }
          }
          return result;
        }
        if (decl.kind !== "enum" || !isT(base, "sym")) {
          const f = (isT(base, "rec") || isT(base, "obj")) && base.fields.get(name);
          if (f && (isT(f, "closure") || isT(f, "fn"))) return this.callValue(f, args, trailing);
        }
      }
    }
    if (isT(base, "fn") || isT(base, "closure")) {
      if (name === "callAsFunction") return this.callValue(base, args, trailing);
      return this.callValue(this.member(base, name, env), args, trailing);
    }
    if (name === "asyncAfter" && isT(base, "sym")) {
      const body = trailing[0] ?? arg(args, "execute");
      if (body !== undefined) this.afterwards(Math.max(0, num(arg(args, "deadline") ?? 0) * 1000), body);
      return null;
    }
    if ((name === "async" || name === "sync") && trailing[0] !== undefined && isT(base, "sym")) {
      this.plain(() => this.callValue(trailing[0], [], []));
      return null;
    }
    return this.builtinMember(base, name, args, trailing, env);
  }

  private applyModifier(nodes: ViewNode[], base: V, name: string, args: EvArg[], trailing: V[], env: Env): V {
    switch (name) {
      case "modifier": {
        const m = args[0]?.value ?? null;
        if (isT(m, "rec") || isT(m, "obj")) {
          const decl = this.live(m.type);
          const method = this.findMethod(decl, "body");
          if (method) return this.callMethod(method, [{ label: "content", value: views(nodes) }], [], new Env(this.globals, { value: m, decl }));
        }
        return views(nodes);
      }
      case "layoutValue": {
        const key = arg(args, "key") ?? null;
        return views(isT(key, "type") ? withLayoutValue(nodes, key.name, arg(args, "value") ?? null) : nodes);
      }
      case "onAppear":
        this.effect("appear", trailing[0] ?? arg(args, "perform") ?? arg(args, null));
        return views(nodes);
      case "task":
        this.longTask(trailing[0] ?? arg(args, null), arg(args, "id"));
        return views(nodes);
      case "onReceive":
        this.receive(args, trailing);
        return views(nodes);
      case "onMapCameraChange": {
        const fn = trailing[0] ?? arg(args, "perform");
        return views(fn === undefined ? nodes : cameraChanged(nodes, fn, this.nativeHost()));
      }
      case "mapStyle": {
        const style = args[0]?.value ?? null;
        return views(nodes.map((n) => (n.type === "Map" ? { ...n, props: { ...n.props, style: isT(style, "sym") ? style.name : "standard" } } : n)));
      }
      case "photosPicker":
        return views(photosModifier(nodes, args, this.nativeHost()));
      case "width":
        if (nodes[0]?.type === "TableColumn") {
          const only = arg(args, null);
          const px = (v: V | undefined) => (v === undefined || v === null ? undefined : num(v));
          return views(nodes.map((n) => ({ ...n, props: { ...n.props, width: px(only), min: px(arg(args, "min")), max: px(arg(args, "max")) } })));
        }
        break;
      case "onDisappear":
        this.leaving(trailing[0] ?? arg(args, "perform") ?? arg(args, null));
        return views(nodes);
      case "navigationDestination":
        this.navigationDestination(args, trailing);
        return views(nodes);
      case "onChange":
        this.watch(args, trailing);
        return views(nodes);
      case "phaseAnimator":
      case "keyframeAnimator":
        return views(this.animated(name, args, trailing, nodes));
      case "modelContainer":
        this.useContainer(args, trailing);
        return views(nodes);
      case "modelContext": {
        const given = arg(args, null);
        if (given !== undefined && isT(given, "host") && given.kind === "ModelContext") this.useContainer([{ label: null, value: given.get("container") ?? null }], []);
        return views(nodes);
      }
      case "environment":
      case "environmentObject": {
        const first = arg(args, null);
        if (first !== undefined && isT(first, "keypath")) {
          const value = arg(args, null, 1);
          if (first.path.includes("modelContext") && value !== undefined) return this.applyModifier(nodes, base, "modelContext", [{ label: null, value }], [], env);
          if (first.path.includes("editMode") && value !== undefined) this.bindEditing(value);
          if (first.path.includes("colorScheme") && value !== undefined) return this.applyModifier(nodes, base, "preferredColorScheme", [{ label: null, value }], [], env);
          return views(nodes);
        }
        if (first !== undefined) this.inject(first);
        return views(nodes);
      }
      case "buttonStyle": {
        const style = args[0]?.value ?? null;
        if (isT(style, "rec") || isT(style, "obj")) {
          const decl = this.live(style.type);
          const make = this.findMethod(decl, "makeBody");
          if (make) return views(nodes.map((n) => this.styleButtons(n, style, decl, make)));
        }
        break;
      }
    }
    const kindOf = nodes.length === 1 ? this.exts.get(nodes[0].type)?.flatMap((e) => e.methods.filter((m) => m.name === name && !m.isStatic)) : undefined;
    const own = kindOf?.length ? [...kindOf, ...(this.viewMethods.get(name) ?? [])] : this.viewMethods.get(name);
    const ext = own && this.choose(own, args, trailing);
    const userFirst = ext && name !== "padding" && name !== "frame" && name !== "font" && name !== "background" && name !== "foregroundStyle";
    if (userFirst && ext) return this.callMethod(ext, args, trailing, new Env(this.globals, { value: views(nodes), decl: null }));
    if (name === "previewContext") {
      const family = symName(args[0]?.value ?? null, "systemSmall");
      this.askedFamily ??= family;
      return views([widgetBoard([{ box: widgetBox(nodes, family, this.size.width, false), name: "" }])]);
    }
    const out = applyMod(nodes, name, args, trailing, this.ctx());
    if (out) return views(out);
    if (own) return this.callMethod(ext ?? own[0], args, trailing, new Env(this.globals, { value: views(nodes), decl: null }));
    const shapeExt = this.shapeMethods.get(name);
    if (shapeExt) return this.callMethod(this.overload(shapeExt, args, trailing), args, trailing, new Env(this.globals, { value: views(nodes), decl: null }));
    if (name === "path" && nodes.length === 1) {
      const made = builtinShapePath(nodes[0].type, [{ label: "cornerRadius", value: new Dbl(Number(nodes[0].props.radius ?? 8)) }], arg(args, "in"));
      if (made) return made;
    }
    this.note(`.${name}()`);
    return views(nodes);
  }

  private staticMember(typeName: string, name: string): V {
    if (name === "init" || name === "self") return { t: "type", name: typeName };
    if (typeName === "Bundle" && (name === "main" || name === "module")) return this.mainBundle();
    if (typeName === "URLSession" && name === "shared") return this.session();
    if (typeName === "UserDefaults" && name === "standard") return this.defaults();
    if (typeName === "Task" && name === "isCancelled") return false;
    if (!this.types.has(typeName) && !BUILTIN_TYPES.has(typeName) && !this.exts.has(typeName) && !isViewName(typeName)) return this.opaque(`${typeName}.${name}`);
    const user = this.types.get(typeName);
    if (user) {
      this.touch(user.file);
      if (user.kind === "enum" && user.cases.some((c) => c.name === name)) return { t: "sym", name, type: typeName };
      if (name === "allCases" && user.kind === "enum") return user.cases.map((c) => ({ t: "sym" as const, name: c.name, type: typeName }));
      const self: SelfRef = { value: { t: "type", name: typeName }, decl: user };
      const p = this.findProp(user, name, true);
      if (p) return p.getter ? this.propValue(p, new Env(this.globals, self)) : this.cached(`${typeName}.${name}`, p.file, `${typeName}.${name}`, () => this.propValue(p, new Env(this.globals, self)));
      const m = this.findMethod(user, name, true);
      if (m) return { t: "fn", name, call: (args, trailing) => this.callMethod(this.sibling(user, m, args, trailing), args, trailing, new Env(this.globals, self)) };
      const nested = this.inner.get(`${user.short ?? user.name}.${name}`) ?? this.types.get(name);
      if (nested) return { t: "type", name: nested.name };
    }
    const exts = this.exts.get(typeName);
    const extProp = exts?.flatMap((x) => x.props).find((p) => p.name === name && p.isStatic);
    if (extProp) {
      const self: SelfRef = { value: { t: "type", name: typeName }, decl: null };
      return extProp.getter ? this.propValue(extProp, new Env(this.globals, self)) : this.cached(`${typeName}.${name}`, extProp.file, `${typeName}.${name}`, () => this.propValue(extProp, new Env(this.globals, self)));
    }
    const extMethods = user ? [] : (exts?.flatMap((x) => x.methods).filter((m) => m.name === name && m.isStatic) ?? []);
    if (extMethods.length) return { t: "fn", name, call: (args, trailing) => this.callMethod(this.overload(extMethods, args, trailing), args, trailing, new Env(this.globals, { value: { t: "type", name: typeName }, decl: null })) };
    switch (typeName) {
      case "Color":
      case "UIColor":
      case "NSColor": {
        const c = namedColor(name, this.scheme);
        if (c) return { t: "color", spec: c };
        break;
      }
      case "Font":
        if (toFont({ t: "sym", name })) return { t: "font", spec: toFont({ t: "sym", name })! };
        break;
      case "Double":
      case "CGFloat":
      case "Float":
        if (name === "pi") return new Dbl(Math.PI);
        if (name === "infinity" || name === "greatestFiniteMagnitude") return new Dbl(Infinity);
        if (name === "zero" || name === "leastNonzeroMagnitude" || name === "leastNormalMagnitude") return new Dbl(0);
        if (name === "nan") return new Dbl(NaN);
        break;
      case "Int":
        if (name === "max") return Number.MAX_SAFE_INTEGER;
        if (name === "min") return Number.MIN_SAFE_INTEGER;
        if (name === "zero") return 0;
        break;
      case "Date":
        if (name === "now") return { t: "date", ms: Date.now() };
        if (name === "distantPast") return { t: "date", ms: Date.UTC(1, 0, 1) };
        if (name === "distantFuture") return { t: "date", ms: Date.UTC(4001, 0, 1) };
        break;
      case "CGPoint":
        if (name === "zero") return point(0, 0);
        break;
      case "CGSize":
        if (name === "zero") return size(0, 0);
        break;
      case "CGRect":
        if (name === "zero") return rect(0, 0, 0, 0);
        break;
      case "UIScreen":
        if (name === "main") return { t: "tuple", items: [rect(0, 0, this.size.width, this.size.height), new Dbl(3)], labels: ["bounds", "scale"] };
        break;
      case "ProcessInfo":
        if (name === "processInfo")
          return {
            t: "tuple",
            items: [{ t: "tuple", items: [26, 0, 0], labels: ["majorVersion", "minorVersion", "patchVersion"] }, "Version 26.0 (Build 23A341)", 6, 6, 8589934592, false, { t: "sym", name: "nominal" }, new Dbl(86400), "App", "iPhone", false, false],
            labels: ["operatingSystemVersion", "operatingSystemVersionString", "processorCount", "activeProcessorCount", "physicalMemory", "isLowPowerModeEnabled", "thermalState", "systemUptime", "processName", "hostName", "isiOSAppOnMac", "isMacCatalystApp"],
          };
        break;
      case "UIDevice":
        if (name === "current")
          return {
            t: "tuple",
            items: ["iPhone", "iPhone", "iPhone", "iOS", "26.0", new Dbl(0.82), { t: "sym", name: "unplugged" }, true, { t: "sym", name: "phone" }, { t: "sym", name: "portrait" }, false],
            labels: ["name", "model", "localizedModel", "systemName", "systemVersion", "batteryLevel", "batteryState", "isBatteryMonitoringEnabled", "userInterfaceIdiom", "orientation", "isProximityMonitoringEnabled"],
          };
        break;
    }
    return { t: "sym", name, type: BUILTIN_TYPES.has(typeName) ? undefined : typeName };
  }

  private staticCall(typeName: string, name: string, args: EvArg[], trailing: V[], env: Env): V {
    const member = this.staticMember(typeName, name);
    if (isT(member, "fn")) return member.call(args, trailing);
    if (isT(member, "type")) return this.callType(member.name, args, trailing, env);
    const first = arg(args, null);
    const range = arg(args, "in");
    switch (`${typeName}.${name}`) {
      case "Int.random":
        return range !== undefined && isT(range, "range") ? range.lo + Math.floor(random() * (rangeEnd(range) - range.lo)) : 0;
      case "Double.random":
      case "CGFloat.random":
      case "Float.random": {
        const r = range as V;
        if (isT(r, "range")) return new Dbl(r.lo + random() * (r.hi - r.lo));
        return new Dbl(random());
      }
      case "Bool.random":
        return random() < 0.5;
      case "Font.system":
      case "Font.custom":
        return { t: "font", spec: fontCall(name, args) };
      case "Binding.constant":
        return { t: "binding", get: () => first ?? null, set: () => {} };
      case "Color.init":
        return { t: "color", spec: makeColor("", args, this.scheme) ?? { name: "gray" } };
      case "Task.detached":
        return trailing[0] !== undefined ? this.task(trailing[0]) : null;
      case "Task.sleep": {
        const nano = arg(args, "nanoseconds");
        return this.sleep(nano !== undefined ? num(nano) / 1e6 : millis(arg(args, "for") ?? first));
      }
      case "Timer.publish":
        return this.timer(args);
      case "Timer.scheduledTimer": {
        const fn = trailing[0] ?? arg(args, "block");
        if (fn === undefined || this.tasks.frozen()) return null;
        const again = arg(args, "repeats") === true;
        const handle: V = { t: "host", kind: "ScheduledTimer", get: (inner) => (inner === "isValid" ? true : undefined), call: (inner) => (inner === "invalidate" ? (made.stop(), null) : inner === "fire" ? this.callValue(fn, [{ label: null, value: handle }], []) : undefined) };
        const made = this.ticker(num(arg(args, "withTimeInterval") ?? 1) * 1000, fn, !again, handle);
        return handle;
      }
      case "JSONSerialization.jsonObject": {
        const blob = blobOf(arg(args, "with") ?? null);
        if (!blob) return null;
        try {
          return plainValue(JSON.parse(blobText(blob)) as Json);
        } catch {
          throw new Thrown(errorValue("NSError", "propertyListReadCorrupt", "The data is not valid JSON."));
        }
      }
      case "Task.yield":
      case "Task.checkCancellation":
        return null;
    }
    if (isT(member, "sym")) return { ...member, args };
    if (isT(member, "color") && name !== "init") return this.builtinMember(member, name, args, trailing, env);
    return null;
  }

  private subscript(base: V, args: EvArg[]): V {
    const idx = args[0]?.value ?? null;
    if (args[0]?.label && !(isT(base, "dict") && args[0].label === "default") && !isT(base, "rec") && !isT(base, "obj")) {
      const ext = this.extMember(base, "subscript", "method", { args, trailing: [] });
      if (ext?.m) return this.callMethod(ext.m, args, [], new Env(this.globals, { value: base, decl: null }));
    }
    if (Array.isArray(base)) {
      if (isT(idx, "range")) return base.slice(Math.max(0, idx.lo), rangeEnd(idx));
      const i = num(idx);
      if (i < 0 || i >= base.length) throw new Fault("Index out of range");
      return base[i];
    }
    if (typeof base === "string") return isT(idx, "range") ? base.slice(Math.max(0, idx.lo), rangeEnd(idx)) : (base[num(idx)] ?? null);
    if (isT(base, "opaque")) return this.opaque(`${base.name}[]`);
    if (isT(base, "host") && /^(LayoutSubview|ViewDimensions)$/.test(base.kind)) return base.call("subscript", args, []) ?? null;
    if (isT(base, "dict")) {
      const hit = base.m.get(keyOf(idx));
      return hit ? hit[1] : (arg(args, "default") ?? null);
    }
    if (isT(base, "tuple")) return base.items[num(idx)] ?? null;
    if (isT(base, "rec") || isT(base, "obj")) {
      const decl = this.live(base.type);
      const m = this.findMethod(decl, "subscript");
      if (m) return this.callMethod(this.sibling(decl, m, args, []), args, [], new Env(this.globals, { value: base, decl }));
      return null;
    }
    if (isT(base, "binding")) {
      return {
        t: "binding",
        get: () => {
          const cur = base.get();
          if (Array.isArray(cur)) return cur[num(idx)] ?? null;
          return this.subscript(cur, args);
        },
        set: (x) => {
          const cur = base.get();
          if (Array.isArray(cur)) {
            const next = cur.slice();
            next[num(idx)] = x;
            base.set(next);
          } else if (isT(cur, "dict")) {
            const m = new Map(cur.m);
            if (x === null) m.delete(keyOf(idx));
            else m.set(keyOf(idx), [idx, x]);
            base.set({ t: "dict", m });
          }
        },
      };
    }
    return null;
  }

  private binop(op: string, a: V, b: V): V {
    switch (op) {
      case "==":
        return equals(a, b);
      case "!=":
        return !equals(a, b);
      case "===":
        return isT(a, "obj") && isT(b, "obj") ? a.uid === b.uid : a === b;
      case "!==":
        return !(isT(a, "obj") && isT(b, "obj") ? a.uid === b.uid : a === b);
      case "<":
        return compare(a, b) < 0;
      case ">":
        return compare(a, b) > 0;
      case "<=":
        return compare(a, b) <= 0;
      case ">=":
        return compare(a, b) >= 0;
      case "..<":
        return { t: "range", lo: num(a), hi: num(b) };
      case "...":
        return { t: "range", lo: num(a), hi: num(b), closed: true };
    }
    if (isT(a, "date")) {
      if (isT(b, "date")) {
        if (op === "-") return new Dbl((a.ms - b.ms) / 1000);
      } else if (isNum(b) && (op === "+" || op === "-")) return { t: "date", ms: a.ms + (op === "+" ? 1 : -1) * num(b) * 1000 };
    }
    if (op === "+") {
      if (typeof a === "string" || typeof b === "string") return describe(a) + describe(b);
      if (Array.isArray(a) && Array.isArray(b)) return [...a, ...b];
      const na = nodesOf(a);
      const nb = nodesOf(b);
      if (na && nb && na.length === 1 && nb.length === 1 && na[0].type === "Text" && nb[0].type === "Text") {
        return views([{ ...na[0], props: { text: `${na[0].props.text ?? ""}${nb[0].props.text ?? ""}` } }]);
      }
    }
    const dbl = a instanceof Dbl || b instanceof Dbl;
    const x = num(a);
    const y = num(b);
    const wrap = (r: number) => (dbl ? new Dbl(r) : r);
    switch (op) {
      case "+":
      case "&+":
        return wrap(x + y);
      case "-":
      case "&-":
        return wrap(x - y);
      case "*":
      case "&*":
        return wrap(x * y);
      case "/":
        if (!dbl) {
          if (y === 0) {
            this.note("?division by zero");
            return 0;
          }
          return Math.trunc(x / y);
        }
        return new Dbl(y === 0 ? 0 : x / y);
      case "%":
        if (y === 0) return wrap(0);
        return wrap(x % y);
      case "&":
        return x & y;
      case "|":
        return x | y;
      case "^":
        return x ^ y;
      case "<<":
        return x << y;
      case ">>":
        return x >> y;
    }
    throw new Fault(`Operator '${op}' is not supported`);
  }

  private builtinFunction(name: string): V | undefined {
    const hit = this.builtins.get(name);
    if (hit !== undefined) return hit ?? undefined;
    const made = this.makeBuiltin(name);
    this.builtins.set(name, made ?? null);
    return made;
  }

  private makeBuiltin(name: string): V | undefined {
    const f = MATH1[name];
    if (f) {
      return {
        t: "fn",
        name,
        call: (args) => {
          const v = args[0]?.value ?? 0;
          const r = f(num(v));
          return v instanceof Dbl || !Number.isInteger(r) ? new Dbl(r) : r;
        },
      };
    }
    switch (name) {
      case "min":
      case "max":
        return {
          t: "fn",
          name,
          call: (args) => {
            const vals = args.length === 1 ? sequence(args[0].value) : args.map((a) => a.value);
            if (!vals.length) return null;
            return vals.reduce((m, x) => ((name === "min" ? compare(x, m) < 0 : compare(x, m) > 0) ? x : m));
          },
        };
      case "pow":
        return { t: "fn", name, call: (args) => new Dbl(Math.pow(num(args[0]?.value ?? 0), num(args[1]?.value ?? 0))) };
      case "atan2":
        return { t: "fn", name, call: (args) => new Dbl(Math.atan2(num(args[0]?.value ?? 0), num(args[1]?.value ?? 0))) };
      case "hypot":
        return { t: "fn", name, call: (args) => new Dbl(Math.hypot(num(args[0]?.value ?? 0), num(args[1]?.value ?? 0))) };
      case "fmod":
        return { t: "fn", name, call: (args) => new Dbl(num(args[0]?.value ?? 0) % (num(args[1]?.value ?? 1) || 1)) };
      case "NSLocalizedString":
        return { t: "fn", name, call: (args) => describe(args[0]?.value ?? "") };
      case "CACurrentMediaTime":
        return { t: "fn", name, call: () => new Dbl(Date.now() / 1000) };
      case "__cast":
        return { t: "fn", name, call: (args) => this.cast(args[0]?.value ?? null, describe(args[1]?.value ?? "")) };
      case "print":
      case "debugPrint":
      case "dump":
      case "assert":
      case "assertionFailure":
      case "precondition":
        return { t: "fn", name, call: () => null };
      case "fatalError":
        return {
          t: "fn",
          name,
          call: (args) => {
            throw new Fault(describe(args[0]?.value ?? "fatalError"));
          },
        };
      case "withAnimation":
      case "withTransaction":
        return {
          t: "fn",
          name,
          call: (args, trailing) => {
            const body = trailing[0] ?? args[args.length - 1]?.value ?? null;
            if (name === "withAnimation") {
              const spec = trailing.length ? args[0]?.value : args.length > 1 ? args[0]?.value : undefined;
              const curve = animCurve(spec);
              if (curve) this.pendingAnimation = curve;
            }
            return this.callValue(body, [], []);
          },
        };
      case "zip":
        return {
          t: "fn",
          name,
          call: (args) => {
            const a = sequence(args[0]?.value ?? null);
            const b = sequence(args[1]?.value ?? null);
            return a.slice(0, b.length).map((x, i) => ({ t: "tuple" as const, items: [x, b[i]], labels: [null, null] }));
          },
        };
      case "stride":
        return {
          t: "fn",
          name,
          call: (args) => {
            const from = num(arg(args, "from") ?? 0);
            const by = num(arg(args, "by") ?? 1) || 1;
            const through = arg(args, "through");
            const to = through !== undefined ? num(through) : num(arg(args, "to") ?? 0);
            const dbl = [arg(args, "from"), arg(args, "by"), arg(args, "to"), through].some((x) => x instanceof Dbl);
            const out: V[] = [];
            for (let x = from; by > 0 ? (through !== undefined ? x <= to : x < to) : through !== undefined ? x >= to : x > to; x += by) {
              out.push(dbl ? new Dbl(x) : x);
              if (out.length > 2000) break;
            }
            return out;
          },
        };
      case "type":
        return { t: "fn", name, call: (args) => (isT(args[0]?.value ?? null, "rec") ? { t: "type", name: (args[0].value as { type: TypeDecl }).type.name } : null) };
      case "__is":
        return {
          t: "fn",
          name,
          call: (args) => {
            const v = args[0]?.value ?? null;
            const t = describe(args[1]?.value ?? "");
            if (isT(v, "rec") || isT(v, "obj")) return v.type.name === t || this.conforms(this.live(v.type), t) || this.related(this.live(v.type)).some((d) => d.name === t);
            if (isT(v, "sym") && v.type) return v.type === t;
            if (t === "String") return typeof v === "string";
            if (t === "Int") return typeof v === "number";
            if (t === "Double") return v instanceof Dbl;
            if (t === "Bool") return typeof v === "boolean";
            return v !== null;
          },
        };
    }
    return undefined;
  }

  private builtinCall(name: string, args: EvArg[], trailing: V[], env: Env): V | undefined {
    const first = arg(args, null);
    switch (name) {
      case "Color":
        return { t: "color", spec: makeColor("", args, this.scheme) ?? { name: "gray" } };
      case "UIColor":
      case "NSColor":
        return { t: "color", spec: makeColor("", args, this.scheme) ?? { name: "gray" } };
      case "Font":
        return { t: "font", spec: {} };
      case "Double":
      case "CGFloat":
      case "Float":
      case "TimeInterval": {
        if (typeof first === "string") {
          const n = Number(first);
          return Number.isFinite(n) ? new Dbl(n) : null;
        }
        return new Dbl(num(first ?? 0));
      }
      case "Int":
      case "Int64":
      case "Int32":
      case "UInt": {
        if (typeof first === "string") {
          const n = Number(first);
          return Number.isInteger(n) ? n : null;
        }
        return Math.trunc(num(first ?? 0));
      }
      case "Data": {
        const url = arg(args, "contentsOf");
        if (url !== undefined) return dataValue(this.contents(url));
        const coded = arg(args, "base64Encoded");
        if (coded !== undefined) {
          try {
            return dataValue({ bytes: bytesOf(describe(coded)) });
          } catch {
            return null;
          }
        }
        if (Array.isArray(first)) return dataValue(first.every((x) => isNum(x)) ? { bytes: Uint8Array.from(first.map(num)) } : { text: first.map((x) => describe(x)).join("") });
        return dataValue(blobOf(first ?? null) ?? { text: typeof first === "string" ? first : "" });
      }
      case "KeyPathComparator":
      case "SortDescriptor":
        return comparator(first ?? null, arg(args, "order"));
      case "UIImage":
        return this.uiImage(args);
      case "__photo":
        return typeof first === "string" ? this.photo(first, typeNameOf(arg(args, null, 1) ?? null)) : null;
      case "JSONDecoder":
      case "JSONEncoder":
        return this.coder(name === "JSONEncoder");
      case "URLSession":
        return this.session();
      case "URLComponents":
        return this.urlParts(this.urlText(arg(args, "string") ?? arg(args, "url") ?? ""));
      case "URLError":
      case "CancellationError":
        return errorValue(name, isT(first ?? null, "sym") ? (first as { name: string }).name : "cancelled");
      case "NSError": {
        const info = arg(args, "userInfo") ?? null;
        const own = isT(info, "dict") ? [...info.m.values()].find(([k]) => /Description/.test(describe(k)))?.[1] : undefined;
        const made = errorValue("NSError", describe(arg(args, "domain") ?? "")) as Extract<V, { t: "host" }>;
        return typeof own === "string" ? { ...made, get: (n) => (n === "localizedDescription" ? own : made.get(n)) } : made;
      }
      case "withTaskGroup":
      case "withThrowingTaskGroup":
      case "withDiscardingTaskGroup":
        return this.group(trailing[0] ?? arg(args, "body") ?? null);
      case "String": {
        const raw = arg(args, "data") ?? arg(args, "decoding") ?? arg(args, "bytes");
        if (raw !== undefined) {
          const blob = blobOf(raw);
          return blob ? blobText(blob) : null;
        }
        const file = arg(args, "contentsOf") ?? arg(args, "contentsOfFile");
        if (file !== undefined) return blobText(this.contents(file));
        const localized = arg(args, "localized");
        if (localized !== undefined) return describe(localized);
        const fmt = arg(args, "format");
        if (fmt !== undefined) return sprintf(describe(fmt), args.filter((a) => a.label === null).map((a) => a.value));
        const rep = arg(args, "repeating");
        if (rep !== undefined) return describe(rep).repeat(num(arg(args, "count") ?? 0));
        const d = arg(args, "describing") ?? first;
        if (isT(d ?? null, "range")) return describe(d ?? null);
        return d === undefined ? "" : Array.isArray(d) ? d.map((x) => describe(x)).join("") : describe(d);
      }
      case "Bool":
        return typeof first === "string" ? (first === "true" ? true : first === "false" ? false : null) : truthy(first ?? false);
      case "Array":
      case "Set":
      case "ContiguousArray": {
        const rep = arg(args, "repeating");
        if (rep !== undefined) return Array.from({ length: Math.min(2000, num(arg(args, "count") ?? 0)) }, () => copyValue(rep));
        const seq = sequence(first ?? null);
        if (name === "Set") {
          const seen = new Set<string>();
          return seq.filter((x) => (seen.has(keyOf(x)) ? false : (seen.add(keyOf(x)), true)));
        }
        return seq;
      }
      case "Dictionary": {
        const m = new Map<string, [V, V]>();
        const grouping = arg(args, "grouping");
        const by = arg(args, "by") ?? trailing[0];
        if (grouping !== undefined) {
          for (const x of sequence(grouping)) {
            const k = this.keyPathOr(by, x);
            const slot = m.get(keyOf(k));
            if (slot) (slot[1] as V[]).push(x);
            else m.set(keyOf(k), [k, [x]]);
          }
          return { t: "dict", m };
        }
        for (const pair of sequence(arg(args, "uniqueKeysWithValues") ?? first ?? null)) {
          if (isT(pair, "tuple")) m.set(keyOf(pair.items[0]), [pair.items[0], pair.items[1] ?? null]);
        }
        return { t: "dict", m };
      }
      case "State":
      case "StateObject":
      case "ObservedObject":
      case "Published":
      case "AppStorage":
      case "SceneStorage":
      case "Bindable":
      case "FocusState":
      case "GestureState":
      case "AnyShapeStyle":
      case "AnyTransition":
        return arg(args, "initialValue") ?? arg(args, "wrappedValue") ?? first ?? null;
      case "Path": {
        const fn = trailing[0];
        if (fn !== undefined) {
          const made = makePath();
          this.plain(() => this.callValue(fn, [{ label: null, value: made }], []));
          return made;
        }
        return pathFrom(args) ?? makePath();
      }
      case "DateComponents":
        return { t: "tuple", items: args.map((a) => a.value), labels: args.map((a) => a.label) };
      case "IndexSet": {
        const range = arg(args, "integersIn");
        if (range !== undefined) return sequence(range);
        return first === undefined ? [] : Array.isArray(first) ? first : [first];
      }
      case "NavigationPath":
        return [];
      case "Measurement":
        return { t: "tuple", items: [arg(args, "value") ?? new Dbl(0), arg(args, "unit") ?? null], labels: ["value", "unit"] };
      case "UnitPoint":
        return point(num(arg(args, "x") ?? 0), num(arg(args, "y") ?? 0));
      case "CGVector":
        return { t: "tuple", items: [arg(args, "dx") ?? new Dbl(0), arg(args, "dy") ?? new Dbl(0)], labels: ["dx", "dy"] };
      case "Calendar":
        return { t: "sym", name: "current" };
      case "UUID":
        if (this.deadline !== Infinity && !this.rendering) return `${(++this.minted).toString(16).padStart(8, "0")}-0000-4000-9000-000000000000`;
        return `${Math.floor(random() * 0xffffffff).toString(16).padStart(8, "0")}-0000-4000-8000-${Math.floor(random() * 0xffffffffffff).toString(16).padStart(12, "0")}`;
      case "Date": {
        const epoch = arg(args, "timeIntervalSince1970");
        if (epoch !== undefined) return { t: "date", ms: num(epoch) * 1000 };
        const reference = arg(args, "timeIntervalSinceReferenceDate");
        if (reference !== undefined) return { t: "date", ms: (num(reference) + 978307200) * 1000 };
        const interval = arg(args, "timeInterval");
        const base = arg(args, "since");
        if (interval !== undefined && base !== undefined && isT(base, "date")) return { t: "date", ms: base.ms + num(interval) * 1000 };
        const since = arg(args, "timeIntervalSinceNow");
        return { t: "date", ms: Date.now() + (since !== undefined ? num(since) * 1000 : 0) };
      }
      case "URL": {
        const relative = arg(args, "relativeTo");
        const text = arg(args, "string") ?? arg(args, "fileURLWithPath") ?? arg(args, "filePath") ?? first ?? null;
        if (typeof text !== "string") return text;
        if (relative !== undefined && relative !== null && !/^[a-z][\w+.-]*:/i.test(text)) return `${describe(relative).replace(/\/$/, "")}/${text.replace(/^\//, "")}`;
        return text === "" ? null : text;
      }
      case "GridItem":
        return { t: "sym", name: "GridItem", args };
      case "EdgeInsets":
        return {
          t: "tuple",
          items: ["top", "leading", "bottom", "trailing"].map((l) => arg(args, l) ?? new Dbl(0)),
          labels: ["top", "leading", "bottom", "trailing"],
        };
      case "CGSize":
        return size(num(arg(args, "width") ?? first ?? 0), num(arg(args, "height") ?? arg(args, null, 1) ?? 0));
      case "CGPoint":
        return point(num(arg(args, "x") ?? first ?? 0), num(arg(args, "y") ?? arg(args, null, 1) ?? 0));
      case "CGRect":
        return makeRect(args);
      case "Angle":
        return { t: "sym", name: arg(args, "radians") !== undefined ? "radians" : "degrees", args: [{ label: null, value: arg(args, "degrees") ?? arg(args, "radians") ?? 0 }] };
      case "Binding": {
        const get = arg(args, "get");
        const set = arg(args, "set");
        return {
          t: "binding",
          get: () => (get !== undefined ? this.callValue(get, [], []) : null),
          set: (v) => void (set !== undefined ? this.callValue(set, [{ label: null, value: v }], []) : null),
        };
      }
      case "LocalizedStringKey":
      case "AttributedString":
      case "Text.init":
        return describe(first ?? "");
      case "Task":
        return trailing[0] !== undefined ? this.task(trailing[0]) : null;
      case "Timer":
      case "swap": {
        const [a, b] = args.map((x) => x.slot);
        if (a && b) {
          const kept = a.get();
          a.set(b.get());
          b.set(kept);
        }
        return null;
      }
      case "DispatchQueue":
        return null;
      case "OSAllocatedUnfairLock":
      case "Mutex":
      case "NSLock":
      case "NSRecursiveLock":
        return this.lock(arg(args, "initialState") ?? arg(args, "uncheckedState") ?? first ?? null);
      case "PassthroughSubject":
        return subject(undefined, this.combineHost);
      case "CurrentValueSubject":
        return subject(first ?? null, this.combineHost);
      case "Just":
        return publisher((emit, end) => (emit(first ?? null), end(null), () => undefined), this.combineHost);
      case "Empty":
        return publisher((_emit, end) => (end(null), () => undefined), this.combineHost);
      case "ModifiedContent": {
        const inside = arg(args, "content");
        const change = arg(args, "modifier");
        return inside === undefined || change === undefined ? null : this.callMember(views(this.toNodes(inside)), "modifier", [{ label: null, value: change }], [], env);
      }
      case "Gradient":
        return { t: "sym", name: "gradient", args };
      case "StrokeStyle":
        return strokeStyle(args);
      case "TimelineView": {
        const plan = first ?? null;
        const name2 = isT(plan, "sym") ? plan.name : "";
        const every = isT(plan, "sym") ? plan.args?.find((a) => a.label === "by" || a.label === "minimumInterval")?.value : undefined;
        this.frameIn = Math.min(this.frameIn, name2 === "everyMinute" ? 60000 - (Date.now() % 60000) : every !== undefined && every !== null ? Math.max(33, num(every) * 1000) : name2 === "animation" ? 33 : 1000);
        return views(this.build(trailing[0] ?? arg(args, "content"), [{ t: "tuple", items: [{ t: "date", ms: Date.now() }, { t: "sym", name: "live" }], labels: ["date", "cadence"] }]));
      }
      case "TimelineViewStill":
        return views(this.build(trailing[0], [{ t: "tuple", items: [{ t: "date", ms: Date.now() }], labels: ["date"] }]));
      case "Animation":
        return null;
    }
    void trailing;
    void env;
    return undefined;
  }

  private builtinMember(v: V, name: string, args: EvArg[] | undefined, trailing: V[], env: Env): V {
    const call = args !== undefined;
    const a = args ?? [];
    const first = arg(a, null);
    const fnArg = trailing[0] ?? first ?? arg(a, "by") ?? arg(a, "where");
    const apply = (fn: V | undefined, ...xs: V[]) => (xs.length === 1 ? this.keyPathOr(fn, xs[0]) : this.plain(() => this.callValue(fn ?? null, xs.map((value) => ({ label: null, value })), [])));
    if (isT(v, "tuple")) {
      const geo = rectMember(v, name, args);
      if (geo !== undefined) return geo;
      if (name === "formatted" && v.labels[0] === "value" && v.labels[1] === "unit") return `${this.formatNumber(v.items[0], undefined)} ${isT(v.items[1], "sym") ? v.items[1].name : ""}`.trim();
    }
    if (call && (name === "map" || name === "flatMap") && !Array.isArray(v) && typeof v !== "string" && !isT(v, "range") && !isT(v, "dict") && !isT(v, "binding") && !isT(v, "views")) return this.keyPathOr(fnArg, v);
    if (isT(v, "color")) {
      if (name === "resolve" && call) return this.resolvedColor(v.spec);
      if (name === "opacity") return { t: "color", spec: withOpacity(v.spec, num(first ?? 1)) };
      if (name === "gradient" || name === "mix" || name === "secondary" || name === "shadow") return v;
      return this.applyModifier(this.toNodes(v), v, name, a, trailing, env);
    }
    if (isT(v, "font")) return call ? { t: "font", spec: fontMethod(v.spec, name, a) } : v;
    if (isT(v, "sym")) {
      const font = toFont(v);
      if (font && call) return { t: "font", spec: fontMethod(font, name, a) };
      if (font && !call && name === "bold") return { t: "font", spec: fontMethod(font, "bold", []) };
      const color = toColor(v, this.scheme);
      if (color) {
        if (name === "opacity") return { t: "color", spec: withOpacity(color, num(first ?? 1)) };
        if (name === "gradient" || name === "mix") return { t: "color", spec: color };
      }
      if (call && !v.type) {
        const special = this.symCall(v, name, a);
        if (special !== undefined) return special;
      }
      if (name === "rawValue" || name === "description") return v.name;
      if (name === "uuidString") return v.name;
      if (call) return { t: "sym", name: v.name, args: [...(v.args ?? []), { label: name, value: { t: "sym", name, args: a } }] };
      return { t: "sym", name: `${v.name}.${name}`, args: v.args };
    }
    if (typeof v === "string") {
      switch (name) {
        case "count":
          return [...v].length;
        case "isEmpty":
          return v.length === 0;
        case "uppercased":
          return v.toUpperCase();
        case "lowercased":
          return v.toLowerCase();
        case "capitalized":
        case "localizedCapitalized":
          return v.replace(/\b\w/g, (c) => c.toUpperCase());
        case "first":
          return v[0] ?? null;
        case "last":
          return v[v.length - 1] ?? null;
        case "hasPrefix":
          return v.startsWith(describe(first ?? ""));
        case "hasSuffix":
          return v.endsWith(describe(first ?? ""));
        case "contains":
        case "localizedCaseInsensitiveContains":
        case "localizedStandardContains":
          if (fnArg !== undefined && (isT(fnArg, "closure") || isT(fnArg, "fn") || isT(fnArg, "keypath"))) return [...v].some((c) => truthy(apply(fnArg, c)));
          return name === "contains" ? v.includes(describe(first ?? "")) : v.toLowerCase().includes(describe(first ?? "").toLowerCase());
        case "map":
          return [...v].map((c) => apply(fnArg, c));
        case "compactMap":
          return [...v].map((c) => apply(fnArg, c)).filter((x) => x !== null && x !== undefined);
        case "filter":
          return [...v].filter((c) => truthy(apply(fnArg, c))).join("");
        case "allSatisfy":
          return [...v].every((c) => truthy(apply(fnArg, c)));
        case "localizedUppercase":
          return v.toUpperCase();
        case "localizedLowercase":
          return v.toLowerCase();
        case "starts":
          return v.startsWith(describe(arg(a, "with") ?? ""));
        case "replacing":
          return v.split(describe(first ?? "")).join(describe(arg(a, "with") ?? ""));
        case "range":
          return v.includes(describe(arg(a, "of") ?? first ?? "")) ? { t: "range", lo: v.indexOf(describe(arg(a, "of") ?? first ?? "")), hi: v.indexOf(describe(arg(a, "of") ?? first ?? "")) + describe(arg(a, "of") ?? first ?? "").length } : null;
        case "padding": {
          const length = num(arg(a, "toLength") ?? 0);
          return v.padEnd(length, describe(arg(a, "withPad") ?? " ")).slice(0, length);
        }
        case "isLetter":
          return /^\p{L}$/u.test(v);
        case "isWhitespace":
          return /^\s$/.test(v);
        case "isUppercase":
          return v !== v.toLowerCase() && v === v.toUpperCase();
        case "isLowercase":
          return v !== v.toUpperCase() && v === v.toLowerCase();
        case "isPunctuation":
          return /^\p{P}$/u.test(v);
        case "wholeNumberValue":
          return /^\d$/.test(v) ? Number(v) : null;
        case "formatted":
        case "localizedDescription":
          return v;
        case "path":
          return /^[a-z][\w+.-]*:\/\//i.test(v) ? v.replace(/^[a-z][\w+.-]*:\/\/[^/]*/i, "").replace(/[?#].*$/, "") : v;
        case "lastPathComponent":
          return v.replace(/[?#].*$/, "").replace(/\/$/, "").split("/").pop() ?? v;
        case "pathExtension":
          return /\.([^./?#]+)(?:[?#].*)?$/.exec(v)?.[1] ?? "";
        case "scheme":
          return /^([a-z][\w+.-]*):/i.exec(v)?.[1] ?? null;
        case "host":
          return /^[a-z][\w+.-]*:\/\/([^/:?#]+)/i.exec(v)?.[1] ?? null;
        case "query":
          return /\?([^#]*)/.exec(v)?.[1] ?? null;
        case "deletingPathExtension":
          return v.replace(/\.[^./]+$/, "");
        case "deletingLastPathComponent":
          return v.replace(/\/[^/]*\/?$/, "");
        case "appendingPathComponent":
          return `${v.replace(/\/$/, "")}/${encodeURI(describe(first ?? ""))}`;
        case "addingPercentEncoding":
          return encodeURIComponent(v);
        case "removingPercentEncoding":
          try {
            return decodeURIComponent(v);
          } catch {
            return null;
          }
        case "data":
          return dataValue({ text: v });
        case "sorted":
          return [...v].sort();
        case "indices":
          return { t: "range", lo: 0, hi: [...v].length };
        case "hashValue":
        case "hash":
          return [...v].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7);
        case "split":
          return v.split(describe(arg(a, "separator") ?? first ?? " ")).filter((x) => x);
        case "components":
          return v.split(describe(arg(a, "separatedBy") ?? " "));
        case "trimmingCharacters":
          return v.trim();
        case "replacingOccurrences":
          return v.split(describe(arg(a, "of") ?? "")).join(describe(arg(a, "with") ?? ""));
        case "prefix":
          return v.slice(0, num(first ?? 0));
        case "suffix":
          return v.slice(Math.max(0, v.length - num(first ?? 0)));
        case "dropFirst":
          return v.slice(num(first ?? 1));
        case "dropLast":
          return v.slice(0, Math.max(0, v.length - num(first ?? 1)));
        case "reversed":
          return [...v].reverse().join("");
        case "description":
        case "uuidString":
        case "absoluteString":
        case "localized":
          return v;
        case "appending": {
          const more = arg(a, "path") ?? arg(a, "component");
          if (more !== undefined) return `${v.replace(/\/$/, "")}/${encodeURI(describe(more).replace(/^\//, ""))}`;
          const items = arg(a, "queryItems");
          if (Array.isArray(items)) {
            const parts = this.urlParts(v) as Extract<V, { t: "host" }>;
            const before = parts.get("queryItems");
            parts.call("set:queryItems", [{ label: null, value: [...(Array.isArray(before) ? before : []), ...items] }], []);
            return parts.get("url") ?? v;
          }
          return v + describe(first ?? "");
        }
        case "isNumber":
          return /^\d$/.test(v);
        case "utf8":
        case "unicodeScalars":
          return [...v];
      }
    }
    if (isNum(v)) {
      const x = num(v);
      switch (name) {
        case "description":
          return describe(v);
        case "formatted":
          return this.formatNumber(v, first);
        case "rounded": {
          const rule = isT(first ?? null, "sym") ? (first as { name: string }).name : "";
          const r = rule === "up" ? Math.ceil(x) : rule === "down" ? Math.floor(x) : rule === "towardZero" ? Math.trunc(x) : rule === "awayFromZero" ? (x < 0 ? Math.floor(x) : Math.ceil(x)) : Math.round(x);
          return new Dbl(r);
        }
        case "isFinite":
          return Number.isFinite(x);
        case "isInfinite":
          return !Number.isFinite(x) && !Number.isNaN(x);
        case "advanced":
          return this.binop("+", v, arg(a, "by") ?? 0);
        case "distance":
          return this.binop("-", arg(a, "to") ?? 0, v);
        case "sign":
          return { t: "sym", name: x < 0 ? "minus" : "plus" };
        case "hashValue":
          return x;
        case "quotientAndRemainder": {
          const d = num(arg(a, "dividingBy") ?? 1) || 1;
          return { t: "tuple", items: [Math.trunc(x / d), x % d], labels: ["quotient", "remainder"] };
        }
        case "isMultiple":
          return x % num(arg(a, "of") ?? 1) === 0;
        case "magnitude":
          return v instanceof Dbl ? new Dbl(Math.abs(x)) : Math.abs(x);
        case "squareRoot":
          return new Dbl(Math.sqrt(x));
        case "truncatingRemainder":
          return new Dbl(x % num(arg(a, "dividingBy") ?? 1));
        case "isZero":
          return x === 0;
        case "isNaN":
          return Number.isNaN(x);
        case "signum":
          return Math.sign(x);
        case "clamped":
          return v;
        case "degrees":
          return { t: "sym", name: "degrees", args: [{ label: null, value: v }] };
      }
    }
    if (typeof v === "boolean" && name === "description") return String(v);
    if (isT(v, "range")) {
      switch (name) {
        case "lowerBound":
          return v.lo;
        case "upperBound":
          return v.hi;
        case "count":
          return Math.max(0, rangeEnd(v) - v.lo);
        case "contains":
          if (first !== undefined && isNum(first)) return inRange(v, num(first));
          break;
        case "overlaps": {
          const o = first;
          return o !== undefined && isT(o, "range") ? o.lo <= v.hi && v.lo <= o.hi : false;
        }
        case "clamped": {
          const o = arg(a, "to");
          return o !== undefined && isT(o, "range") ? { ...v, lo: Math.max(v.lo, o.lo), hi: Math.min(v.hi, o.hi) } : v;
        }
      }
    }
    if (isT(v, "tuple")) {
      const idx = /^\d+$/.test(name) ? Number(name) : v.labels.indexOf(name);
      if (idx >= 0) return v.items[idx] ?? null;
      if (name === "size" || name === "frame") return v;
      if (name === "width" || name === "height") return new Dbl(0);
    }
    if (isT(v, "dict")) {
      switch (name) {
        case "count":
          return v.m.size;
        case "isEmpty":
          return v.m.size === 0;
        case "keys":
          return [...v.m.values()].map(([k]) => k);
        case "values":
          return [...v.m.values()].map(([, x]) => x);
        case "mapValues":
        case "compactMapValues": {
          const m = new Map<string, [V, V]>();
          for (const [k, [key, x]] of v.m) {
            const y = apply(fnArg, x);
            if (name === "mapValues" || (y !== null && y !== undefined)) m.set(k, [key, y]);
          }
          return { t: "dict", m };
        }
        case "filter": {
          const m = new Map<string, [V, V]>();
          for (const [k, [key, x]] of v.m) if (truthy(apply(fnArg, { t: "tuple", items: [key, x], labels: ["key", "value"] }))) m.set(k, [key, x]);
          return { t: "dict", m };
        }
        case "merging": {
          const m = new Map(v.m);
          const other = first;
          if (other !== undefined && isT(other, "dict")) for (const [k, pair] of other.m) m.set(k, pair);
          return { t: "dict", m };
        }
      }
    }
    if (isT(v, "date")) {
      switch (name) {
        case "formatted":
          return this.formatDate(v.ms, a.some((x) => x.label !== null) ? { t: "sym", name: "__parts", args: a } : first);
        case "ISO8601Format":
          return new Date(v.ms).toISOString();
        case "advanced":
          return { t: "date", ms: v.ms + num(arg(a, "by") ?? 0) * 1000 };
        case "distance": {
          const other = arg(a, "to");
          return new Dbl(other !== undefined && isT(other, "date") ? (other.ms - v.ms) / 1000 : 0);
        }
        case "compare": {
          const other = first;
          const d = other !== undefined && isT(other, "date") ? v.ms - other.ms : 0;
          return { t: "sym", name: d < 0 ? "orderedAscending" : d > 0 ? "orderedDescending" : "orderedSame" };
        }
        case "timeIntervalSince1970":
          return new Dbl(v.ms / 1000);
        case "timeIntervalSinceReferenceDate":
          return new Dbl(v.ms / 1000 - 978307200);
        case "timeIntervalSinceNow":
          return new Dbl((v.ms - Date.now()) / 1000);
        case "timeIntervalSince": {
          const other = first;
          return new Dbl((v.ms - (isT(other ?? null, "date") ? (other as { ms: number }).ms : v.ms)) / 1000);
        }
        case "addingTimeInterval":
          return { t: "date", ms: v.ms + num(first ?? 0) * 1000 };
        case "description":
          return new Date(v.ms).toISOString();
      }
    }
    if (isT(v, "range") || Array.isArray(v) || isT(v, "dict")) {
      const list = sequence(v);
      switch (name) {
        case "count":
          return list.length;
        case "isEmpty":
          return list.length === 0;
        case "first":
          return call ? (list.find((x) => truthy(apply(arg(a, "where") ?? trailing[0], x))) ?? null) : (list[0] ?? null);
        case "last":
          return call ? ([...list].reverse().find((x) => truthy(apply(arg(a, "where") ?? trailing[0], x))) ?? null) : (list[list.length - 1] ?? null);
        case "indices":
          return { t: "range", lo: 0, hi: list.length };
        case "startIndex":
          return 0;
        case "endIndex":
          return list.length;
        case "enumerated":
          return list.map((x, i) => ({ t: "tuple" as const, items: [i, x], labels: ["offset", "element"] }));
        case "map":
          return list.map((x) => this.keyPathOr(fnArg, x));
        case "compactMap":
          return list.map((x) => this.keyPathOr(fnArg, x)).filter((x) => x !== null && x !== undefined);
        case "flatMap":
          return list.flatMap((x) => sequence(this.keyPathOr(fnArg, x)));
        case "filter":
          return list.filter((x) => truthy(this.keyPathOr(fnArg, x)));
        case "forEach":
          for (const x of list) apply(fnArg, x);
          return null;
        case "reduce": {
          const into = arg(a, "into");
          if (into !== undefined) return this.reduceInto(trailing[0] ?? a[a.length - 1]?.value, into, list);
          const fn = trailing[0] ?? a[1]?.value;
          let acc: V = a[0]?.value ?? null;
          for (const x of list) acc = this.plain(() => this.callValue(fn ?? null, [{ label: null, value: acc }, { label: null, value: x }], []));
          return acc;
        }
        case "count":
          return list.filter((x) => truthy(apply(arg(a, "where") ?? trailing[0], x))).length;
        case "union": {
          const out = list.slice();
          for (const x of sequence(first ?? null)) if (!out.some((y) => equals(x, y))) out.push(x);
          return out;
        }
        case "intersection": {
          const other = sequence(first ?? null);
          return list.filter((x) => other.some((y) => equals(x, y)));
        }
        case "subtracting": {
          const other = sequence(first ?? null);
          return list.filter((x) => !other.some((y) => equals(x, y)));
        }
        case "symmetricDifference": {
          const other = sequence(first ?? null);
          return [...list.filter((x) => !other.some((y) => equals(x, y))), ...other.filter((x) => !list.some((y) => equals(x, y)))];
        }
        case "isSubset": {
          const other = sequence(arg(a, "of") ?? null);
          return list.every((x) => other.some((y) => equals(x, y)));
        }
        case "isSuperset": {
          const other = sequence(arg(a, "of") ?? null);
          return other.every((x) => list.some((y) => equals(x, y)));
        }
        case "isDisjoint": {
          const other = sequence(arg(a, "with") ?? null);
          return !list.some((x) => other.some((y) => equals(x, y)));
        }
        case "lastIndex": {
          const of = arg(a, "of");
          for (let i = list.length - 1; i >= 0; i--) if (of !== undefined ? equals(list[i], of) : truthy(apply(arg(a, "where") ?? trailing[0], list[i]))) return i;
          return null;
        }
        case "elementsEqual": {
          const other = sequence(first ?? null);
          return other.length === list.length && list.every((x, i) => equals(x, other[i]));
        }
        case "starts": {
          const other = sequence(arg(a, "with") ?? null);
          return other.every((x, i) => equals(x, list[i] ?? null));
        }
        case "drop": {
          const fn = arg(a, "while") ?? trailing[0];
          let i = 0;
          while (i < list.length && truthy(apply(fn, list[i]))) i++;
          return list.slice(i);
        }
        case "index":
          return num(arg(a, "after") ?? arg(a, "before") ?? first ?? 0) + (arg(a, "before") !== undefined ? -1 : arg(a, "after") !== undefined ? 1 : num(arg(a, "offsetBy") ?? 0));
        case "underestimatedCount":
        case "capacity":
          return list.length;
        case "sorted": {
          const using = comparatorsOf(arg(a, "using"));
          if (using.length) return this.sortUsing(list.slice(), using);
          const by = arg(a, "by") ?? trailing[0] ?? first;
          const copy = list.slice();
          if (by === undefined) return copy.sort(compare);
          if (isT(by, "keypath")) return copy.sort((x, y) => compare(this.keyPathOr(by, x), this.keyPathOr(by, y)));
          return copy.sort((x, y) => (truthy(apply(by, x, y)) ? -1 : truthy(apply(by, y, x)) ? 1 : 0));
        }
        case "reversed":
          return list.slice().reverse();
        case "shuffled":
          return list.slice().sort(() => random() - 0.5);
        case "contains":
          return fnArg !== undefined && (isT(fnArg, "closure") || isT(fnArg, "fn") || isT(fnArg, "keypath")) ? list.some((x) => truthy(apply(fnArg, x))) : list.some((x) => equals(x, first ?? null));
        case "allSatisfy":
          return list.every((x) => truthy(apply(fnArg, x)));
        case "firstIndex": {
          const of = arg(a, "of");
          const i = of !== undefined ? list.findIndex((x) => equals(x, of)) : list.findIndex((x) => truthy(apply(arg(a, "where") ?? trailing[0], x)));
          return i < 0 ? null : i;
        }
        case "joined":
          if (arg(a, "separator") === undefined && list.length && list.every((x) => Array.isArray(x))) return list.flatMap((x) => x as V[]);
          return list.map((x) => describe(x)).join(describe(arg(a, "separator") ?? ""));
        case "prefix": {
          const fn = arg(a, "while");
          if (fn !== undefined) {
            let i = 0;
            while (i < list.length && truthy(apply(fn, list[i]))) i++;
            return list.slice(0, i);
          }
          const upTo = arg(a, "upTo");
          const through = arg(a, "through");
          return list.slice(0, upTo !== undefined ? num(upTo) : through !== undefined ? num(through) + 1 : num(first ?? 0));
        }
        case "suffix": {
          const from = arg(a, "from");
          return from !== undefined ? list.slice(num(from)) : list.slice(Math.max(0, list.length - num(first ?? 0)));
        }
        case "dropFirst":
          return list.slice(num(first ?? 1));
        case "dropLast":
          return list.slice(0, Math.max(0, list.length - num(first ?? 1)));
        case "min":
        case "max": {
          if (!list.length) return null;
          const by = arg(a, "by") ?? trailing[0];
          return list.reduce((m, x) => {
            const less = by !== undefined ? truthy(apply(by, x, m)) : compare(x, m) < 0;
            return name === "min" ? (less ? x : m) : !less && !equals(x, m) ? x : m;
          });
        }
        case "randomElement":
          return list.length ? list[Math.floor(random() * list.length)] : null;
        case "lazy":
          return list;
        case "description":
          return describe(list);
        case "sum":
          return list.reduce((s: V, x) => this.binop("+", s, x), 0);
      }
      if (/^\d+$/.test(name)) return list[Number(name)] ?? null;
    }
    if (isT(v, "binding")) {
      if (call && (name === "animation" || name === "transaction")) return v;
      return call ? this.callMember(v.get(), name, a, trailing, env) : this.member(v.get(), name, env);
    }
    if (isT(v, "fn") || isT(v, "closure")) return null;
    this.note(call ? `?${name}()` : `?${name}`);
    return null;
  }

  private keyPathOr(fn: V | undefined, x: V): V {
    if (fn === undefined) return x;
    if (isT(fn, "keypath")) {
      let cur = x;
      for (const part of fn.path) {
        if (part.startsWith("@")) continue;
        if (part === "self") continue;
        cur = this.member(cur, part, this.globals);
      }
      return cur;
    }
    return this.plain(() => this.callValue(fn, [{ label: null, value: x }], []));
  }

  private cast(v: V, type: string): V {
    if (v === null || isT(v, "opaque")) return null;
    const t = type.replace(/[?!\s]/g, "");
    switch (t) {
      case "String":
        return typeof v === "string" ? v : null;
      case "Int":
        return typeof v === "number" ? v : null;
      case "Double":
      case "CGFloat":
      case "Float":
        return v instanceof Dbl ? v : typeof v === "number" ? new Dbl(v) : null;
      case "Bool":
        return typeof v === "boolean" ? v : null;
    }
    if (isT(v, "host") && /Error$/.test(v.kind)) return v.kind === t || t === "Error" || t === "NSError" || t === "LocalizedError" ? v : null;
    const decl = this.typeFor(t);
    if (decl && isT(v, "sym") && v.type) return v.type === decl.name ? v : null;
    if (decl && isT(v, "host")) return null;
    if (/^\[.*\]$/.test(t) && !(t.includes(":") ? isT(v, "dict") : Array.isArray(v))) return null;
    if (decl && (isT(v, "rec") || isT(v, "obj"))) return v.type.name === decl.name || this.related(this.live(v.type)).some((d) => d.name === decl.name) ? v : null;
    if (this.protocols.has(t) && (isT(v, "rec") || isT(v, "obj"))) return this.conforms(this.live(v.type), t) ? v : null;
    return v;
  }

  locale: string | undefined;

  private symCall(v: Extract<V, { t: "sym" }>, name: string, a: EvArg[]): V | undefined {
    const first = arg(a, null);
    const dateArg = (label: string | null, index = 0): number | null => {
      const d = label === null ? arg(a, null, index) : arg(a, label);
      return d !== undefined && isT(d, "date") ? d.ms : null;
    };
    const unitOf = (x: V | undefined) => (x !== undefined && isT(x, "sym") ? x.name : "");
    const part = (d: Date, unit: string): number => {
      switch (unit) {
        case "year":
          return d.getFullYear();
        case "month":
          return d.getMonth() + 1;
        case "day":
          return d.getDate();
        case "hour":
          return d.getHours();
        case "minute":
          return d.getMinutes();
        case "second":
          return d.getSeconds();
        case "weekday":
          return d.getDay() + 1;
        case "weekOfYear": {
          const start = new Date(d.getFullYear(), 0, 1);
          return Math.ceil(((d.getTime() - start.getTime()) / 86400000 + start.getDay() + 1) / 7);
        }
        case "nanosecond":
          return d.getMilliseconds() * 1e6;
      }
      return 0;
    };
    const day = (ms: number) => {
      const d = new Date(ms);
      return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    };
    const shift = (ms: number, unit: string, n: number): number => {
      const d = new Date(ms);
      switch (unit) {
        case "year":
          d.setFullYear(d.getFullYear() + n);
          break;
        case "month":
          d.setMonth(d.getMonth() + n);
          break;
        case "weekOfYear":
        case "weekOfMonth":
          d.setDate(d.getDate() + n * 7);
          break;
        case "day":
        case "weekday":
          d.setDate(d.getDate() + n);
          break;
        case "hour":
          d.setHours(d.getHours() + n);
          break;
        case "minute":
          d.setMinutes(d.getMinutes() + n);
          break;
        case "second":
          d.setSeconds(d.getSeconds() + n);
          break;
      }
      return d.getTime();
    };
    switch (name) {
      case "component": {
        const ms = dateArg("from");
        return ms === null ? undefined : part(new Date(ms), unitOf(first));
      }
      case "dateComponents": {
        const ms = dateArg("from");
        if (ms === null) return undefined;
        const units = (Array.isArray(first) ? first : []).map((u) => unitOf(u)).filter((u) => u);
        const until = dateArg("to");
        if (until !== null) {
          const order = ["year", "month", "weekOfYear", "day", "hour", "minute", "second"].filter((u) => units.includes(u));
          const sizes: Record<string, number> = { year: 31556952, month: 2629746, weekOfYear: 604800, day: 86400, hour: 3600, minute: 60, second: 1 };
          const sign = until < ms ? -1 : 1;
          let at = ms;
          const items = order.map((u) => {
            let n = Math.max(0, Math.floor(Math.abs(until - at) / 1000 / sizes[u]) - 1);
            while ((until - shift(at, u, sign * (n + 1))) * sign >= 0) n++;
            at = shift(at, u, sign * n);
            return sign * n || 0;
          });
          return { t: "tuple", items, labels: order };
        }
        return { t: "tuple", items: units.map((u) => part(new Date(ms), u)), labels: units };
      }
      case "date": {
        const adding = arg(a, "byAdding");
        const to = dateArg("to");
        if (adding !== undefined && to !== null) {
          if (isT(adding, "sym")) return { t: "date", ms: shift(to, adding.name, num(arg(a, "value") ?? 0)) };
          if (isT(adding, "tuple")) return { t: "date", ms: adding.labels.reduce((ms, label, i) => (label ? shift(ms, label, num(adding.items[i])) : ms), to) };
        }
        const from = arg(a, "from");
        if (from !== undefined && isT(from, "tuple")) {
          const get = (l: string, d: number) => (from.labels.includes(l) ? num(from.items[from.labels.indexOf(l)]) : d);
          return { t: "date", ms: new Date(get("year", 2026), get("month", 1) - 1, get("day", 1), get("hour", 0), get("minute", 0), get("second", 0)).getTime() };
        }
        return undefined;
      }
      case "startOfDay": {
        const ms = dateArg("for");
        return ms === null ? undefined : { t: "date", ms: day(ms) };
      }
      case "isDateInToday":
      case "isDateInYesterday":
      case "isDateInTomorrow": {
        const ms = dateArg(null);
        if (ms === null) return undefined;
        const offset = name === "isDateInToday" ? 0 : name === "isDateInYesterday" ? -1 : 1;
        return day(ms) === shift(day(Date.now()), "day", offset);
      }
      case "isDateInWeekend": {
        const ms = dateArg(null);
        return ms === null ? undefined : [0, 6].includes(new Date(ms).getDay());
      }
      case "isDate": {
        const x = dateArg(null);
        const y = dateArg("inSameDayAs") ?? dateArg("equalTo");
        return x === null || y === null ? undefined : day(x) === day(y);
      }
      case "bool":
        return arg(a, "forKey") !== undefined ? false : undefined;
      case "integer":
        return arg(a, "forKey") !== undefined ? 0 : undefined;
      case "double":
      case "float":
        return arg(a, "forKey") !== undefined ? new Dbl(0) : undefined;
      case "string":
      case "object":
      case "array":
      case "dictionary":
      case "data":
      case "url":
      case "value":
        return arg(a, "forKey") !== undefined ? null : undefined;
      case "set":
      case "removeObject":
      case "synchronize":
        return arg(a, "forKey") !== undefined || name === "synchronize" ? null : undefined;
      case "formatted": {
        const amount = v.args?.[0]?.value;
        const scale: Record<string, number> = { seconds: 1, milliseconds: 0.001, microseconds: 1e-6, nanoseconds: 1e-9 };
        if (amount === undefined || !isNum(amount) || scale[v.name] === undefined) return undefined;
        const total = Math.round(num(amount) * scale[v.name]);
        const h = Math.floor(total / 3600);
        const m = Math.floor((total % 3600) / 60);
        const s = total % 60;
        return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
      }
    }
    return undefined;
  }

  private formatValue(v: V, style: V | undefined): string {
    if (isT(v, "date")) return this.formatDate(v.ms, style);
    if (isNum(v)) return this.formatNumber(v, style);
    return describe(v);
  }

  private formatDate(ms: number, style: V | undefined): string {
    const d = new Date(ms);
    const sym = style !== undefined && style !== null && isT(style, "sym") ? style : null;
    const sub = (name: string): Extract<V, { t: "sym" }> | null => {
      const hit = sym?.args?.find((x) => x.label === name)?.value;
      return hit !== undefined && isT(hit, "sym") ? hit : null;
    };
    const choice = (x: V | undefined) => (x !== undefined && isT(x, "sym") ? x.name : "");
    if (!sym) return d.toLocaleString(this.locale, { dateStyle: "medium", timeStyle: "short" });
    switch (sym.name) {
      case "time":
        return d.toLocaleTimeString(this.locale, { hour: "numeric", minute: "2-digit" });
      case "date":
        return d.toLocaleDateString(this.locale, { dateStyle: "long" });
      case "relative":
      case "offset": {
        const diff = Math.round((ms - Date.now()) / 1000);
        const abs = Math.abs(diff);
        const [n, unit] = abs >= 86400 ? [Math.round(abs / 86400), "day"] : abs >= 3600 ? [Math.round(abs / 3600), "hour"] : abs >= 60 ? [Math.round(abs / 60), "minute"] : [abs, "second"];
        return new Intl.RelativeTimeFormat(this.locale, { numeric: "auto" }).format(diff < 0 ? -n : n, unit as Intl.RelativeTimeFormatUnit);
      }
      case "timer": {
        const total = Math.abs(Math.round((Date.now() - ms) / 1000));
        return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
      }
      case "iso8601":
        return d.toISOString();
      case "__parts": {
        const date = choice(sym.args?.find((x) => x.label === "date")?.value);
        const time = choice(sym.args?.find((x) => x.label === "time")?.value);
        const dateStyle = date === "omitted" ? undefined : date === "numeric" ? "short" : date === "long" ? "long" : date === "complete" ? "full" : "medium";
        const timeStyle = time === "omitted" ? undefined : time === "standard" ? "medium" : time === "complete" ? "long" : "short";
        if (!dateStyle && !timeStyle) return "";
        return d.toLocaleString(this.locale, { dateStyle: dateStyle as Intl.DateTimeFormatOptions["dateStyle"], timeStyle: timeStyle as Intl.DateTimeFormatOptions["timeStyle"] });
      }
      case "dateTime": {
        const options: Intl.DateTimeFormatOptions = {};
        const width = (name: string) => choice(sub(name)?.args?.[0]?.value);
        if (sub("year")) options.year = width("year") === "twoDigits" ? "2-digit" : "numeric";
        if (sub("month")) options.month = width("month") === "wide" ? "long" : width("month") === "narrow" ? "narrow" : width("month") === "twoDigits" ? "2-digit" : width("month") === "defaultDigits" ? "numeric" : "short";
        if (sub("day")) options.day = width("day") === "twoDigits" ? "2-digit" : "numeric";
        if (sub("weekday")) options.weekday = width("weekday") === "wide" ? "long" : width("weekday") === "narrow" ? "narrow" : "short";
        if (sub("hour")) options.hour = "numeric";
        if (sub("minute")) options.minute = "2-digit";
        if (sub("second")) options.second = "2-digit";
        if (!Object.keys(options).length) return d.toLocaleString(this.locale, { dateStyle: "short", timeStyle: "short" });
        return d.toLocaleString(this.locale, options);
      }
    }
    return d.toLocaleDateString(this.locale, { dateStyle: "medium" });
  }

  private formatNumber(v: V, style: V | undefined): string {
    const x = num(v);
    const sym = style !== undefined && style !== null && isT(style, "sym") ? style : null;
    const find = (s: V, name: string): Extract<V, { t: "sym" }> | null => {
      if (!isT(s, "sym")) return null;
      if (s.name === name) return s;
      for (const a of s.args ?? []) {
        const hit = find(a.value, name);
        if (hit) return hit;
      }
      return null;
    };
    const options: Intl.NumberFormatOptions = {};
    const percent = sym?.name === "percent";
    if (percent) options.style = "percent";
    if (sym?.name === "currency") {
      options.style = "currency";
      options.currency = describe(sym.args?.find((a) => a.label === "code")?.value ?? "USD");
    }
    const fraction = sym ? find(sym, "fractionLength") : null;
    const digits = fraction?.args?.[0]?.value;
    if (digits !== undefined && digits !== null) {
      if (isT(digits, "range")) {
        options.minimumFractionDigits = Math.max(0, digits.lo);
        options.maximumFractionDigits = Math.min(20, Math.max(options.minimumFractionDigits, digits.hi));
      } else {
        options.minimumFractionDigits = num(digits);
        options.maximumFractionDigits = num(digits);
      }
    } else if (percent) options.maximumFractionDigits = 0;
    else if (v instanceof Dbl && options.style !== "currency") options.maximumFractionDigits = 2;
    const notation = sym ? find(sym, "notation") : null;
    const notationName = notation?.args?.[0]?.value;
    if (notationName !== undefined && isT(notationName, "sym") && notationName.name === "compactName") options.notation = "compact";
    const grouping = sym ? find(sym, "grouping") : null;
    const groupingName = grouping?.args?.[0]?.value;
    if (groupingName !== undefined && isT(groupingName, "sym") && groupingName.name === "never") options.useGrouping = false;
    try {
      return new Intl.NumberFormat(this.locale, options).format(x);
    } catch {
      return String(x);
    }
  }
}

export function treeHasMod(node: ViewNode, m: Mod["m"]): boolean {
  if (node.mods?.some((x) => x.m === m)) return true;
  return [...(node.children ?? []), ...(node.label ?? [])].some((c) => treeHasMod(c, m));
}
