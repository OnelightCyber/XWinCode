import type { AnimCurve, ColorSpec, FontSpec, GradientSpec, Length, Mod, ShapeSpec, TextStyle, ViewNode, Weight } from "./types";
import { pointOf, radians } from "./geometry";
import { gestureParts, pressPart, type GestureHost, type GesturePart, type GestureSample } from "./gestures";

type Rgba = [number, number, number, number];
let assetColors: Record<string, { light: Rgba; dark?: Rgba }> = {};

export function setAssetColors(colors: Record<string, { light: Rgba; dark?: Rgba }>) {
  assetColors = colors;
}

export const SPRINGS = new Set(["spring", "interactiveSpring", "interpolatingSpring", "bouncy", "snappy", "smooth", "default"]);

function transitionOf(v: V | undefined): { kind: string; edge?: string } {
  if (v === undefined || !isT(v, "sym")) return { kind: "opacity" };
  const args = v.args ?? [];
  const edge = arg(args, "edge") ?? arg(args, "from");
  const mixed = arg(args, "combined");
  if (v.name === "opacity" && mixed !== undefined && isT(mixed, "sym")) return transitionOf(arg(mixed.args ?? [], "with"));
  return { kind: v.name, edge: edge !== undefined && isT(edge, "sym") ? edge.name : undefined };
}

export function animCurve(v: V | undefined): AnimCurve | null {
  if (v === undefined) return { kind: "default" };
  if (v === null) return null;
  if (isT(v, "sym")) {
    const args = v.args ?? [];
    const duration = arg(args, "duration") ?? arg(args, "response");
    const bounce = arg(args, "bounce") ?? arg(args, "extraBounce");
    const chained = (name: string) => {
      const step = arg(args, name);
      return step !== undefined && isT(step, "sym") ? (step.args ?? []) : undefined;
    };
    const forever = chained("repeatForever");
    const count = chained("repeatCount");
    const wait = chained("delay");
    const speed = num(chained("speed")?.[0]?.value ?? 1) || 1;
    const out: AnimCurve = { kind: v.name, duration: duration === undefined ? undefined : num(duration) / speed, bounce: bounce === undefined ? undefined : num(bounce) };
    if (duration === undefined && speed !== 1) out.duration = (SPRINGS.has(v.name) ? 0.5 : 0.35) / speed;
    if (wait) out.delay = num(wait[0]?.value ?? 0);
    if (forever || count) {
      out.repeat = forever ? -1 : Math.max(1, num(count![0]?.value ?? 1));
      out.reverse = arg(forever ?? count!, "autoreverses") !== false;
    }
    return out;
  }
  return { kind: "default" };
}
import { Dbl, describe, equals, isNum, keyOf, isT, jsonOf, nodesOf, num, rangeEnd, type EvArg, type V } from "./values";

export type Handler =
  | { kind: "tap"; run: (at?: unknown) => void }
  | { kind: "set"; run: (value: unknown) => void }
  | { kind: "step"; inc: () => void; dec: () => void };

export interface Ctx {
  call(fn: V, args: V[]): V;
  build(fn: V | undefined, args?: V[]): ViewNode[];
  scheme: "light" | "dark";
  size: { width: number; height: number };
  wide: boolean;
  watch?: boolean;
  note(feature: string): void;
  format(v: V, style: V | undefined): string;
  present(kind: string, fn: V | undefined, args: V[], close: () => void, bye?: V): ViewNode[];
  row(item: V, index: number, base: string, id: V | undefined, fn: V | undefined): ViewNode[];
  rowBase(): string;
  update: GestureHost["update"];
  editing(): boolean;
  editToggle(): () => void;
  choose(selected: () => boolean, clear: () => void): void;
  failure(v: V): string;
}

export const HANDLER = Symbol("handler");
export const ROW = Symbol("row");
export const TAG = Symbol("tag");

type Tagged = ViewNode & { [ROW]?: { value: V; index: number }; [TAG]?: V };

export function tagOf(n: ViewNode): V | undefined {
  const t = n as Tagged;
  return t[TAG] !== undefined ? t[TAG] : t[ROW]?.value;
}

type WithHandler = { [HANDLER]?: Handler };

export function attach<T extends object>(target: T, h: Handler): T {
  (target as WithHandler)[HANDLER] = h;
  return target;
}

export function handlerOf(target: object): Handler | undefined {
  return (target as WithHandler)[HANDLER];
}

const TEXT_STYLES = new Set<TextStyle>([
  "largeTitle",
  "title",
  "title2",
  "title3",
  "headline",
  "subheadline",
  "body",
  "callout",
  "footnote",
  "caption",
  "caption2",
]);

const WEIGHTS = new Set<Weight>(["ultraLight", "thin", "light", "regular", "medium", "semibold", "bold", "heavy", "black"]);

const COLORS = new Set([
  "primary",
  "secondary",
  "tertiary",
  "quaternary",
  "quinary",
  "red",
  "orange",
  "yellow",
  "green",
  "mint",
  "teal",
  "cyan",
  "blue",
  "indigo",
  "purple",
  "pink",
  "brown",
  "gray",
  "black",
  "white",
  "clear",
  "accentColor",
  "systemBackground",
  "secondarySystemBackground",
  "tertiarySystemBackground",
  "systemGroupedBackground",
  "secondarySystemGroupedBackground",
  "label",
  "secondaryLabel",
  "tertiaryLabel",
  "separator",
  "systemFill",
]);

const SYSTEM_GRAYS: Record<string, [string, string]> = {
  systemGray2: ["#AEAEB2", "#636366"],
  systemGray3: ["#C7C7CC", "#48484A"],
  systemGray4: ["#D1D1D6", "#3A3A3C"],
  systemGray5: ["#E5E5EA", "#2C2C2E"],
};

const MATERIALS = new Set(["ultraThinMaterial", "thinMaterial", "regularMaterial", "thickMaterial", "ultraThickMaterial", "bar"]);

function hexRgba(hex: string, alpha = 1): [number, number, number, number] {
  let h = hex.replace(/^#/, "").trim();
  if (h.length === 3) h = h.replace(/./g, (c) => c + c);
  const n = parseInt(h.slice(0, 6), 16) || 0;
  const a = h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : alpha;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, a];
}

export function namedColor(name: string, scheme: "light" | "dark"): ColorSpec | null {
  if (name === "tint" || name === "accent") return { name: "accentColor" };
  if (COLORS.has(name)) return { name };
  const layer = /^background\.(secondary|tertiary|quaternary)$/.exec(name);
  if (layer) return { name: layer[1] === "secondary" ? "secondarySystemBackground" : "tertiarySystemBackground" };
  if (name === "fill" || name === "fill.secondary") return { name: "systemFill" };
  if (name === "background") return { name: "systemBackground" };
  const deep = /^(?:foreground|tint)?\.?(secondary|tertiary|quaternary)$/.exec(name);
  if (deep) return { name: deep[1] };
  if (name === "systemGray6") return { name: "secondarySystemBackground" };
  if (name === "systemGray") return { name: "gray" };
  if (SYSTEM_GRAYS[name]) return { rgba: hexRgba(SYSTEM_GRAYS[name][scheme === "dark" ? 1 : 0]) };
  if (name === "darkGray") return { rgba: [0.333, 0.333, 0.333, 1] };
  if (name === "lightGray") return { rgba: [0.667, 0.667, 0.667, 1] };
  const stripped = name.replace(/^system/, "");
  const lower = stripped.charAt(0).toLowerCase() + stripped.slice(1);
  if (COLORS.has(lower)) return { name: lower };
  return null;
}

function hsb(h: number, s: number, b: number): [number, number, number] {
  const i = Math.floor(h * 6);
  const f = h * 6 - i;
  const p = b * (1 - s);
  const q = b * (1 - f * s);
  const t = b * (1 - (1 - f) * s);
  switch (i % 6) {
    case 0:
      return [b, t, p];
    case 1:
      return [q, b, p];
    case 2:
      return [p, b, t];
    case 3:
      return [p, q, b];
    case 4:
      return [t, p, b];
    default:
      return [b, p, q];
  }
}

export function arg(args: EvArg[], label: string | null, index = 0): V | undefined {
  if (label !== null) return args.find((a) => a.label === label)?.value;
  return args.filter((a) => a.label === null)[index]?.value;
}

const UNIT_POINTS: Record<string, [number, number]> = {
  top: [0.5, 0],
  bottom: [0.5, 1],
  leading: [0, 0.5],
  trailing: [1, 0.5],
  center: [0.5, 0.5],
  topLeading: [0, 0],
  topTrailing: [1, 0],
  bottomLeading: [0, 1],
  bottomTrailing: [1, 1],
  zero: [0, 0],
};

export function unitPoint(v: V | undefined): [number, number] | undefined {
  if (v === undefined || v === null) return undefined;
  if (isT(v, "sym")) {
    if (UNIT_POINTS[v.name]) return UNIT_POINTS[v.name];
    if (v.args?.length) return [num(v.args.find((a) => a.label === "x")?.value ?? 0), num(v.args.find((a) => a.label === "y")?.value ?? 0)];
    return undefined;
  }
  if (isT(v, "tuple")) {
    const p = pointOf(v);
    return [p.x, p.y];
  }
  return undefined;
}

export function gradientOf(name: string, args: EvArg[], scheme: "light" | "dark"): ColorSpec | null {
  const kind = /^(linear|Linear)/.test(name) ? "linear" : /^(radial|Radial|elliptical|Elliptical)/.test(name) ? "radial" : /^(angular|Angular|conic)/.test(name) ? "angular" : "linear";
  const pick = (l: string) => args.find((a) => a.label === l)?.value;
  let source = pick("colors") ?? pick("stops") ?? pick("gradient") ?? args.find((a) => a.label === null)?.value;
  if (source !== undefined && isT(source, "sym") && source.args) source = source.args.find((a) => a.label === "colors" || a.label === "stops")?.value ?? source.args[0]?.value;
  if (!Array.isArray(source)) return null;
  const stops: { color: ColorSpec; at?: number }[] = [];
  for (const item of source) {
    const parts = isT(item, "sym") && item.args?.some((a) => a.label === "color") ? item.args : isT(item, "tuple") && item.labels.includes("color") ? item.items.map((value, i) => ({ label: item.labels[i], value })) : null;
    const color = toColor(parts ? parts.find((a) => a.label === "color")?.value : item, scheme);
    if (!color) continue;
    const location = parts?.find((a) => a.label === "location")?.value;
    stops.push(location === undefined ? { color } : { color, at: Math.min(1, Math.max(0, num(location))) });
  }
  if (!stops.length) return null;
  const gradient: GradientSpec = { kind, stops };
  if (kind === "linear") {
    gradient.from = unitPoint(pick("startPoint")) ?? [0.5, 0];
    gradient.to = unitPoint(pick("endPoint")) ?? [0.5, 1];
  } else {
    gradient.center = unitPoint(pick("center")) ?? [0.5, 0.5];
    if (kind === "radial") {
      gradient.r0 = num(pick("startRadius") ?? 0);
      const end = pick("endRadius");
      if (end !== undefined) gradient.r1 = num(end);
    } else {
      const start = pick("startAngle") ?? pick("angle");
      const end = pick("endAngle");
      if (start !== undefined) gradient.a0 = (radians(start) * 180) / Math.PI;
      if (end !== undefined) gradient.a1 = (radians(end) * 180) / Math.PI;
    }
  }
  const { gradient: _, ...head } = stops[0].color;
  return { ...head, gradient } as ColorSpec;
}

export function toColor(v: V | undefined, scheme: "light" | "dark"): ColorSpec | null {
  if (v === undefined || v === null) return null;
  if (isT(v, "color")) return v.spec;
  if (isT(v, "sym")) {
    if (v.name === "opacity") return null;
    if (/[gG]radient$/.test(v.name)) return gradientOf(v.name, v.args ?? [], scheme);
    return namedColor(v.name, scheme);
  }
  if (Array.isArray(v)) return v.length ? toColor(v[0], scheme) : null;
  const nodes = nodesOf(v);
  if (nodes?.length === 1) {
    const n = nodes[0];
    if (n.type === "Color") return n.props.color as ColorSpec;
  }
  return null;
}

export function makeColor(name: string, args: EvArg[], scheme: "light" | "dark"): ColorSpec | null {
  const first = arg(args, null);
  if (args.length === 0) return namedColor(name, scheme);
  if (arg(args, "red") !== undefined) {
    const a = arg(args, "opacity") ?? arg(args, "alpha");
    return { rgba: [num(arg(args, "red") ?? 0), num(arg(args, "green") ?? 0), num(arg(args, "blue") ?? 0), a === undefined ? 1 : num(a)] };
  }
  if (arg(args, "white") !== undefined) {
    const w = num(arg(args, "white") ?? 0);
    const a = arg(args, "opacity");
    return { rgba: [w, w, w, a === undefined ? 1 : num(a)] };
  }
  if (arg(args, "hue") !== undefined) {
    const [r, g, b] = hsb(num(arg(args, "hue") ?? 0), num(arg(args, "saturation") ?? 0), num(arg(args, "brightness") ?? 0));
    const a = arg(args, "opacity");
    return { rgba: [r, g, b, a === undefined ? 1 : num(a)] };
  }
  const hex = arg(args, "hex") ?? (typeof first === "string" && /^#?[0-9a-fA-F]{6,8}$/.test(first) ? first : undefined);
  if (typeof hex === "string") return { rgba: hexRgba(hex) };
  if (typeof hex === "number") return { rgba: hexRgba(hex.toString(16).padStart(6, "0")) };
  const ui = arg(args, "uiColor") ?? arg(args, "nsColor") ?? first;
  if (isT(ui ?? null, "sym")) return namedColor((ui as { name: string }).name, scheme);
  if (isT(ui ?? null, "color")) return (ui as { spec: ColorSpec }).spec;
  if (typeof first === "string") {
    const asset = assetColors[first];
    if (asset) return asset.dark ? { rgba: asset.light, dark: asset.dark } : { rgba: asset.light };
    return first === "AccentColor" ? { name: "accentColor" } : { name: "gray" };
  }
  return { name: "gray" };
}

export function withOpacity(c: ColorSpec, o: number): ColorSpec {
  if ("rgba" in c) {
    const out: ColorSpec = { rgba: [c.rgba[0], c.rgba[1], c.rgba[2], c.rgba[3] * o] };
    if (c.dark) out.dark = [c.dark[0], c.dark[1], c.dark[2], c.dark[3] * o];
    return out;
  }
  return { name: c.name, opacity: (c.opacity ?? 1) * o };
}

export function toFont(v: V | undefined): FontSpec | null {
  if (v === undefined || v === null) return null;
  if (isT(v, "font")) return v.spec;
  if (isT(v, "sym")) {
    if (TEXT_STYLES.has(v.name as TextStyle)) return { style: v.name as TextStyle };
    if (v.name === "system" || v.name === "custom") return fontCall(v.name, v.args ?? []);
  }
  return null;
}

export function fontCall(name: string, args: EvArg[]): FontSpec {
  const spec: FontSpec = {};
  const first = arg(args, null);
  if (name === "custom") {
    const size = arg(args, "size") ?? arg(args, "fixedSize");
    if (size !== undefined) spec.size = num(size);
    if (typeof first === "string") spec.custom = first;
    return spec;
  }
  if (isNum(first ?? null)) spec.size = num(first ?? 0);
  const size = arg(args, "size");
  if (size !== undefined) spec.size = num(size);
  if (isT(first ?? null, "sym") && TEXT_STYLES.has((first as { name: TextStyle }).name)) spec.style = (first as { name: TextStyle }).name;
  const weight = arg(args, "weight");
  if (isT(weight ?? null, "sym") && WEIGHTS.has((weight as { name: Weight }).name)) spec.weight = (weight as { name: Weight }).name;
  const design = arg(args, "design");
  if (isT(design ?? null, "sym")) spec.design = (design as { name: string }).name as FontSpec["design"];
  return spec;
}

export function fontMethod(spec: FontSpec, method: string, args: EvArg[]): FontSpec {
  const out = { ...spec };
  switch (method) {
    case "bold":
      out.weight = "bold";
      break;
    case "italic":
      out.italic = true;
      break;
    case "weight": {
      const w = arg(args, null);
      if (isT(w ?? null, "sym")) out.weight = (w as { name: Weight }).name;
      break;
    }
    case "monospaced":
    case "monospacedDigit":
      out.design = method === "monospaced" ? "monospaced" : out.design;
      break;
    case "smallCaps":
    case "leading":
    case "width":
      break;
  }
  return out;
}

export function toNumber(v: V | undefined): number | undefined {
  if (v === undefined || v === null) return undefined;
  if (isNum(v)) return num(v);
  if (isT(v, "sym") && v.name === "infinity") return Infinity;
  return undefined;
}

export function toLength(v: V | undefined): Length | undefined {
  const n = toNumber(v);
  if (n === undefined) return undefined;
  return Number.isFinite(n) ? n : "inf";
}

export function symName(v: V | undefined, fallback: string): string {
  if (isT(v ?? null, "sym")) return (v as { name: string }).name;
  if (typeof v === "string") return v;
  return fallback;
}

export function toShape(v: V | undefined): ShapeSpec | null {
  if (v === undefined || v === null) return null;
  if (isT(v, "sym")) {
    switch (v.name) {
      case "rect": {
        const r = toNumber(arg(v.args ?? [], "cornerRadius"));
        return r ? { shape: "roundedRect", radius: r } : { shape: "rect" };
      }
      case "circle":
        return { shape: "circle" };
      case "capsule":
        return { shape: "capsule" };
      case "ellipse":
        return { shape: "ellipse" };
      case "roundedRectangle":
        return { shape: "roundedRect", radius: toNumber(arg(v.args ?? [], "cornerRadius")) ?? 8 };
    }
    return null;
  }
  const nodes = nodesOf(v);
  if (nodes?.length === 1) return shapeOfNode(nodes[0]);
  return null;
}

export function shapeOfNode(n: ViewNode): ShapeSpec | null {
  switch (n.type) {
    case "Rectangle":
      return { shape: "rect" };
    case "RoundedRectangle":
      return { shape: "roundedRect", radius: Number(n.props.radius ?? 8) };
    case "Circle":
      return { shape: "circle" };
    case "Capsule":
      return { shape: "capsule" };
    case "Ellipse":
      return { shape: "ellipse" };
  }
  return null;
}

export function edges(v: V | undefined): Set<"top" | "leading" | "bottom" | "trailing"> {
  const all = new Set<"top" | "leading" | "bottom" | "trailing">(["top", "leading", "bottom", "trailing"]);
  if (v === undefined) return all;
  const list = Array.isArray(v) ? v : [v];
  const out = new Set<"top" | "leading" | "bottom" | "trailing">();
  for (const e of list) {
    const name = symName(e, "all");
    if (name === "all") return all;
    if (name === "horizontal") {
      out.add("leading");
      out.add("trailing");
    } else if (name === "vertical") {
      out.add("top");
      out.add("bottom");
    } else if (name === "top" || name === "bottom" || name === "leading" || name === "trailing") out.add(name);
  }
  return out;
}

function text(v: V | undefined): string {
  if (v === undefined || v === null) return "";
  const nodes = nodesOf(v);
  if (nodes) return nodes.map((n) => String(n.props.text ?? n.props.title ?? "")).join("");
  return describe(v);
}

function node(type: string, props: Record<string, unknown> = {}, extra: Partial<ViewNode> = {}): ViewNode {
  return { id: "", type, props, ...extra };
}

export function bindingOf(v: V | undefined): Extract<V, { t: "binding" }> | null {
  return isT(v ?? null, "binding") ? (v as Extract<V, { t: "binding" }>) : null;
}

function rangeOf(v: V | undefined): { min: number; max: number } | null {
  if (v === undefined || v === null) return null;
  if (isT(v, "range")) return { min: v.lo, max: v.closed ? v.hi : v.hi - 1 };
  if (isT(v, "tuple") && v.items.length === 2) return { min: num(v.items[0]), max: num(v.items[1]) };
  if (Array.isArray(v) && v.length === 2) return { min: num(v[0]), max: num(v[1]) };
  return null;
}

const SHAPES = new Set(["Rectangle", "RoundedRectangle", "Circle", "Capsule", "Ellipse", "UnevenRoundedRectangle", "ContainerRelativeShape"]);

const PASSTHROUGH = new Set(["Group", "AnyView", "ViewThatFits", "GlassEffectContainer", "TabSection", "EquatableView", "PhaseAnimator", "KeyframeAnimator"]);

const UNSUPPORTED: Record<string, string> = {
  SceneView: "model",
  SpriteView: "model",
  RealityView: "model",
  Model3D: "model",
  CameraView: "camera",
  SignInWithAppleButton: "button",
  PasteButton: "button",
  MultiDatePicker: "picker",
  StoreView: "store",
  SubscriptionStoreView: "store",
  ProductView: "store",
};

const MARKS = new Set(["BarMark", "LineMark", "AreaMark", "PointMark", "RuleMark", "RectangleMark", "SectorMark"]);

function plot(v: V | undefined): { label: string; kind: "n" | "s" | "d"; v: number | string } | undefined {
  if (v === undefined || v === null) return undefined;
  let label = "";
  let value: V = v;
  if (isT(v, "sym") && v.name === "value" && v.args?.length) {
    label = describe(v.args[0].value);
    value = v.args[1]?.value ?? null;
  }
  if (value === null) return undefined;
  if (isNum(value)) return { label, kind: "n", v: num(value) };
  if (isT(value, "date")) return { label, kind: "d", v: value.ms };
  return { label, kind: "s", v: describe(value) };
}

function extent(v: V | undefined): number | undefined {
  if (v === undefined || v === null) return undefined;
  if (isNum(v)) return num(v);
  if (isT(v, "sym") && v.args?.length && isNum(v.args[0].value)) return v.name === "ratio" ? -num(v.args[0].value) : num(v.args[0].value);
  return undefined;
}

export function isViewName(name: string): boolean {
  return VIEW_NAMES.has(name);
}

const VIEW_NAMES = new Set([
  "Text",
  "Image",
  "Label",
  "Button",
  "Toggle",
  "Slider",
  "Stepper",
  "TextField",
  "SecureField",
  "TextEditor",
  "Picker",
  "DatePicker",
  "ColorPicker",
  "ProgressView",
  "Link",
  "Spacer",
  "Divider",
  "VStack",
  "HStack",
  "ZStack",
  "LazyVStack",
  "LazyHStack",
  "LazyVGrid",
  "LazyHGrid",
  "Grid",
  "GridRow",
  "ScrollView",
  "List",
  "Form",
  "Section",
  "NavigationStack",
  "NavigationView",
  "NavigationSplitView",
  "NavigationLink",
  "TabView",
  "Tab",
  "Menu",
  "ShareLink",
  "DisclosureGroup",
  "GeometryReader",
  "EmptyView",
  "AsyncImage",
  "ContentUnavailableView",
  "LinearGradient",
  "RadialGradient",
  "AngularGradient",
  "ControlGroup",
  "GroupBox",
  "LabeledContent",
  "ScrollViewReader",
  "ToolbarItem",
  "ToolbarItemGroup",
  "ToolbarSpacer",
  "Chart",
  "Gauge",
  "EditButton",
  "RenameButton",
  ...MARKS,
  ...SHAPES,
  ...PASSTHROUGH,
  ...Object.keys(UNSUPPORTED),
]);

export function makeView(name: string, args: EvArg[], trailing: V[], ctx: Ctx): ViewNode[] | null {
  const first = arg(args, null);
  const content = () => ctx.build(trailing[0] ?? arg(args, "content"));
  const labeled = (label: string) => args.find((a) => a.label === label)?.value;
  if (PASSTHROUGH.has(name)) {
    if (name === "AnyView" || name === "EquatableView") return nodesOf(first ?? labeled("content") ?? null) ?? content();
    if (name === "ViewThatFits") {
      const choices = flattenGroups(content());
      const axes = labeled("in");
      return choices.length < 2 ? choices : [node("ViewThatFits", { axes: axes !== undefined && isT(axes, "sym") ? axes.name : "both" }, { children: choices })];
    }
    if (name === "PhaseAnimator" || name === "KeyframeAnimator") {
      const phases = Array.isArray(first) ? first : [];
      const start = labeled("initialValue") ?? phases[0] ?? null;
      return [node("Group", {}, { children: ctx.build(trailing[0] ?? labeled("content"), name === "PhaseAnimator" ? [start] : [null, start]) })];
    }
    return [node("Group", {}, { children: content() })];
  }
  if (UNSUPPORTED[name]) {
    ctx.note(name);
    return [node("Unsupported", { name, kind: UNSUPPORTED[name] })];
  }
  if (MARKS.has(name)) {
    const props: Record<string, unknown> = { mark: name.replace(/Mark$/, "").toLowerCase() };
    for (const key of ["x", "y", "xStart", "xEnd", "yStart", "yEnd", "angle"]) {
      const p = plot(labeled(key));
      if (p) props[key] = p;
    }
    const series = plot(labeled("series"));
    if (series) props.series = String(series.v);
    for (const key of ["width", "height", "innerRadius", "outerRadius", "angularInset"]) {
      const e = extent(labeled(key));
      if (e !== undefined) props[key] = e;
    }
    return [node("Mark", props)];
  }
  if (SHAPES.has(name)) {
    if (name === "RoundedRectangle" || name === "UnevenRoundedRectangle") {
      const r = toNumber(labeled("cornerRadius")) ?? toNumber(labeled("topLeadingRadius")) ?? 8;
      return [node("RoundedRectangle", { radius: r })];
    }
    return [node(name === "ContainerRelativeShape" ? "Rectangle" : name)];
  }
  switch (name) {
    case "Text": {
      const v = first ?? labeled("verbatim") ?? labeled("timerInterval");
      const style = labeled("format") ?? labeled("style");
      if (v !== undefined && v !== null && (style !== undefined || isT(v, "date")) && (isNum(v) || isT(v, "date"))) return [node("Text", { text: ctx.format(v, style) })];
      if (v !== undefined && v !== null && isT(v, "range")) return [node("Text", { text: `${v.lo} – ${v.hi}` })];
      return [node("Text", { text: text(v) })];
    }
    case "ToolbarItem":
    case "ToolbarItemGroup":
      return [node("ToolbarItem", { placement: symName(labeled("placement"), "automatic") }, { children: content() })];
    case "ToolbarSpacer":
      return [node("ToolbarItem", { placement: symName(labeled("placement"), "automatic") }, { children: [node("Spacer")] })];
    case "EditButton":
      return [attach(node("Button", { title: ctx.editing() ? "Done" : "Edit" }), { kind: "tap", run: ctx.editToggle() })];
    case "RenameButton":
      return [node("Button", { title: "Rename" })];
    case "Chart": {
      const marks = first !== undefined && first !== null && trailing[0] !== undefined ? forEachRows(first, trailing[0], ctx) : content();
      return [node("Chart", {}, { children: flattenGroups(marks).filter((m) => m.type === "Mark") })];
    }
    case "Gauge": {
      const r = rangeOf(labeled("in")) ?? { min: 0, max: 1 };
      const part = (label: string) => {
        const fn = labeled(label);
        return fn === undefined ? undefined : text({ t: "views", nodes: ctx.build(fn) });
      };
      const title = trailing[0] !== undefined ? text({ t: "views", nodes: ctx.build(trailing[0]) }) : part("label");
      return [node("Gauge", { value: num(labeled("value") ?? first ?? 0), min: r.min, max: r.max, title, current: part("currentValueLabel"), low: part("minimumValueLabel"), high: part("maximumValueLabel") })];
    }
    case "Image": {
      const system = labeled("systemName");
      if (system !== undefined) return [node("Image", { system: describe(system) })];
      if (typeof first === "string") return [node("Image", { name: first })];
      return [node("Image", { system: "photo" })];
    }
    case "AsyncImage":
      return [node("Image", { system: "photo" }, { mods: [{ m: "foreground", color: { name: "secondary" } }] })];
    case "Label": {
      const system = labeled("systemImage") ?? labeled("image");
      if (first !== undefined) return [node("Label", { title: text(first), system: system === undefined ? undefined : describe(system) })];
      const title = ctx.build(trailing[0] ?? labeled("title"));
      const icon = ctx.build(trailing[1] ?? labeled("icon"));
      return [node("Label", {}, { label: title, children: icon })];
    }
    case "Button":
    case "Menu":
    case "ShareLink": {
      const role = labeled("role");
      const titleArg = first !== undefined && !isT(first, "closure") ? first : undefined;
      const action = labeled("action") ?? labeled("primaryAction") ?? (titleArg !== undefined || labeled("label") === undefined ? trailing[0] : trailing[0]);
      let label: ViewNode[] | undefined;
      const labelFn = labeled("label") ?? (labeled("action") !== undefined ? trailing[0] : trailing.length > 1 ? trailing[1] : undefined);
      if (titleArg === undefined && labelFn !== undefined) label = ctx.build(labelFn);
      const system = labeled("systemImage");
      const props: Record<string, unknown> = {};
      if (titleArg !== undefined) props.title = text(titleArg);
      if (name === "ShareLink" && props.title === undefined && !label) props.title = "Share";
      if (role !== undefined) props.role = symName(role, "");
      if (system !== undefined && label === undefined) {
        label = [node("Label", { title: String(props.title ?? ""), system: describe(system) })];
        delete props.title;
      }
      if (ctx.watch && name === "Button") props.watchWide = true;
      if (name === "Menu") {
        const items = ctx.build(labeled("content") ?? trailing[0]);
        const menu = node("Button", { ...props, menu: true }, { ...(label ? { label } : {}), children: items });
        const primary = labeled("primaryAction");
        if (primary !== undefined) attach(menu, { kind: "tap", run: () => void ctx.call(primary, []) });
        return [menu];
      }
      const n = node("Button", props, label ? { label } : {});
      const fn = name === "Button" ? (titleArg !== undefined || labeled("action") !== undefined ? (labeled("action") ?? trailing[0]) : action) : undefined;
      if (fn !== undefined && (isT(fn, "closure") || isT(fn, "fn"))) attach(n, { kind: "tap", run: () => void ctx.call(fn, []) });
      return [n];
    }
    case "Toggle": {
      const b = bindingOf(labeled("isOn"));
      const label = first === undefined ? ctx.build(trailing[0]) : undefined;
      const n = node("Toggle", { isOn: !!b?.get(), title: first === undefined ? undefined : text(first) }, label?.length ? { label } : {});
      if (b) attach(n, { kind: "set", run: (v) => b.set(!!v) });
      return [n];
    }
    case "Slider": {
      const b = bindingOf(labeled("value"));
      const r = rangeOf(labeled("in")) ?? { min: 0, max: 1 };
      const step = toNumber(labeled("step"));
      const n = node("Slider", { value: num(b?.get() ?? 0), min: r.min, max: r.max, step });
      if (b) attach(n, { kind: "set", run: (v) => b.set(new Dbl(Number(v))) });
      return [n];
    }
    case "Stepper": {
      const b = bindingOf(labeled("value"));
      const r = rangeOf(labeled("in"));
      const step = toNumber(labeled("step")) ?? 1;
      const label = first === undefined ? ctx.build(trailing[0] ?? labeled("label")) : undefined;
      const n = node(
        "Stepper",
        { value: b ? num(b.get()) : 0, title: first === undefined ? undefined : text(first), min: r?.min, max: r?.max, step },
        label?.length ? { label } : {},
      );
      const inc = labeled("onIncrement");
      const dec = labeled("onDecrement");
      const clamp = (x: number) => (r ? Math.min(r.max, Math.max(r.min, x)) : x);
      attach(n, {
        kind: "step",
        inc: () => {
          if (inc !== undefined) ctx.call(inc, []);
          else if (b) b.set(retype(b.get(), clamp(num(b.get()) + step)));
        },
        dec: () => {
          if (dec !== undefined) ctx.call(dec, []);
          else if (b) b.set(retype(b.get(), clamp(num(b.get()) - step)));
        },
      });
      return [n];
    }
    case "TextField":
    case "SecureField":
    case "TextEditor": {
      const b = bindingOf(labeled("text") ?? labeled("value"));
      const type = name === "TextEditor" ? "TextField" : name;
      const n = node(type, { text: b ? describe(b.get()) : "", placeholder: text(first ?? "") });
      if (name === "TextEditor") n.props.editor = true;
      else if (symName(labeled("axis"), "") === "vertical") n.props.vertical = true;
      if (b) {
        const numeric = isNum(b.get());
        attach(n, {
          kind: "set",
          run: (v) => {
            if (!numeric) return b.set(String(v));
            const parsed = Number(String(v).replace(",", "."));
            if (Number.isFinite(parsed)) b.set(retype(b.get(), parsed));
          },
        });
      }
      return [n];
    }
    case "Picker": {
      const b = bindingOf(labeled("selection"));
      const items = ctx.build(trailing[0] ?? labeled("content"));
      const options = flattenGroups(items).map((item) => {
        const tagMod = item.mods?.find((m) => m.m === "tag") as Extract<Mod, { m: "tag" }> | undefined;
        const row = tagOf(item);
        const mods = item.mods?.filter((m) => m.m !== "tag");
        return { tag: tagMod?.value ?? (row === undefined ? null : jsonOf(row)), label: [{ ...item, mods }] };
      });
      const current = b ? jsonOf(b.get()) : null;
      const n = node("Picker", { title: text(first ?? ""), selection: current, options });
      if (b) {
        const original = b.get();
        attach(n, {
          kind: "set",
          run: (v) => {
            const source = flattenGroups(items).find((it) => (it.mods?.find((m) => m.m === "tag") as Extract<Mod, { m: "tag" }> | undefined)?.value === v);
            const raw = source ? (source as Tagged)[TAG] : undefined;
            b.set(raw !== undefined ? raw : isNum(original) ? retype(original, Number(v)) : (v as V));
          },
        });
      }
      return [n];
    }
    case "DatePicker": {
      const selection = bindingOf(labeled("selection"))?.get();
      const parts = JSON.stringify(labeled("displayedComponents") ?? null);
      const day = !/hourAndMinute|hourMinute/.test(parts) || /"date"/.test(parts);
      const hour = parts === "null" || /hourAndMinute|hourMinute/.test(parts);
      const part = (label: string, name: string) => ({ label, value: { t: "sym" as const, name } });
      const shown = (date: string, time: string) => (selection !== undefined && selection !== null && isT(selection, "date") ? ctx.format(selection, { t: "sym", name: "__parts", args: [part("date", date), part("time", time)] }) : date === "omitted" ? "9:41 AM" : "Jan 1, 2026");
      const pill = (value: string) => node("Text", { text: value }, { mods: [{ m: "padding", top: 6, leading: 11, bottom: 6, trailing: 11 }, { m: "background", color: { name: "systemFill", opacity: 0.6 }, shape: { shape: "capsule" } }] });
      const title = first !== undefined ? [node("Text", { text: text(first) })] : ctx.build(trailing[0] ?? labeled("label"));
      return [node("HStack", { alignment: "center", spacing: 6 }, { children: [...title, node("Spacer"), ...(day ? [pill(shown("abbreviated", "omitted"))] : []), ...(hour ? [pill(shown("omitted", "shortened"))] : [])] })];
    }
    case "ColorPicker": {
      const selection = bindingOf(labeled("selection"))?.get();
      const shown = name === "ColorPicker" ? "●" : selection !== undefined && selection !== null && isT(selection, "date") ? ctx.format(selection, { t: "sym", name: "__parts", args: [{ label: "date", value: { t: "sym", name: "abbreviated" } }, { label: "time", value: { t: "sym", name: "omitted" } }] }) : "1 Jan 2026";
      const tint = name === "ColorPicker" && selection !== undefined ? toColor(selection ?? undefined, ctx.scheme) : null;
      const title = first !== undefined ? [node("Text", { text: text(first) })] : ctx.build(trailing[0] ?? labeled("label"));
      return [node("HStack", { alignment: "center" }, { children: [...title, node("Spacer"), node("Text", { text: shown }, { mods: [{ m: "foreground", color: tint ?? { name: "accentColor" } }] })] })];
    }
    case "ProgressView": {
      const value = labeled("value");
      const total = labeled("total");
      return [node("ProgressView", { value: value === undefined ? undefined : num(value), total: total === undefined ? 1 : num(total), title: first === undefined ? undefined : text(first) })];
    }
    case "Link":
      return [node("Link", { title: text(first ?? ""), url: describe(labeled("destination") ?? "") })];
    case "Spacer":
      return [node("Spacer", { minLength: toNumber(labeled("minLength")) })];
    case "Divider":
      return [node("Divider")];
    case "EmptyView":
      return [];
    case "VStack":
    case "LazyVStack":
    case "Grid":
      return [node(name === "LazyVStack" ? "LazyVStack" : "VStack", { alignment: symName(labeled("alignment"), "center"), spacing: toNumber(labeled("spacing") ?? labeled("verticalSpacing")) }, { children: content() })];
    case "HStack":
    case "LazyHStack":
    case "GridRow":
      return [node(name === "LazyHStack" ? "LazyHStack" : "HStack", { alignment: symName(labeled("alignment"), "center"), spacing: toNumber(labeled("spacing")) }, { children: content() })];
    case "ZStack":
      return [node("ZStack", { alignment: symName(labeled("alignment"), "center") }, { children: content() })];
    case "LazyVGrid":
    case "LazyHGrid": {
      const cols = labeled("columns") ?? labeled("rows");
      const count = Array.isArray(cols) ? Math.max(1, cols.length) : 2;
      return [node("LazyVGrid", { columns: count, spacing: toNumber(labeled("spacing")) }, { children: content() })];
    }
    case "ScrollView":
    case "ScrollViewReader": {
      const axis = symName(first, "vertical");
      return [node("ScrollView", { axis: axis === "horizontal" ? "horizontal" : "vertical" }, { children: name === "ScrollViewReader" ? ctx.build(trailing[0], [null]) : content() })];
    }
    case "List":
    case "Form": {
      const rowFn = trailing[0] ?? labeled("rowContent");
      const listed = first !== undefined && rowFn !== undefined;
      const rows = listed ? forEachRows(first as V, rowFn, ctx, labeled("id")) : content();
      const selection = bindingOf(labeled("selection"));
      const children = selection ? selectable(rows, selection, ctx) : rows;
      return [node(name, ctx.editing() ? { editing: true } : {}, { children })];
    }
    case "Section": {
      const headerFn = labeled("header");
      const footerFn = labeled("footer");
      const props: Record<string, unknown> = {};
      let label: ViewNode[] | undefined;
      if (typeof first === "string" || nodesOf(first ?? null)) props.header = text(first);
      if (headerFn !== undefined) {
        if (typeof headerFn === "string") props.header = headerFn;
        else label = isT(headerFn, "closure") ? ctx.build(headerFn) : (nodesOf(headerFn) ?? undefined);
      }
      if (footerFn !== undefined) props.footer = isT(footerFn, "closure") ? text({ t: "views", nodes: ctx.build(footerFn) }) : text(footerFn);
      const named = (l: string) => trailing.length > 1 ? undefined : l;
      void named;
      return [node("Section", props, { children: ctx.build(trailing[0] ?? labeled("content")), ...(label ? { label } : {}) })];
    }
    case "TabView": {
      const tabs = flattenGroups(content());
      const selection = bindingOf(labeled("selection"));
      if (!selection) return [node("TabView", {}, { children: tabs })];
      const current = selection.get();
      const index = tabs.findIndex((tab) => {
        const value = tagOf(tab);
        return value !== undefined && equals(value, current);
      });
      return [
        attach(node("TabView", { selected: Math.max(0, index) }, { children: tabs }), {
          kind: "set",
          run: (v) => {
            const tab = tabs[Number(v)];
            const value = tab ? tagOf(tab) : undefined;
            if (value !== undefined) selection.set(value);
          },
        }),
      ];
    }
    case "Tab": {
      const role = symName(labeled("role"), "");
      const title = first === undefined && role === "search" ? "Search" : text(first ?? "");
      const system = labeled("systemImage") ?? (role === "search" ? "magnifyingglass" : undefined);
      const body = content();
      const tab: Tagged = node("Group", role ? { role } : {}, { children: body, mods: [{ m: "tabItem", label: [node("Label", { title, system: system === undefined ? undefined : describe(system) })] }] });
      const value = labeled("value");
      if (value !== undefined) tab[TAG] = value;
      return [tab];
    }
    case "DisclosureGroup":
    case "GroupBox":
    case "ControlGroup": {
      const title = first !== undefined ? text(first) : undefined;
      const body = content();
      const header = title !== undefined ? [node("Text", { text: title }, { mods: [{ m: "font", font: { style: "headline" } }] })] : [];
      return [node("VStack", { alignment: "leading", spacing: 8 }, { children: [...header, ...body], mods: name === "GroupBox" ? [{ m: "padding", top: 12, leading: 12, bottom: 12, trailing: 12 }, { m: "background", color: { name: "secondarySystemBackground" }, shape: { shape: "roundedRect", radius: 10 } }] : [] })];
    }
    case "LabeledContent": {
      const value = labeled("value") ?? arg(args, null, 1);
      const label = first !== undefined ? [node("Text", { text: text(first) })] : ctx.build(labeled("label"));
      const trailingView = trailing[0] !== undefined ? ctx.build(trailing[0]) : [node("Text", { text: text(value ?? "") }, { mods: [{ m: "foreground", color: { name: "secondary" } }] })];
      return [node("HStack", { alignment: "center" }, { children: [...label, node("Spacer"), ...trailingView] })];
    }
    case "ContentUnavailableView": {
      const system = labeled("systemImage");
      const desc = labeled("description");
      const children: ViewNode[] = [];
      if (first === undefined && trailing[0] !== undefined) {
        const head = ctx.build(trailing[0]).map((n) => ({ ...n, mods: [...(n.mods ?? []), { m: "font" as const, font: { style: "title2" as const, weight: "bold" as const } }] }));
        const detail = ctx.build(desc).map((n) => ({ ...n, mods: [...(n.mods ?? []), { m: "foreground" as const, color: { name: "secondary" } }, { m: "align" as const, value: "center" as const }] }));
        return [node("VStack", { alignment: "center", spacing: 12 }, { children: [...head, ...detail, ...ctx.build(labeled("actions"))], mods: [{ m: "padding", top: 16, leading: 16, bottom: 16, trailing: 16 }, { m: "frame", maxWidth: "inf", maxHeight: "inf" }] })];
      }
      if (system !== undefined) children.push(node("Image", { system: describe(system) }, { mods: [{ m: "font", font: { size: 48 } }, { m: "foreground", color: { name: "secondary" } }] }));
      children.push(node("Text", { text: text(first ?? "") }, { mods: [{ m: "font", font: { style: "title2", weight: "bold" } }] }));
      if (desc !== undefined) children.push(node("Text", { text: text(desc) }, { mods: [{ m: "foreground", color: { name: "secondary" } }, { m: "align", value: "center" }] }));
      return [node("VStack", { alignment: "center", spacing: 12 }, { children, mods: [{ m: "padding", top: 16, leading: 16, bottom: 16, trailing: 16 }, { m: "frame", maxWidth: "inf", maxHeight: "inf" }] })];
    }
    case "LinearGradient":
    case "RadialGradient":
    case "AngularGradient": {
      return [node("Color", { color: gradientOf(name, args, ctx.scheme) ?? { name: "accentColor" } })];
    }
  }
  return null;
}

export function flattenGroups(nodes: ViewNode[]): ViewNode[] {
  return nodes.flatMap((n) => (n.type === "Group" && !n.mods?.length ? flattenGroups(n.children ?? []) : [n]));
}

export function retype(original: V, value: number): V {
  return original instanceof Dbl ? new Dbl(value) : Math.round(value);
}

export function forEachRows(data: V, fn: V | undefined, ctx: Ctx, id?: V): ViewNode[] {
  const out: ViewNode[] = [];
  const items = sequence(data);
  const base = ctx.rowBase();
  items.slice(0, 500).forEach((item, index) => {
    for (const n of ctx.row(item, index, base, id, fn)) out.push(n);
  });
  if (items.length > 500) ctx.note("ForEach: first 500 rows");
  return out;
}

export function rowNode(n: ViewNode, value: V, index: number): ViewNode {
  const out: Tagged = { ...n };
  out[ROW] = { value, index };
  return out;
}

export const KEY = Symbol("key");

export function keyedNode(n: ViewNode, key: string): ViewNode {
  return { ...n, [KEY]: key } as ViewNode;
}

export const keyOfNode = (n: ViewNode): string | undefined => (n as { [KEY]?: string })[KEY];

function eachRow(nodes: ViewNode[], change: (n: ViewNode) => ViewNode): ViewNode[] {
  return nodes.map((n) => ((n.type === "Section" || n.type === "Group") && tagOf(n) === undefined ? { ...n, children: eachRow(n.children ?? [], change) } : change(n)));
}

function selectable(rows: ViewNode[], selection: Extract<V, { t: "binding" }>, ctx: Ctx): ViewNode[] {
  const current = selection.get();
  const many = Array.isArray(current);
  const editing = ctx.editing();
  ctx.choose(
    () => {
      const now = selection.get();
      return Array.isArray(now) ? now.length > 0 : now !== null;
    },
    () => selection.set(many ? [] : null),
  );
  return eachRow(rows, (n) => {
    const value = tagOf(n);
    if (value === undefined) return n;
    const on = many ? current.some((x) => equals(x, value)) : current !== null && equals(current, value);
    const mod = attach(
      { m: "select" as const, event: "", on },
      {
        kind: "tap",
        run: () => {
          const now = selection.get();
          if (!Array.isArray(now)) selection.set(value);
          else if (!editing) selection.set([value]);
          else selection.set(now.some((x) => equals(x, value)) ? now.filter((x) => !equals(x, value)) : [...now, value]);
        },
      },
    );
    return { ...n, mods: [...(n.mods ?? []), mod] };
  });
}

function closing(n: ViewNode, close: () => void): ViewNode {
  if (n.type === "Button") {
    const inner = handlerOf(n);
    return attach(
      { ...n },
      {
        kind: "tap",
        run: () => {
          if (inner?.kind === "tap") inner.run();
          close();
        },
      },
    );
  }
  return n.children?.length ? { ...n, children: n.children.map((c) => closing(c, close)) } : n;
}

function legacyButton(v: V | undefined, ctx: Ctx): ViewNode | null {
  if (v === undefined || v === null || !isT(v, "sym")) return null;
  const args = v.args ?? [];
  const label = args.find((a) => a.label === null)?.value;
  const action = args.find((a) => a.label === "action" || a.label === "trailing")?.value;
  const role = v.name === "destructive" || v.name === "cancel" ? v.name : undefined;
  const title = label !== undefined && !isT(label, "closure") ? text(label) : v.name === "cancel" ? "Cancel" : "OK";
  const n = node("Button", role ? { title, role } : { title });
  if (action !== undefined && action !== null) attach(n, { kind: "tap", run: () => void ctx.call(action, []) });
  return n;
}

type Present = Extract<Mod, { m: "present" }>;

function presentation(name: string, args: EvArg[], trailing: V[], ctx: Ctx): Present | null {
  const labeled = (label: string) => args.find((a) => a.label === label)?.value;
  const flag = bindingOf(labeled("isPresented"));
  const item = bindingOf(labeled("item"));
  const binding = item ?? flag;
  if (!binding) return null;
  const current = binding.get();
  const shown = item ? current !== null && current !== undefined : current === true;
  if (!shown) return null;
  const close = () => binding.set(item ? null : false);
  const finish = (mod: Present): Present => attach(mod, { kind: "tap", run: close });
  const bye = labeled("onDismiss");
  if (name === "sheet" || name === "fullScreenCover" || name === "popover") {
    const kind = name === "sheet" ? "sheet" : name === "popover" ? "popover" : "cover";
    const view = ctx.present(kind, trailing[0] ?? labeled("content"), item ? [current] : [], close, bye);
    return finish({ m: "present", kind, event: "", view });
  }
  const kind = name === "alert" ? "alert" : "dialog";
  const lead = args.find((a) => a.label === null)?.value;
  const presenting = labeled("presenting");
  const given = presenting !== undefined && presenting !== null ? [presenting] : item ? [current] : [];
  if (lead === undefined && labeled("actions") === undefined && labeled("error") === undefined && trailing[0] !== undefined) {
    const made = ctx.call(trailing[0], given);
    if (made !== null && isT(made, "tuple")) {
      const part = (label: string) => (made.labels.includes(label) ? made.items[made.labels.indexOf(label)] : undefined);
      const listed = part("buttons");
      const buttons = (Array.isArray(listed) ? listed : [part("primaryButton"), part("secondaryButton"), part("dismissButton")]).map((b) => legacyButton(b, ctx)).filter((b): b is ViewNode => !!b);
      const message = part("message");
      return finish({ m: "present", kind, event: "", title: text(part("title")), view: buttons.map((b) => closing(b, close)), ...(message !== undefined && message !== null ? { message: [node("Text", { text: text(message) })] } : {}) });
    }
  }
  const failure = labeled("error");
  const title = failure !== undefined ? ctx.failure(failure) : text(lead);
  const visible = kind === "alert" || symName(labeled("titleVisibility"), "automatic") === "visible";
  const actionsFn = labeled("actions") ?? trailing[0];
  const buttons = ctx.present(kind, actionsFn, given, close, undefined).map((n) => closing(n, close));
  const messageFn = labeled("message") ?? (labeled("actions") === undefined ? trailing[1] : trailing[0]);
  const message = messageFn === undefined ? [] : isT(messageFn, "closure") ? ctx.build(messageFn, given) : (nodesOf(messageFn) ?? []);
  return finish({ m: "present", kind, event: "", ...(visible && title ? { title } : {}), view: buttons, ...(message.length ? { message } : {}) });
}

function gestureMods(parts: GesturePart[]): Mod[] {
  return parts.map((p) => attach({ m: "gesture" as const, kind: p.kind, event: "", min: p.min, duration: p.duration, count: p.count }, { kind: "set", run: (v) => p.run(v as GestureSample) }));
}

function spotOf(at: unknown): V {
  const p = (at ?? {}) as { x?: number; y?: number };
  return { t: "tuple", items: [new Dbl(p.x ?? 0), new Dbl(p.y ?? 0)], labels: ["x", "y"] };
}

export function sequence(v: V): V[] {
  if (v === null || v === undefined) return [];
  if (Array.isArray(v)) return v;
  if (isT(v, "range")) {
    const out: V[] = [];
    const end = rangeEnd(v);
    for (let i = Number.isFinite(v.lo) ? v.lo : 0; i < end && out.length < 100000; i++) out.push(i);
    return out;
  }
  if (isT(v, "binding")) {
    const arr = v.get();
    if (!Array.isArray(arr)) return [];
    return arr.map((_x, i) => ({
      t: "binding" as const,
      get: () => {
        const cur = v.get();
        return Array.isArray(cur) ? cur[i] : null;
      },
      set: (x: V) => {
        const cur = v.get();
        if (!Array.isArray(cur)) return;
        const next = cur.slice();
        next[i] = x;
        v.set(next);
      },
    }));
  }
  if (isT(v, "dict")) return [...v.m.values()].map(([k, x]) => ({ t: "tuple", items: [k, x], labels: ["key", "value"] }));
  if (typeof v === "string") return [...v];
  if (isT(v, "tuple")) return v.items;
  return [];
}

const IGNORED = new Set([
  "id",
  "accessibilityLabel",
  "accessibilityHint",
  "accessibilityIdentifier",
  "accessibilityHidden",
  "accessibilityElement",
  "accessibilityAddTraits",
  "accessibilityValue",
  "help",
  "keyboardType",
  "textInputAutocapitalization",
  "autocapitalization",
  "autocorrectionDisabled",
  "disableAutocorrection",
  "submitLabel",
  "focused",
  "onSubmit",
  "onAppear",
  "onDisappear",
  "task",
  "onChange",
  "onReceive",
  "toolbarBackground",
  "toolbarColorScheme",
  "toolbarRole",
  "toolbarTitleDisplayMode",
  "environment",
  "environmentObject",
  "modelContainer",
  "symbolRenderingMode",
  "labelStyle",
  "datePickerStyle",
  "progressViewStyle",
  "gaugeStyle",
  "menuStyle",
  "indexViewStyle",
  "listSectionSeparator",
  "scrollIndicators",
  "scrollDismissesKeyboard",
  "scrollTargetBehavior",
  "scrollTargetLayout",
  "scrollPosition",
  "statusBarHidden",
  "persistentSystemOverlays",
  "allowsHitTesting",
  "contentShape",
  "truncationMode",
  "allowsTightening",
  "formStyle",
  "previewLayout",
  "previewDevice",
  "previewDisplayName",
  "previewInterfaceOrientation",
  "manageSubscriptionsSheet",
  "refundRequestSheet",
  "offerCodeRedemption",
  "dynamicTypeSize",
  "sensoryFeedback",
  "tabItemBadge",
  "privacySensitive",
  "drawingGroup",
  "compositingGroup",
  "geometryGroup",
  "coordinateSpace",
  "draggable",
  "dropDestination",
  "onDrag",
  "onDrop",
  "onHover",
  "hoverEffect",
  "preferredColorSchemeIfAvailable",
  "defaultScrollAnchor",
  "multilineTextAlignmentIfAvailable",
  "luminanceToAlpha",
  "flipsForRightToLeftLayoutDirection",
  "imageScaleIfAvailable",
  "foregroundStyleIfAvailable",
  "dynamicTypeSizeIfAvailable",
  "chartXAxis",
  "chartYAxis",
  "chartYScale",
  "chartXScale",
  "chartLegend",
  "chartForegroundStyleScale",
  "chartPlotStyle",
  "interpolationMethod",
  "foregroundStyleBy",
  "symbolSize",
  "annotation",
  "scrollClipDisabled",
  "scrollBounceBehavior",
  "onGeometryChange",
  "onScrollGeometryChange",
  "springLoadingBehavior",
  "focusable",
  "focusEffectDisabled",
  "defersSystemGestures",
  "onContinuousHover",
  "onKeyPress",
  "fileImporter",
  "fileExporter",
  "photosPicker",
  "inspector",
  "navigationSplitViewStyle",
  "navigationSplitViewColumnWidth",
  "tableStyle",
  "safeAreaPaddingIfAvailable",
  "textSelection",
  "privacySensitiveIfAvailable",
  "frameIfAvailable",
]);

const BUTTON_STYLES = new Set(["borderedProminent", "bordered", "plain", "borderless", "automatic", "glass", "glassProminent", "custom"]);

const SILENT =
  /^(on[A-Z]|accessibility|scroll[A-Z]|presentation[A-Z]|toolbar[A-Z]|navigation[A-Z]|search[A-Z]|focus|keyboard|submit|writingTools|symbol[A-Z]|list[A-Z]|chart[A-Z]|map[A-Z]|glassEffect[A-Z]|sensory|default[A-Z]|interactive|widget|activity|handles|userActivity|defers|persistent|statusBar|grid[A-Z]|deleteDisabled|moveDisabled|selectionDisabled|labelsHidden|menu[A-Z]|tabBar[A-Z]|tabView[A-Z]|matched|backgroundExtension|typesetting|invalidatable|popoverTip|tip[A-Z]|textContentType|textInput|speech|dialog[A-Z]|fileDialog|inspector[A-Z]|window[A-Z]|commands|handGesture|digitalCrown|privacy|redacted|transaction|transformEffect|projectionEffect|layoutValue|safeArea[A-Z]|containerValue|preference|anchorPreference|backgroundPreferenceValue|overlayPreferenceValue|coordinateSpace|sectionActions|springLoading|dropDestination|draggable|itemProvider|exportable|importable|copyable|cuttable|pasteDestination)/;

function relabel(n: ViewNode, style: string): ViewNode {
  if (n.type === "Label") return { ...n, props: { ...n.props, labelStyle: style } };
  if (!n.children?.length && !n.label?.length) return n;
  return { ...n, children: n.children?.map((c) => relabel(c, style)), label: n.label?.map((c) => relabel(c, style)) };
}

function setProp(nodes: ViewNode[], type: string, key: string, value: unknown): ViewNode[] {
  return nodes.map((n) => (n.type === type ? { ...n, props: { ...n.props, [key]: value } } : n));
}

function degreesOf(v: V | undefined): number {
  if (v === undefined || v === null) return 0;
  if (isNum(v)) return num(v);
  if (isT(v, "sym")) {
    const a = num(v.args?.[0]?.value ?? 0);
    return v.name === "radians" ? (a * 180) / Math.PI : a;
  }
  return 0;
}

export function applyMod(nodes: ViewNode[], name: string, args: EvArg[], trailing: V[], ctx: Ctx): ViewNode[] | null {
  const first = arg(args, null);
  const labeled = (label: string) => args.find((a) => a.label === label)?.value;
  if (nodes[0]?.type === "WidgetConfig") {
    if (name === "supportedFamilies") return setProp(nodes, "WidgetConfig", "families", args.flatMap((a) => (Array.isArray(a.value) ? a.value : [a.value])).map((v) => symName(v, "")));
    if (name === "contentMarginsDisabled") return setProp(nodes, "WidgetConfig", "bleed", true);
    if (name === "configurationDisplayName") return setProp(nodes, "WidgetConfig", "name", text(first ?? ""));
    return nodes;
  }
  const push = (mod: Mod) => nodes.map((n) => ({ ...n, mods: [...(n.mods ?? []), mod] }));
  const once = (mod: Mod) => (nodes.length ? nodes.map((n, i) => (i === 0 ? { ...n, mods: [...(n.mods ?? []), mod] } : n)) : [node("Group", {}, { children: [node("Color", { color: { name: "clear" } }, { mods: [{ m: "frame", width: 0, height: 0 }] })], mods: [mod] })]);
  const sheetStyle = (style: Omit<Extract<Mod, { m: "sheetStyle" }>, "m">) => once({ m: "sheetStyle", ...style });
  const sides = (amount: number, at: V | undefined) => {
    const set = edges(at);
    return { top: set.has("top") ? amount : 0, leading: set.has("leading") ? amount : 0, bottom: set.has("bottom") ? amount : 0, trailing: set.has("trailing") ? amount : 0 };
  };
  const barsOf = (list: EvArg[]) => {
    const at = list.findIndex((a) => a.label === "for");
    const names = at < 0 ? ["navigationBar"] : list.slice(at).map((a) => symName(a.value, ""));
    return { ...(names.some((n) => /navigationBar|automatic/.test(n)) ? { nav: true } : {}), ...(names.includes("tabBar") ? { tab: true } : {}) };
  };
  switch (name) {
    case "kerning":
    case "tracking":
      return push({ m: "track", value: num(first ?? 0) });
    case "fontWidth": {
      const width = symName(first, "standard");
      return push({ m: "track", value: width === "compressed" ? -1.3 : width === "condensed" ? -0.7 : width === "expanded" ? 1 : 0 });
    }
    case "baselineOffset":
      return push({ m: "baseline", value: num(first ?? 0) });
    case "monospacedDigit":
      return push({ m: "digits" });
    case "minimumScaleFactor":
      return push({ m: "shrink", value: Math.max(0.05, Math.min(1, num(first ?? 1))) });
    case "fixedSize": {
      const x = labeled("horizontal");
      const y = labeled("vertical");
      return push({ m: "fixed", x: x === undefined ? y === undefined : x === true, y: y === undefined ? x === undefined : y === true });
    }
    case "layoutPriority":
      return push({ m: "priority", value: num(first ?? 0) });
    case "zIndex":
      return push({ m: "z", value: num(first ?? 0) });
    case "blendMode":
      return push({ m: "blend", value: symName(first, "normal") });
    case "colorMultiply": {
      const c = toColor(first, ctx.scheme);
      return c ? push({ m: "multiply", color: c }) : nodes;
    }
    case "redacted":
      return push({ m: "redacted" });
    case "unredacted":
      return nodes.map((n) => ({ ...n, mods: n.mods?.filter((m) => m.m !== "redacted") }));
    case "mask": {
      const view = trailing[0] !== undefined ? ctx.build(trailing[0]) : (nodesOf(first ?? null) ?? []);
      return view.length ? push({ m: "mask", view }) : nodes;
    }
    case "containerRelativeFrame": {
      const set = edges(first);
      const count = Math.max(1, num(labeled("count") ?? 1));
      const span = num(labeled("span") ?? 1);
      const gap = num(labeled("spacing") ?? 0);
      const fn = trailing[0];
      const measure = (axis: string) => {
        if (fn === undefined) return { scale: span / count, plus: gap * (span - 1) - (gap * (count - 1) * span) / count };
        const at = (size: number) => num(ctx.call(fn, [new Dbl(size), { t: "sym", name: axis }]));
        const plus = at(0);
        return { scale: (at(1000) - plus) / 1000, plus };
      };
      const mod: Extract<Mod, { m: "relative" }> = { m: "relative", alignment: symName(labeled("alignment"), "center") };
      if (set.has("leading")) mod.x = measure("horizontal");
      if (set.has("top")) mod.y = measure("vertical");
      return push(mod);
    }
    case "safeAreaPadding":
    case "contentMargins": {
      const bare = isNum(first ?? null);
      const pad = sides(num((bare ? first : arg(args, null, 1)) ?? 16), bare ? undefined : first);
      if (name === "contentMargins" && symName(labeled("for"), "") === "scrollIndicators") return nodes;
      return nodes.map((n) => ({ ...n, mods: [...(n.mods ?? []), /^(ScrollView|List|Form)$/.test(n.type) ? { m: "contentPad" as const, ...pad } : { m: "padding" as const, ...pad }] }));
    }
    case "scenePadding":
      return push({ m: "padding", ...sides(16, first) });
    case "listRowSpacing":
      return push({ m: "listGap", row: num(first ?? 0) });
    case "listSectionSpacing":
      return push({ m: "listGap", section: isNum(first ?? null) ? num(first ?? 0) : symName(first, "default") === "compact" ? 10 : 18 });
    case "headerProminence":
      return symName(first, "standard") === "increased" ? push({ m: "prominent" }) : nodes;
    case "buttonBorderShape": {
      const args = first !== null && isT(first ?? null, "sym") ? (first as Extract<V, { t: "sym" }>).args : undefined;
      const radius = toNumber(args?.[0]?.value);
      return push({ m: "borderShape", value: symName(first, "automatic"), ...(radius === undefined ? {} : { radius }) });
    }
    case "toggleStyle":
      return push({ m: "toggleStyle", value: symName(first, "switch") });
    case "labelsHidden":
      return push({ m: "labelsHidden" });
    case "symbolVariant":
      return push({ m: "symbolVariant", value: symName(first, "none") });
    case "listItemTint": {
      const c = toColor(first, ctx.scheme);
      return c ? push({ m: "tint", color: c }) : nodes;
    }
    case "navigationBarHidden":
      return first === false ? nodes : push({ m: "bars", nav: true });
    case "navigationBarBackButtonHidden":
      return first === false ? nodes : push({ m: "bars", back: true });
    case "toolbarVisibility":
      return symName(first, "automatic") === "hidden" ? push({ m: "bars", ...barsOf(args) }) : nodes;
    case "navigationSubtitle":
      return push({ m: "subtitle", text: text(first ?? "") });
    case "sheet":
    case "fullScreenCover":
    case "popover":
    case "alert":
    case "confirmationDialog":
    case "actionSheet": {
      const mod = presentation(name === "actionSheet" ? "confirmationDialog" : name, args, trailing, ctx);
      return mod ? once(mod) : nodes;
    }
    case "presentationDetents": {
      const list = Array.isArray(first) ? first : [];
      const detents = list.map((d): number | "medium" | "large" | { fraction: number } => {
        if (d === null || !isT(d, "sym")) return "large";
        const amount = num(d.args?.[0]?.value ?? 0);
        return d.name === "height" ? amount : d.name === "fraction" ? { fraction: amount } : d.name === "medium" ? "medium" : "large";
      });
      return detents.length ? sheetStyle({ detents }) : nodes;
    }
    case "presentationDragIndicator":
      return symName(first, "automatic") === "automatic" ? nodes : sheetStyle({ grabber: symName(first, "") === "visible" });
    case "presentationCornerRadius":
      return first === undefined || first === null ? nodes : sheetStyle({ radius: num(first) });
    case "presentationBackground": {
      if (first !== undefined && first !== null && isT(first, "sym") && MATERIALS.has(first.name)) return sheetStyle({ material: first.name.replace(/Material$/, "") });
      const color = toColor(first, ctx.scheme);
      return color ? sheetStyle({ color }) : nodes;
    }
    case "presentationCompactAdaptation":
      return symName(first, "") === "popover" || symName(first, "") === "none" ? sheetStyle({ popover: true }) : nodes;
    case "interactiveDismissDisabled":
      return first === false ? nodes : sheetStyle({ locked: true });
    case "contextMenu": {
      const view = ctx.build(trailing[0] ?? labeled("menuItems"));
      if (!view.length) return nodes;
      const shown = labeled("preview");
      return push({ m: "menu", view, ...(shown !== undefined ? { preview: ctx.build(shown) } : {}) });
    }
    case "swipeActions": {
      const view = ctx.build(trailing[0] ?? labeled("content"));
      if (!view.length) return nodes;
      return push({ m: "swipe", edge: symName(labeled("edge"), "trailing") === "leading" ? "leading" : "trailing", full: labeled("allowsFullSwipe") !== false, view });
    }
    case "onDelete": {
      const fn = labeled("perform") ?? trailing[0] ?? first;
      if (fn === undefined || fn === null) return nodes;
      return nodes.map((n) => {
        const row = (n as Tagged)[ROW];
        if (!row) return n;
        const button = attach(node("Button", { title: "Delete", role: "destructive" }), { kind: "tap", run: () => void ctx.call(fn, [[row.index]]) });
        return { ...n, mods: [...(n.mods ?? []), { m: "swipe" as const, edge: "trailing" as const, full: true, view: [button], remove: true }] };
      });
    }
    case "onMove": {
      const fn = labeled("perform") ?? trailing[0] ?? first;
      if (fn === undefined || fn === null) return nodes;
      return nodes.map((n) => {
        const row = (n as Tagged)[ROW];
        if (!row) return n;
        const mod = attach({ m: "move" as const, event: "", index: row.index }, { kind: "set", run: (to) => void ctx.call(fn, [[row.index], Number(to)]) });
        return { ...n, mods: [...(n.mods ?? []), mod] };
      });
    }
    case "refreshable": {
      const fn = trailing[0] ?? labeled("action");
      if (fn === undefined) return nodes;
      return nodes.map((n) => ({ ...n, mods: [...(n.mods ?? []), attach({ m: "refresh" as const, event: "" }, { kind: "tap", run: () => void ctx.call(fn, []) })] }));
    }
    case "gesture":
    case "simultaneousGesture":
    case "highPriorityGesture": {
      const mods = gestureMods(gestureParts(first, { call: ctx.call, update: ctx.update }));
      return mods.length ? nodes.map((n) => ({ ...n, mods: [...(n.mods ?? []), ...mods] })) : nodes;
    }
    case "onLongPressGesture": {
      const fn = labeled("perform") ?? trailing[0];
      if (fn === undefined) return nodes;
      const pressing = labeled("onPressingChanged") ?? labeled("pressing");
      const duration = labeled("minimumDuration");
      const mods = gestureMods([pressPart(duration === undefined ? 0.5 : num(duration), () => void ctx.call(fn, []), pressing === undefined ? undefined : (on) => void ctx.call(pressing, [on]))]);
      return nodes.map((n) => ({ ...n, mods: [...(n.mods ?? []), ...mods] }));
    }
    case "tabViewStyle":
      return setProp(nodes, "TabView", "style", symName(first, "automatic"));
    case "toolbar": {
      if (symName(first, "") === "hidden") return push({ m: "bars", ...barsOf(args) });
      const fn = trailing[0] ?? labeled("content");
      if (fn === undefined || !isT(fn, "closure")) return nodes;
      const items = flattenGroups(ctx.build(fn)).map((n) => (n.type === "ToolbarItem" ? { placement: String(n.props.placement ?? "automatic"), view: n.children ?? [] } : { placement: "automatic", view: [n] }));
      return items.length ? push({ m: "toolbar", items }) : nodes;
    }
    case "safeAreaInset": {
      const edge = symName(labeled("edge"), "bottom");
      const view = ctx.build(trailing[0] ?? labeled("content"));
      if (!view.length) return nodes;
      return push({ m: "inset", edge: edge === "top" || edge === "leading" || edge === "trailing" ? edge : "bottom", view });
    }
    case "tabViewBottomAccessory": {
      const view = ctx.build(trailing[0] ?? labeled("content"));
      return view.length ? push({ m: "accessory", view }) : nodes;
    }
    case "glassEffect": {
      const mod: Extract<Mod, { m: "glass" }> = { m: "glass" };
      const shape = toShape(labeled("in"));
      if (shape) mod.shape = shape;
      if (first !== undefined && first !== null && isT(first, "sym")) {
        if (first.name === "clear") mod.clear = true;
        if (first.name === "identity") return nodes;
        for (const part of first.args ?? []) {
          if (part.label === "interactive") mod.interactive = true;
          if (part.label === "tint" && isT(part.value, "sym")) {
            const tint = toColor(part.value.args?.[0]?.value, ctx.scheme);
            if (tint) mod.tint = tint;
          }
        }
      }
      return push(mod);
    }
    case "blur":
      return push({ m: "effect", kind: "blur", value: num(labeled("radius") ?? first ?? 0) });
    case "brightness":
    case "contrast":
    case "saturation":
    case "grayscale":
      return push({ m: "effect", kind: name, value: num(first ?? 0) });
    case "hueRotation":
      return push({ m: "effect", kind: "hueRotation", value: degreesOf(first) });
    case "colorInvert":
      return push({ m: "effect", kind: "colorInvert", value: 1 });
    case "clipped":
      return push({ m: "clip", shape: { shape: "rect" } });
    case "position": {
      if (first !== undefined && first !== null && isT(first, "tuple")) return push({ m: "position", x: num(first.items[0] ?? 0), y: num(first.items[1] ?? 0) });
      return push({ m: "position", x: num(labeled("x") ?? 0), y: num(labeled("y") ?? 0) });
    }
    case "gridCellColumns":
      return push({ m: "gridSpan", value: Math.max(1, num(first ?? 1)) });
    case "badge": {
      if (first === undefined || first === null) return nodes;
      const label = isNum(first) ? (num(first) > 0 ? String(num(first)) : "") : text(first);
      return label ? push({ m: "badge", text: label }) : nodes;
    }
    case "searchable": {
      const query = bindingOf(labeled("text"));
      const mod: Extract<Mod, { m: "search" }> = { m: "search", prompt: text(labeled("prompt") ?? "Search") };
      if (!query) return once(mod);
      return once(attach({ ...mod, text: text(query.get()), event: "" }, { kind: "set", run: (v) => query.set(String(v ?? "")) }));
    }
    case "colorScheme": {
      const v = symName(first, "");
      return v === "dark" || v === "light" ? push({ m: "scheme", value: v }) : nodes;
    }
    case "containerBackground": {
      const widget = symName(labeled("for") ?? null, "") === "widget" ? { widget: true } : {};
      if (trailing[0] !== undefined) return push({ m: "background", view: ctx.build(trailing[0]), ...widget });
      const color = toColor(first, ctx.scheme);
      return color ? push({ m: "background", color, ...widget }) : nodes;
    }
    case "labelStyle":
      return nodes.map((n) => relabel(n, symName(first, "automatic")));
    case "gaugeStyle":
      return setProp(nodes, "Gauge", "style", symName(first, "automatic"));
    case "progressViewStyle":
      return setProp(nodes, "ProgressView", "style", symName(first, "automatic"));
    case "interpolationMethod":
      return setProp(nodes, "Mark", "smooth", !["linear", "stepStart", "stepEnd", "stepCenter"].includes(symName(first, "linear")));
    case "lineStyle": {
      const width = first !== undefined && first !== null && isT(first, "tuple") ? num(first.items[first.labels.indexOf("lineWidth")] ?? 2) : 2;
      const dash = first !== undefined && first !== null && isT(first, "tuple") ? first.items[first.labels.indexOf("dash")] : undefined;
      return push({ m: "lineStyle", width, ...(Array.isArray(dash) ? { dash: dash.map((d) => num(d)) } : {}) });
    }
    case "chartYScale":
    case "chartXScale": {
      const domain = labeled("domain");
      if (domain === undefined || domain === null) return nodes;
      const key = name === "chartYScale" ? "yDomain" : "xDomain";
      if (isT(domain, "range")) return setProp(nodes, "Chart", key, [domain.lo, domain.hi]);
      if (Array.isArray(domain)) return setProp(nodes, "Chart", key, domain.map((d) => (isNum(d) ? num(d) : describe(d))));
      return nodes;
    }
    case "chartXAxis":
    case "chartYAxis":
      return symName(first, "") === "hidden" ? setProp(nodes, "Chart", name === "chartXAxis" ? "xAxis" : "yAxis", false) : nodes;
    case "chartLegend":
      return symName(first, "") === "hidden" ? setProp(nodes, "Chart", "legend", false) : nodes;
    case "chartForegroundStyleScale": {
      if (first === undefined || first === null) return nodes;
      const palette: Record<string, ColorSpec> = {};
      if (isT(first, "dict")) {
        for (const [key, value] of first.m.values()) {
          const c = toColor(value, ctx.scheme);
          if (c) palette[describe(key)] = c;
        }
      }
      return Object.keys(palette).length ? setProp(nodes, "Chart", "palette", palette) : nodes;
    }
    case "padding": {
      if (isT(first ?? null, "tuple")) {
        const t = first as Extract<V, { t: "tuple" }>;
        const get = (l: string) => num(t.items[t.labels.indexOf(l)] ?? 0);
        return push({ m: "padding", top: get("top"), leading: get("leading"), bottom: get("bottom"), trailing: get("trailing") });
      }
      const amountArg = isNum(first ?? null) ? first : arg(args, null, 1);
      const edgeArg = isNum(first ?? null) ? undefined : first;
      const amount = amountArg === undefined ? 16 : num(amountArg);
      const set = edges(edgeArg);
      return push({
        m: "padding",
        top: set.has("top") ? amount : 0,
        leading: set.has("leading") ? amount : 0,
        bottom: set.has("bottom") ? amount : 0,
        trailing: set.has("trailing") ? amount : 0,
      });
    }
    case "frame": {
      const mod: Extract<Mod, { m: "frame" }> = { m: "frame" };
      const w = toNumber(labeled("width"));
      const h = toNumber(labeled("height"));
      if (w !== undefined && Number.isFinite(w)) mod.width = w;
      if (h !== undefined && Number.isFinite(h)) mod.height = h;
      const minW = toNumber(labeled("minWidth"));
      const minH = toNumber(labeled("minHeight"));
      if (minW !== undefined) mod.minWidth = minW;
      if (minH !== undefined) mod.minHeight = minH;
      const maxW = toLength(labeled("maxWidth"));
      const maxH = toLength(labeled("maxHeight"));
      if (maxW !== undefined) mod.maxWidth = maxW;
      if (maxH !== undefined) mod.maxHeight = maxH;
      const al = labeled("alignment");
      if (al !== undefined) mod.alignment = symName(al, "center");
      return push(mod);
    }
    case "font": {
      const f = toFont(first);
      return f ? push({ m: "font", font: f }) : nodes;
    }
    case "bold":
      return first === false ? nodes : push({ m: "bold" });
    case "italic":
      return first === false ? nodes : push({ m: "italic" });
    case "fontWeight": {
      const w = symName(first, "regular") as Weight;
      return WEIGHTS.has(w) ? push({ m: "fontWeight", weight: w }) : nodes;
    }
    case "fontDesign":
      return push({ m: "fontDesign", design: symName(first, "default") as NonNullable<FontSpec["design"]> });
    case "monospaced":
      return push({ m: "monospaced" });
    case "underline":
      return first === false ? nodes : push({ m: "underline" });
    case "strikethrough":
      return first === false ? nodes : push({ m: "strikethrough" });
    case "textCase": {
      const v = symName(first, "");
      return v === "uppercase" || v === "lowercase" ? push({ m: "textCase", value: v }) : nodes;
    }
    case "lineSpacing":
      return push({ m: "lineSpacing", value: num(first ?? 0) });
    case "foregroundStyle":
    case "foregroundColor": {
      const by = plot(labeled("by"));
      if (by) return setProp(nodes, "Mark", "series", String(by.v));
      const c = toColor(first, ctx.scheme);
      return c ? push({ m: "foreground", color: c }) : nodes;
    }
    case "tint":
    case "accentColor": {
      const c = toColor(first, ctx.scheme);
      return c ? push({ m: "tint", color: c }) : nodes;
    }
    case "background":
    case "backgroundStyle": {
      if (trailing[0] !== undefined) return push({ m: "background", view: ctx.build(trailing[0]) });
      if (first === undefined) return push({ m: "background", color: { name: "systemBackground" } });
      if (isT(first, "sym") && MATERIALS.has(first.name)) return push({ m: "background", material: first.name.replace(/Material$/, ""), shape: toShape(labeled("in")) ?? undefined });
      const color = toColor(first, ctx.scheme);
      const shape = toShape(labeled("in"));
      if (color) return push({ m: "background", color, shape: shape ?? undefined });
      const v = nodesOf(first);
      if (v) return push({ m: "background", view: v });
      return nodes;
    }
    case "overlay": {
      const al = labeled("alignment");
      const tinted = trailing[0] === undefined && !nodesOf(first ?? null) ? toColor(first, ctx.scheme) : null;
      const v = trailing[0] !== undefined ? ctx.build(trailing[0]) : tinted ? [node("Color", { color: tinted })] : (nodesOf(first ?? null) ?? []);
      if (!v.length) return nodes;
      return push({ m: "overlay", view: v, alignment: al === undefined ? undefined : symName(al, "center") });
    }
    case "clipShape":
    case "containerShape": {
      const s = toShape(first);
      return s ? push({ m: "clip", shape: s }) : nodes;
    }
    case "cornerRadius":
      return push({ m: "cornerRadius", radius: num(first ?? 0) });
    case "border": {
      const c = toColor(first, ctx.scheme) ?? { name: "primary" };
      return push({ m: "border", color: c, width: num(labeled("width") ?? 1) });
    }
    case "shadow": {
      const c = toColor(labeled("color"), ctx.scheme);
      return push({
        m: "shadow",
        radius: num(labeled("radius") ?? 0),
        x: num(labeled("x") ?? 0),
        y: num(labeled("y") ?? 0),
        ...(c ? { color: c } : {}),
      });
    }
    case "opacity":
      return push({ m: "opacity", value: num(first ?? 1) });
    case "animation": {
      const curve = animCurve(first);
      if (!curve) return nodes;
      const value = labeled("value");
      return push({ m: "animation", curve, value: value === undefined ? undefined : describe(value) });
    }
    case "transition": {
      if (first !== undefined && isT(first, "sym") && first.name === "asymmetric") {
        const enter = transitionOf(arg(first.args ?? [], "insertion"));
        const leave = transitionOf(arg(first.args ?? [], "removal"));
        return push({ m: "transition", ...enter, leave: leave.kind, leaveEdge: leave.edge });
      }
      return push({ m: "transition", ...transitionOf(first) });
    }
    case "contentTransition": {
      const kind = first !== undefined && isT(first, "sym") ? first.name : "identity";
      return kind === "identity" ? nodes : push({ m: "content", kind });
    }
    case "matchedGeometryEffect": {
      const id = labeled("id");
      return id === undefined ? nodes : push({ m: "match", id: keyOf(id), source: labeled("isSource") !== false });
    }
    case "symbolEffect": {
      if (first === undefined || !isT(first, "sym")) return nodes;
      const [effect, ...style] = first.name.split(".");
      const value = labeled("value");
      const active = labeled("isActive");
      const options = JSON.stringify(labeled("options") ?? null);
      const count = /"repeat(?:Count)?"[^\d]*(\d+)/.exec(options);
      return push({ m: "symbolEffect", effect, on: value === undefined && active !== false, ...(value === undefined ? {} : { key: keyOf(value) }), ...(count ? { repeat: Number(count[1]) } : /repeating/.test(options) ? { repeat: -1 } : {}), ...(style.includes("down") ? { down: true } : {}) });
    }
    case "offset": {
      if (isT(first ?? null, "tuple")) {
        const t = first as Extract<V, { t: "tuple" }>;
        return push({ m: "offset", x: num(t.items[t.labels.indexOf("width")] ?? 0), y: num(t.items[t.labels.indexOf("height")] ?? 0) });
      }
      return push({ m: "offset", x: num(labeled("x") ?? 0), y: num(labeled("y") ?? 0) });
    }
    case "rotationEffect":
    case "rotation3DEffect": {
      let degrees = 0;
      if (isT(first ?? null, "sym")) {
        const s = first as Extract<V, { t: "sym" }>;
        const a = num(s.args?.[0]?.value ?? 0);
        degrees = s.name === "radians" ? (a * 180) / Math.PI : a;
      } else if (isNum(first ?? null)) degrees = num(first ?? 0);
      return push({ m: "rotation", degrees });
    }
    case "scaleEffect":
      return push({ m: "scale", value: num(first ?? labeled("x") ?? 1) });
    case "multilineTextAlignment": {
      const v = symName(first, "leading") as "leading" | "center" | "trailing";
      return push({ m: "align", value: v });
    }
    case "lineLimit": {
      if (first === null) return nodes;
      if (first !== undefined && isT(first, "range")) return push({ m: "lineLimit", value: first.closed ? first.hi : first.hi - 1, min: Math.max(0, first.lo) });
      return isNum(first ?? null) ? push({ m: "lineLimit", value: num(first ?? 1), ...(labeled("reservesSpace") === true ? { min: num(first ?? 1) } : {}) }) : nodes;
    }
    case "buttonStyle": {
      const v = symName(first, "automatic");
      return push({ m: "buttonStyle", value: BUTTON_STYLES.has(v) ? v : "automatic" });
    }
    case "controlSize":
      return push({ m: "controlSize", value: symName(first, "regular") });
    case "navigationTitle":
      return push({ m: "navTitle", title: text(first ?? "") });
    case "navigationBarTitleDisplayMode":
      return nodes.map((n) => ({
        ...n,
        mods: (n.mods ?? []).map((m) => (m.m === "navTitle" ? { ...m, mode: symName(first, "automatic") } : m)),
      }));
    case "ignoresSafeArea":
    case "edgesIgnoringSafeArea":
      return push({ m: "ignoresSafeArea" });
    case "preferredColorScheme": {
      const v = symName(first, "");
      return v === "dark" || v === "light" ? push({ m: "scheme", value: v }) : nodes;
    }
    case "fill": {
      const c = toColor(first, ctx.scheme) ?? { name: "primary" };
      return push({ m: "fill", color: c });
    }
    case "stroke":
    case "strokeBorder": {
      const c = toColor(first, ctx.scheme) ?? { name: "primary" };
      const style = labeled("style") ?? (first !== undefined && first !== null && isT(first, "tuple") ? first : undefined);
      const part = (label: string) => (style !== undefined && style !== null && isT(style, "tuple") && style.labels.includes(label) ? style.items[style.labels.indexOf(label)] : undefined);
      const cap = part("lineCap");
      const dash = part("dash");
      return push({
        m: "stroke",
        color: c,
        width: num(labeled("lineWidth") ?? part("lineWidth") ?? 1),
        ...(cap !== undefined && cap !== null && isT(cap, "sym") ? { cap: cap.name } : {}),
        ...(Array.isArray(dash) && dash.length ? { dash: dash.map((d) => num(d)) } : {}),
        ...(name === "strokeBorder" ? { inset: true } : {}),
      });
    }
    case "trim":
      return push({ m: "trim", from: num(labeled("from") ?? 0), to: num(labeled("to") ?? 1) });
    case "resizable":
      return push({ m: "resizable" });
    case "renderingMode": {
      const mode = symName(first, "");
      if (mode !== "template" && mode !== "original") return nodes;
      return nodes.map((n) => (n.type === "Image" && !n.props.system ? { ...n, props: { ...n.props, template: mode === "template" } } : n));
    }
    case "scaledToFit":
      return push({ m: "aspect", mode: "fit" });
    case "scaledToFill":
      return push({ m: "aspect", mode: "fill" });
    case "aspectRatio": {
      const mode = symName(labeled("contentMode"), "fit") === "fill" ? "fill" : "fit";
      const ratio = toNumber(first);
      return push({ m: "aspect", mode, ...(ratio !== undefined ? { ratio } : {}) });
    }
    case "imageScale": {
      const v = symName(first, "medium") as "small" | "medium" | "large";
      return push({ m: "imageScale", value: v });
    }
    case "disabled":
      return first === false ? nodes : push({ m: "disabled" });
    case "hidden":
      return push({ m: "hidden" });
    case "tag": {
      const value = jsonOf(first ?? null);
      return nodes.map((n) => {
        const out: Tagged = { ...n, mods: [...(n.mods ?? []), { m: "tag" as const, value: value ?? "" }] };
        out[TAG] = first ?? null;
        return out;
      });
    }
    case "tabItem":
      return push({ m: "tabItem", label: ctx.build(trailing[0] ?? first) });
    case "listStyle":
      return push({ m: "listStyle", value: symName(first, "automatic") });
    case "scrollContentBackground":
      return push({ m: "scrollBg", hidden: symName(first, "automatic") === "hidden" });
    case "listRowSeparator":
      return push({ m: "rowSep", hidden: symName(first, "automatic") === "hidden" });
    case "listRowBackground": {
      if (first === undefined || first === null) return nodes;
      const color = toColor(first, ctx.scheme);
      if (color) return push({ m: "rowBg", color });
      const v = nodesOf(first);
      return v ? push({ m: "rowBg", view: v }) : nodes;
    }
    case "listRowInsets": {
      if (!isT(first ?? null, "tuple")) return nodes;
      const t = first as Extract<V, { t: "tuple" }>;
      const get = (l: string) => num(t.items[t.labels.indexOf(l)] ?? 0);
      return push({ m: "rowInsets", top: get("top"), leading: get("leading"), bottom: get("bottom"), trailing: get("trailing") });
    }
    case "pickerStyle":
      return push({ m: "pickerStyle", value: symName(first, "automatic") });
    case "textFieldStyle":
      return push({ m: "textFieldStyle", value: symName(first, "automatic") });
    case "onTapGesture": {
      const fn = trailing[0] ?? labeled("perform");
      if (fn === undefined) return nodes;
      const count = num(labeled("count") ?? 1);
      return nodes.map((n) => {
        const mod = attach(count > 1 ? { m: "onTap" as const, event: "", count } : { m: "onTap" as const, event: "" }, { kind: "tap", run: (at) => void ctx.call(fn, [spotOf(at)]) });
        return { ...n, mods: [...(n.mods ?? []), mod] };
      });
    }
  }
  if (IGNORED.has(name) || SILENT.test(name)) return nodes;
  return null;
}
