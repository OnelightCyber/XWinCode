import { arg, attach, bindingOf, forEachRows, handlerOf, tagOf, toColor, type Ctx } from "./swiftui";
import type { ViewNode } from "./types";
import { Dbl, describe, equals, isNum, isT, nodesOf, num, views, type EvArg, type V } from "./values";

export interface Region {
  lat: number;
  lon: number;
  dLat: number;
  dLon: number;
}

export interface NativeHost {
  ctx: Ctx;
  measure(kind: string): { key: string; width: number; height: number };
  key(name: string): string;
  make(type: string, fields: Record<string, V>): V;
  read(target: V, name: string): V;
  write(target: V, name: string, value: V): void;
  seen: Map<string, Region & { width: number; height: number }>;
  flag(key: string): { get: () => boolean; set: (on: boolean) => void };
}

const node = (type: string, props: Record<string, unknown> = {}, children?: ViewNode[]): ViewNode => ({ id: "", type, props, ...(children ? { children } : {}) });

const field = (v: V, name: string): V => (isT(v, "rec") || isT(v, "obj") ? (v.fields.get(name) ?? null) : isT(v, "tuple") && v.labels.includes(name) ? (v.items[v.labels.indexOf(name)] ?? null) : null);

export function coordOf(v: V | undefined): [number, number] | null {
  if (v === undefined || v === null) return null;
  const lat = field(v, "latitude");
  const lon = field(v, "longitude");
  if (isNum(lat) && isNum(lon)) return [Math.max(-85, Math.min(85, num(lat))), num(lon)];
  for (const inner of ["coordinate", "centerCoordinate", "location", "placemark"]) {
    const next = field(v, inner);
    if (next !== null) return coordOf(next);
  }
  return null;
}

export function regionOf(v: V): Region | null {
  const center = coordOf(field(v, "center"));
  const span = field(v, "span");
  if (!center) return null;
  return { lat: center[0], lon: center[1], dLat: Math.max(0.0005, num(field(span, "latitudeDelta")) || 0.05), dLon: Math.max(0.0005, num(field(span, "longitudeDelta")) || 0.05) };
}

const RAD = Math.PI / 180;
const mercator = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2)) / RAD;
const unmercator = (y: number) => (2 * Math.atan(Math.exp(y * RAD)) - Math.PI / 2) / RAD;

function around(points: [number, number][]): Region | null {
  if (!points.length) return null;
  const lats = points.map((p) => p[0]);
  const lons = points.map((p) => p[1]);
  const [a, b, c, d] = [Math.min(...lats), Math.max(...lats), Math.min(...lons), Math.max(...lons)];
  return { lat: (a + b) / 2, lon: (c + d) / 2, dLat: Math.max(0.012, (b - a) * 1.45), dLon: Math.max(0.012, (d - c) * 1.45) };
}

function placed(v: V): Region | null {
  if (v === null) return null;
  if (!isT(v, "sym")) return regionOf(v);
  const inner = v.args?.[0]?.value ?? null;
  if (v.name === "region") return regionOf(inner);
  if (v.name === "item") {
    const at = coordOf(inner);
    return at ? { lat: at[0], lon: at[1], dLat: 0.01, dLon: 0.01 } : null;
  }
  if (v.name === "camera") {
    const at = coordOf(inner);
    const height = ((num(field(inner, "distance")) || 2000) * 0.54) / 111320;
    return at ? { lat: at[0], lon: at[1], dLat: height, dLon: height * 0.4 } : null;
  }
  if (v.name === "userLocation") return placed(v.args?.find((a) => a.label === "fallback")?.value ?? null) ?? { lat: 37.3349, lon: -122.009, dLat: 0.012, dLon: 0.012 };
  return null;
}

const pathOfPoints = (v: V | undefined): [number, number][] => (Array.isArray(v) ? v.map((c) => coordOf(c)).filter((c): c is [number, number] => !!c) : []);

function mapItem(name: string, args: EvArg[], trailing: V[], ctx: Ctx): ViewNode[] {
  const title = arg(args, null) ?? arg(args, "item") ?? null;
  const named = typeof title === "string" ? title : title === null || isT(title, "opaque") ? "" : describe(field(title, "name") ?? "");
  const at = coordOf(arg(args, "coordinate") ?? arg(args, "centerCoordinate") ?? arg(args, "center") ?? arg(args, "item"));
  if (name === "UserAnnotation") return [node("MapItem", { kind: "user", lat: 37.3349, lon: -122.009 })];
  if (name === "MapPolyline" || name === "MapPolygon") {
    const points = pathOfPoints(arg(args, "coordinates") ?? arg(args, "points"));
    return points.length ? [node("MapItem", { kind: name === "MapPolygon" ? "polygon" : "line", points, lat: points[0][0], lon: points[0][1] })] : [];
  }
  if (!at) return [];
  const base = { lat: at[0], lon: at[1], title: named };
  if (name === "MapCircle") return [node("MapItem", { ...base, kind: "circle", radius: num(arg(args, "radius") ?? 100) })];
  if (name === "Annotation" || name === "MapAnnotation") {
    const anchor = arg(args, "anchor") ?? arg(args, "anchorPoint") ?? null;
    return [node("MapItem", { ...base, kind: "view", anchor: isT(anchor, "sym") ? anchor.name : "center" }, ctx.build(trailing[0] ?? arg(args, "content")))];
  }
  const tint = toColor(arg(args, "tint"), ctx.scheme);
  const mono = arg(args, "monogram");
  const label = nodesOf(trailing[0] !== undefined ? views(ctx.build(trailing[0])) : null)?.[0];
  const out = node("MapItem", {
    ...base,
    title: named || String(label?.props.title ?? label?.props.text ?? ""),
    kind: name === "MapPin" ? "pin" : "marker",
    system: arg(args, "systemImage") ?? label?.props.system ?? undefined,
    monogram: mono === undefined || mono === null ? undefined : String(nodesOf(mono)?.[0]?.props.text ?? describe(mono)),
  });
  if (tint) out.mods = [{ m: "tint", color: tint }];
  return [out];
}

const flat = (nodes: ViewNode[]): ViewNode[] => nodes.flatMap((n) => (n.type === "Group" || n.type === "Section" ? flat(n.children ?? []) : [n]));

function mapView(args: EvArg[], trailing: V[], h: NativeHost): ViewNode[] {
  const { ctx } = h;
  const m = h.measure("Map");
  const bound = bindingOf(arg(args, "position")) ?? bindingOf(arg(args, "coordinateRegion"));
  const legacy = arg(args, "coordinateRegion") !== undefined;
  const given = bound ? bound.get() : (arg(args, "initialPosition") ?? null);
  const list = arg(args, "annotationItems");
  const fn = trailing[0] ?? arg(args, "content") ?? arg(args, "annotationContent");
  const items = flat(list !== undefined ? forEachRows(list, fn, ctx) : ctx.build(fn)).filter((n) => n.type === "MapItem");
  if (arg(args, "showsUserLocation") === true) items.push(...mapItem("UserAnnotation", [], [], ctx));
  const selection = bindingOf(arg(args, "selection"));
  const children = items.map((n) => {
    const tag = tagOf(n);
    if (!selection || tag === undefined) return n;
    const current = selection.get();
    return attach({ ...n, props: { ...n.props, selected: current !== null && equals(current, tag) } }, { kind: "tap", run: () => selection.set(tag) });
  });
  const points = items.flatMap((n) => (n.props.kind === "user" ? [] : ((n.props.points as [number, number][] | undefined) ?? [[Number(n.props.lat), Number(n.props.lon)] as [number, number]])));
  const region = placed(given) ?? (isT(given, "sym") && given.name === "seen" ? null : around(points));
  const out = node("Map", { region, measure: m.key, interactive: !Array.isArray(arg(args, "interactionModes")) || (arg(args, "interactionModes") as V[]).length > 0 }, children);
  return [
    attach(out, {
      kind: "set",
      run: (raw) => {
        const v = raw as Region & { width: number; height: number; user?: boolean };
        h.seen.set(m.key, v);
        if (!bound || !v.user) return;
        const next = asRegion(h, v);
        bound.set(legacy ? next : { t: "sym", name: "region", args: [{ label: null, value: next }] });
      },
    }),
  ];
}

const dbl = (n: number) => new Dbl(n);

function asRegion(h: NativeHost, v: Region): V {
  return h.make("MKCoordinateRegion", { center: coordinate(h, v.lat, v.lon), span: h.make("MKCoordinateSpan", { latitudeDelta: dbl(v.dLat), longitudeDelta: dbl(v.dLon) }) });
}

const coordinate = (h: NativeHost, lat: number, lon: number): V => h.make("CLLocationCoordinate2D", { latitude: dbl(lat), longitude: dbl(lon) });

export function cameraChanged(nodes: ViewNode[], fn: V, h: NativeHost): ViewNode[] {
  return nodes.map((n) => {
    if (n.type !== "Map") return n;
    const before = handlerOf(n);
    return attach({ ...n }, {
      kind: "set",
      run: (raw) => {
        if (before?.kind === "set") before.run(raw);
        const v = raw as Region;
        const region = asRegion(h, v);
        const camera = h.make("MapCamera", { centerCoordinate: coordinate(h, v.lat, v.lon), distance: dbl((v.dLat * 111320) / 0.54), heading: dbl(0), pitch: dbl(0) });
        h.ctx.call(fn, [{ t: "tuple", items: [region, camera], labels: ["region", "camera"] }]);
      },
    });
  });
}

function mapReader(args: EvArg[], trailing: V[], h: NativeHost): ViewNode[] {
  const cell: { key: string | null } = { key: null };
  const view = () => (cell.key ? h.seen.get(cell.key) : undefined);
  const proxy: V = {
    t: "host",
    kind: "MapProxy",
    get: () => undefined,
    call: (name, given) => {
      const v = view();
      const what = given[0]?.value ?? null;
      if (name !== "convert" || !v) return null;
      const scale = v.width / v.dLon;
      const at = coordOf(what);
      if (at) return h.make("CGPoint", { x: dbl(v.width / 2 + (at[1] - v.lon) * scale), y: dbl(v.height / 2 - (mercator(at[0]) - mercator(v.lat)) * scale) });
      const x = num(h.read(what, "x"));
      const y = num(h.read(what, "y"));
      return coordinate(h, unmercator(mercator(v.lat) - (y - v.height / 2) / scale), v.lon + (x - v.width / 2) / scale);
    },
  };
  const children = h.ctx.build(trailing[0] ?? arg(args, "content"), [proxy]);
  const find = (list: ViewNode[]): ViewNode | undefined => {
    for (const n of list) {
      const hit = n.type === "Map" ? n : find(n.children ?? []);
      if (hit) return hit;
    }
    return undefined;
  };
  cell.key = (find(children)?.props.measure as string | undefined) ?? null;
  return children.length === 1 ? children : [node("Group", {}, children)];
}

export function videoOf(player: V, h: NativeHost, controls: boolean, overlay?: ViewNode[]): ViewNode {
  const at = (name: string) => (player === null ? null : h.read(player, name));
  const url = at("url");
  const watched = at("observer") !== null;
  const out = node(
    "Video",
    { url: typeof url === "string" ? url : "", playing: num(at("rate")) > 0, position: num(at("position")), jumps: num(at("jumps")), muted: at("isMuted") === true, volume: isNum(at("volume")) ? num(at("volume")) : 1, loops: at("loops") === true, controls, watched },
    overlay,
  );
  if (player === null) return out;
  return attach(out, {
    kind: "set",
    run: (raw) => {
      const v = raw as { playing?: boolean; position?: number };
      if (v.playing !== undefined) h.write(player, "rate", dbl(v.playing ? 1 : 0));
      if (v.position === undefined) return;
      h.write(player, "position", dbl(v.position));
      const observer = at("observer");
      if (observer !== null) h.ctx.call(observer, [h.make("CMTime", { seconds: dbl(v.position), timescale: 600 })]);
    },
  });
}

export function webOf(url: V, html: V, h: NativeHost): ViewNode {
  const key = h.measure("Web").key;
  return node("Web", { url: typeof url === "string" ? url : "", html: typeof html === "string" ? html : undefined, measure: key });
}

interface Column {
  title: string;
  cell: (item: V) => ViewNode[];
  sort: V | null;
}

export const COLUMN = Symbol("column");

type WithColumn = ViewNode & { [COLUMN]?: Column };

const pathText = (v: V) => (isT(v, "keypath") ? v.path.filter((p) => !p.startsWith("@")).join(".") : "");

const samePath = (a: V, b: V) => pathText(a) !== "" && pathText(a) === pathText(b);

export function comparator(path: V, order: V | undefined): V {
  const reverse = order !== undefined && isT(order, "sym") && order.name === "reverse";
  const data = { path, reverse };
  return {
    t: "host",
    kind: "KeyPathComparator",
    data,
    key: () => `${pathText(path)}:${data.reverse}`,
    copy: () => comparator(data.path, { t: "sym", name: data.reverse ? "reverse" : "forward" }),
    get: (name) => (name === "order" ? { t: "sym", name: data.reverse ? "reverse" : "forward" } : name === "keyPath" ? path : undefined),
    call: (name, args) => {
      if (name !== "set:order") return undefined;
      const v = args[0]?.value ?? null;
      data.reverse = isT(v, "sym") && v.name === "reverse";
      return null;
    },
  };
}

export function comparatorsOf(v: V | undefined): { path: V; reverse: boolean }[] {
  const list = Array.isArray(v) ? v : v === undefined || v === null ? [] : [v];
  return list.flatMap((c) => (isT(c, "host") && c.kind === "KeyPathComparator" ? [c.data as { path: V; reverse: boolean }] : isT(c, "keypath") ? [{ path: c, reverse: false }] : []));
}

function tableColumn(args: EvArg[], trailing: V[], h: NativeHost): ViewNode[] {
  const title = arg(args, null) ?? "";
  const value = arg(args, "value") ?? arg(args, "sortUsing") ?? null;
  const fn = trailing[0] ?? arg(args, "content");
  const out: WithColumn = node("TableColumn", { title: typeof title === "string" ? title : String(nodesOf(title)?.[0]?.props.text ?? describe(title)) });
  out[COLUMN] = {
    title: String(out.props.title),
    sort: isT(value, "keypath") ? value : null,
    cell: (item) => {
      if (fn !== undefined) return h.ctx.build(fn, [item]);
      if (!isT(value, "keypath")) return [];
      let v: V = item;
      for (const part of value.path) v = part === "self" || part.startsWith("@") ? v : h.read(v, part);
      return [node("Text", { text: describe(v) })];
    },
  };
  return [out];
}

function tableView(args: EvArg[], trailing: V[], h: NativeHost): ViewNode[] {
  const { ctx } = h;
  const rowsFn = arg(args, "rows") ?? (arg(args, "of") !== undefined ? trailing[1] : undefined);
  const columns = flat(ctx.build(arg(args, "columns") ?? trailing[0])).filter((n) => (n as WithColumn)[COLUMN]) as WithColumn[];
  const data = arg(args, null);
  const selection = bindingOf(arg(args, "selection"));
  const order = bindingOf(arg(args, "sortOrder"));
  const compact = !ctx.wide;
  const shown = compact ? columns.slice(0, 1) : columns;
  const cells = (item: V) => node("TableRow", {}, shown.map((c) => node("Group", {}, c[COLUMN]!.cell(item))));
  const cellFn: V = { t: "fn", name: "row", call: (a) => views([cells(a[0]?.value ?? null)]) };
  const rows = rowsFn !== undefined ? flat(ctx.build({ t: "fn", name: "rows", call: () => views(ctx.build(rowsFn).map((n) => fill(n, cells))) })) : forEachRows(data ?? null, cellFn, ctx);
  const picked = rows.map((n) => {
    const value = tagOf(n);
    if (!selection || value === undefined) return n;
    const now = selection.get();
    const many = Array.isArray(now);
    const on = many ? now.some((x) => equals(x, value)) : now !== null && equals(now, value);
    return attach({ ...n, props: { ...n.props, on } }, { kind: "tap", run: () => selection.set(many ? (on ? now.filter((x) => !equals(x, value)) : ctx.editing() ? [...now, value] : [value]) : value) });
  });
  const current = comparatorsOf(order?.get())[0];
  const heads = shown.map((c) => {
    const { sort } = c[COLUMN]!;
    const head = node("TableHead", { title: c.props.title, width: c.props.width, min: c.props.min, max: c.props.max });
    if (!order || !sort) return head;
    const on = !!current && samePath(current.path, sort);
    head.props.sorted = on ? (current.reverse ? "down" : "up") : undefined;
    return attach(head, { kind: "tap", run: () => order.set([comparator(sort, { t: "sym", name: on && !current.reverse ? "reverse" : "forward" })]) });
  });
  return [{ ...node("Table", { compact }, picked), label: heads }];
}

export const ROW_VALUE = Symbol("rowValue");

type WithValue = ViewNode & { [ROW_VALUE]?: V };

function fill(n: ViewNode, cells: (item: V) => ViewNode): ViewNode {
  const value = (n as WithValue)[ROW_VALUE];
  if (value !== undefined) return { ...n, children: cells(value).children };
  return n.children ? { ...n, children: n.children.map((c) => fill(c, cells)) } : n;
}

function photoSheet(selection: V | undefined, open: { get: () => boolean; set: (on: boolean) => void }, limit: V | undefined, h: NativeHost): ViewNode["mods"] {
  const bound = bindingOf(selection);
  if (!bound || !open.get()) return [];
  const many = Array.isArray(bound.get());
  const grid = attach(node("PhotoGrid", { many, limit: limit === undefined || limit === null ? undefined : num(limit) }), {
    kind: "set",
    run: (raw) => {
      const list = (raw as string[]).map((src) => h.make("PhotosPickerItem", { itemIdentifier: src, supportedContentTypes: [] }));
      open.set(false);
      bound.set(many ? list : (list[0] ?? null));
    },
  });
  return [attach({ m: "present" as const, kind: "sheet" as const, event: "", view: [grid] }, { kind: "tap", run: () => open.set(false) })];
}

function photosPicker(args: EvArg[], trailing: V[], h: NativeHost): ViewNode[] {
  const open = h.flag(`${h.key("PhotosPicker")}!photos`);
  const title = arg(args, null);
  const label = trailing[0] ?? arg(args, "label");
  const out: ViewNode = node("Button", typeof title === "string" ? { title, system: arg(args, "systemImage") } : {});
  if (label !== undefined) out.label = h.ctx.build(label);
  else if (typeof out.props.system === "string") out.label = [node("Label", { title, system: out.props.system })];
  out.mods = photoSheet(arg(args, "selection"), open, arg(args, "maxSelectionCount"), h);
  return [attach(out, { kind: "tap", run: () => open.set(true) })];
}

export function photosModifier(nodes: ViewNode[], args: EvArg[], h: NativeHost): ViewNode[] {
  const shown = bindingOf(arg(args, "isPresented"));
  if (!shown || !nodes.length) return nodes;
  const mods = photoSheet(arg(args, "selection"), { get: () => shown.get() === true, set: (on) => shown.set(on) }, arg(args, "maxSelectionCount"), h) ?? [];
  return mods.length ? [{ ...nodes[0], mods: [...(nodes[0].mods ?? []), ...mods] }, ...nodes.slice(1)] : nodes;
}

const MAP_ITEMS = new Set(["Marker", "Annotation", "MapCircle", "MapPolyline", "MapPolygon", "UserAnnotation", "MapMarker", "MapPin", "MapAnnotation"]);

const NATIVE = new Set([...MAP_ITEMS, "Map", "MapReader", "VideoPlayer", "WebView", "Table", "TableColumn", "TableRow", "PhotosPicker"]);

export const isNative = (name: string) => NATIVE.has(name);

export function nativeView(name: string, args: EvArg[], trailing: V[], h: NativeHost): ViewNode[] {
  if (MAP_ITEMS.has(name)) return mapItem(name, args, trailing, h.ctx);
  switch (name) {
    case "Map":
      return mapView(args, trailing, h);
    case "MapReader":
      return mapReader(args, trailing, h);
    case "VideoPlayer":
      return [videoOf(arg(args, "player") ?? null, h, true, trailing[0] !== undefined ? h.ctx.build(trailing[0]) : undefined)];
    case "WebView": {
      const page = arg(args, null) ?? null;
      return [webOf(arg(args, "url") ?? (typeof page === "string" ? page : field(page, "url")), field(page, "html"), h)];
    }
    case "Table":
      return tableView(args, trailing, h);
    case "TableColumn":
      return tableColumn(args, trailing, h);
    case "TableRow": {
      const row: WithValue = node("TableRow", {}, []);
      row[ROW_VALUE] = arg(args, null) ?? null;
      return [row];
    }
    default:
      return photosPicker(args, trailing, h);
  }
}

const BLUR: Record<string, string> = { systemUltraThinMaterial: "ultraThin", systemThinMaterial: "thin", systemMaterial: "regular", systemThickMaterial: "thick", systemChromeMaterial: "bar" };

export function bridgedNode(view: V, base: string, h: NativeHost, label: string): ViewNode {
  const at = (name: string) => h.read(view, name);
  const color = (v: V) => (v === null ? null : toColor(v, h.ctx.scheme));
  const text = (extra: Record<string, unknown> = {}): ViewNode => {
    const out = node("Text", { text: describe(at("text") ?? ""), ...extra });
    const font = at("font");
    const ink = color(at("textColor"));
    out.mods = [];
    if (isT(font, "font")) out.mods.push({ m: "font", font: font.spec });
    if (ink) out.mods.push({ m: "foreground", color: ink });
    if (num(at("numberOfLines")) > 0) out.mods.push({ m: "lineLimit", value: num(at("numberOfLines")) });
    return out;
  };
  switch (base) {
    case "WKWebView":
    case "SFSafariViewController":
      return webOf(at("url"), at("html"), h);
    case "AVPlayerViewController":
      return videoOf(at("player"), h, at("showsPlaybackControls") !== false);
    case "MKMapView": {
      const m = h.measure("Map");
      const pins = at("annotations");
      const items = (Array.isArray(pins) ? pins : []).flatMap((p) => {
        const c = coordOf(p);
        return c ? [node("MapItem", { kind: "marker", lat: c[0], lon: c[1], title: describe(h.read(p, "title") ?? "") })] : [];
      });
      if (at("showsUserLocation") === true) items.push(node("MapItem", { kind: "user", lat: 37.3349, lon: -122.009 }));
      return attach(node("Map", { region: regionOf(at("region")), measure: m.key, interactive: true }, items), { kind: "set", run: (v) => void h.seen.set(m.key, v as Region & { width: number; height: number }) });
    }
    case "UILabel":
      return text();
    case "UITextView":
      return { ...node("ScrollView", { axis: "vertical" }, [text()]) };
    case "UIActivityIndicatorView":
      return at("isAnimating") === true ? node("ProgressView", {}) : node("Color", { color: { name: "clear" } });
    case "UIImageView":
      return imageOf(at("image")) ?? node("Color", { color: { name: "clear" } });
    case "UIVisualEffectView": {
      const style = describe(at("style") ?? "");
      return { ...node("Color", { color: { name: "clear" } }), mods: [{ m: "background", material: BLUR[style.replace(/(Light|Dark)$/, "")] ?? "regular" }] };
    }
    case "UIView":
    case "UIViewController": {
      const back = color(at("backgroundColor"));
      const inner = at("subviews");
      if (back || (Array.isArray(inner) && inner.length)) return node("Color", { color: back ?? { name: "clear" } });
    }
  }
  return node("Unsupported", { name: label, kind: "native" });
}

export function imageValue(data: { src?: string; name?: string; system?: string }): V {
  return {
    t: "host",
    kind: "UIImage",
    data,
    key: () => data.src ?? data.name ?? data.system ?? "",
    get: (name) => (name === "size" ? { t: "tuple", items: [dbl(300), dbl(300)], labels: ["width", "height"] } : name === "scale" ? dbl(1) : undefined),
    call: () => undefined,
  };
}

export function imageOf(v: V | undefined): ViewNode | null {
  if (v === undefined || v === null || !isT(v, "host") || v.kind !== "UIImage") return null;
  const { src, name, system } = v.data as { src?: string; name?: string; system?: string };
  return node("Image", system ? { system } : { name: src !== undefined ? `remote:${src}` : (name ?? "") });
}
