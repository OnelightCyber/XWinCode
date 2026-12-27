import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ALargeSmall, Camera, ChevronsUpDown, Circle, FoldHorizontal, Languages, LayoutGrid, ListTree, Maximize, MonitorSmartphone, Moon, MousePointer2, RefreshCw, RotateCcw, RotateCwSquare, Smartphone, Sun, Square, SunMoon, UnfoldHorizontal, X, Zap } from "lucide-react";
import { locale, t, tn } from "../../i18n";
import { takeScreenshot } from "../../lib/capture";
import { api, errorMessage, on } from "../../lib/ipc";
import type { AssetImage } from "../../lib/types";
import { revealInExplorer } from "../../lib/links";
import { getDoc } from "../../lib/models";
import { monaco } from "../../lib/monacoSetup";
import { cssColor, setAccent } from "../../lib/preview/colors";
import { setAssetColors } from "../../lib/preview/swiftui";
import {
  coverOf,
  DEFAULT_DEVICE,
  deviceById,
  deviceForMachine,
  DEVICES,
  type DeviceSpec,
  estimatePerf,
  FAMILIES,
  frameOf,
  isWatch,
  modelName,
  type Screen,
  screenOf,
  sizeClasses,
  TYPE_SIZES,
  typeScale,
} from "../../lib/preview/devices";
import { Runtime, type RenderResult, type StateEntry } from "../../lib/preview/runtime";
import { localizeTree, parseStringsFile, parseXcstrings, translator, type StringTables } from "../../lib/preview/strings";
import { describe, type V } from "../../lib/preview/values";
import { CanvasDock, type DockTab } from "./CanvasDock";
import { mapModViews, modViews, type AnimCurve, type Issue, type PreviewEvent, type SrcRange, type ViewNode } from "../../lib/preview/types";
import { basename } from "../../lib/paths";
import { useStore } from "../../lib/store";
import { openEye, type LookRequest, type LookResult } from "../../lib/canvasEye";
import { Select } from "../Controls";
import { useMenu, type MenuEntry } from "../Menu";
import { selectView, useViewSelection } from "../../lib/preview/selection";
import { curveCss, expands, Node, type RenderEnv } from "./PreviewRender";
import { ScreenContext, type ScreenInfo } from "./PreviewLayers";
import { PreviewBoundary } from "./PreviewBoundary";
import { capture, loopTransitions, play, type Snapshot } from "./flip";
import { canvasHost, nativeApi, type Picture } from "./host";
import { measureRatio } from "./ratios";
import { motionOff } from "./PreviewMotion";
import { StatusIcons } from "./PreviewSymbol";
import "@fontsource-variable/inter/opsz.css";
import "@fontsource-variable/nunito";
import "./canvas.css";

let shared: { root: string; rt: Runtime; disk: Map<string, string>; stamps: Map<string, string> } | null = null;

function runtimeFor(root: string) {
  if (!shared || shared.root !== root) shared = { root, rt: new Runtime(), disk: new Map(), stamps: new Map() };
  return shared;
}

const skipped = (f: string) => /[\\/](\.build|xtool|\.git)[\\/]/.test(f);

async function readStrings(root: string, files: string[]): Promise<{ source: string; tables: StringTables }> {
  const full = (rel: string) => (/^[A-Za-z]:\\/.test(rel) ? rel : `${root}\\${rel.replace(/\//g, "\\")}`);
  const loc: { source: string; tables: StringTables } = { source: "en", tables: {} };
  for (const rel of files.filter((f) => /\.xcstrings$/i.test(f) && !skipped(f)).slice(0, 8)) {
    const text = await api.readTextFile(full(rel)).catch(() => null);
    if (!text) continue;
    const parsed = parseXcstrings(text);
    loc.source = parsed.source;
    for (const [code, table] of Object.entries(parsed.tables)) Object.assign((loc.tables[code] ??= {}), table);
  }
  for (const rel of files.filter((f) => /[^\\/]+\.lproj[\\/][^\\/]+\.strings$/i.test(f) && !skipped(f)).slice(0, 60)) {
    const code = /([^\\/]+)\.lproj[\\/]/i.exec(rel)?.[1];
    if (!code || code === "Base") continue;
    const text = await api.readTextFile(full(rel)).catch(() => null);
    if (text) Object.assign((loc.tables[code] ??= {}), parseStringsFile(text));
  }
  delete loc.tables[loc.source];
  return loc;
}

async function reconcileSources(root: string): Promise<boolean> {
  const { disk, stamps } = runtimeFor(root);
  const list = await api.listSources(root).catch(() => null);
  if (!list || shared?.root !== root) return false;
  const seen = new Set<string>();
  let changed = false;
  await Promise.all(
    list.map(async (source) => {
      seen.add(source.path);
      if (stamps.get(source.path) === source.stamp && disk.has(source.path)) return;
      const text = await api.readTextFile(source.path).catch(() => null);
      if (text === null) return;
      if (disk.get(source.path) !== text) changed = true;
      disk.set(source.path, text);
      stamps.set(source.path, source.stamp);
    }),
  );
  for (const path of [...disk.keys()]) {
    if (seen.has(path)) continue;
    disk.delete(path);
    stamps.delete(path);
    changed = true;
  }
  return changed;
}

function usePersisted<T>(key: string, initial: T): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? initial : (JSON.parse(raw) as T);
    } catch {
      return initial;
    }
  });
  const set = useCallback(
    (v: T) => {
      setValue(v);
      try {
        localStorage.setItem(key, JSON.stringify(v));
      } catch {}
    },
    [key],
  );
  return [value, set];
}

interface LiveInfo {
  name: string;
  width: number;
  height: number;
  maxFps: number;
}

interface LiveStats {
  fps: number;
  memoryMB: number;
  cpu: number;
  thermal: string;
  lowPower: boolean;
  battery: number;
}

type LiveState = "off" | "connecting" | "waiting" | "live" | "error";

const LIVE_ERRORS: Record<string, string> = {
  gone: "err.previewGone",
  usb: "err.previewUsb",
  closed: "err.previewClosed",
  noAnswer: "err.previewNoAnswer",
  offline: "err.previewOffline",
  tooBig: "err.previewTooBig",
  pairFirst: "err.previewPairFirst",
};

function liveErrorText(e: unknown): string {
  const code = errorMessage(e);
  return code in LIVE_ERRORS ? t(LIVE_ERRORS[code] as Parameters<typeof t>[0]) : code;
}

function appNotOpen(e: unknown): boolean {
  const code = errorMessage(e);
  return code === "closed" || code === "noAnswer";
}

type Assets = Record<string, Picture>;

const MAX_PICTURES = 150;

type Rgba = [number, number, number, number];

interface FontAsset {
  names: string[];
  data: string;
}

function fontsForPhone(list: FontAsset[]): FontAsset[] {
  let budget = 12 * 1024 * 1024;
  return list.filter((f) => {
    if (f.data.length > budget) return false;
    budget -= f.data.length;
    return true;
  });
}

function fontNames(buf: ArrayBuffer): string[] {
  try {
    const dv = new DataView(buf);
    const tables = dv.getUint16(4);
    for (let i = 0, off = 12; i < tables; i++, off += 16) {
      const tag = String.fromCharCode(dv.getUint8(off), dv.getUint8(off + 1), dv.getUint8(off + 2), dv.getUint8(off + 3));
      if (tag !== "name") continue;
      const table = dv.getUint32(off + 8);
      const count = dv.getUint16(table + 2);
      const strings = table + dv.getUint16(table + 4);
      const names = new Set<string>();
      for (let r = 0; r < count; r++) {
        const rec = table + 6 + r * 12;
        const platform = dv.getUint16(rec);
        const id = dv.getUint16(rec + 6);
        const len = dv.getUint16(rec + 8);
        const at = strings + dv.getUint16(rec + 10);
        if (![1, 4, 6, 16].includes(id)) continue;
        const bytes = new Uint8Array(buf, at, len);
        let text = "";
        if (platform === 0 || platform === 3) for (let k = 0; k + 1 < bytes.length; k += 2) text += String.fromCharCode((bytes[k] << 8) | bytes[k + 1]);
        else text = String.fromCharCode(...bytes);
        if (text.trim()) names.add(text.trim());
      }
      return [...names];
    }
  } catch {}
  return [];
}

function dataToBuffer(url: string): ArrayBuffer {
  const b64 = url.slice(url.indexOf(",") + 1);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

function rasterize(svg: string, scale: number): Promise<string | undefined> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const w = Math.max(1, Math.round((img.naturalWidth || 64) * scale));
      const h = Math.max(1, Math.round((img.naturalHeight || 64) * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) return resolve(undefined);
      ctx.drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL("image/png"));
    };
    img.onerror = () => resolve(undefined);
    img.src = svg;
  });
}

function signature(n: ViewNode, out: Map<ViewNode, string>): string {
  const kids = (n.children ?? []).map((c) => signature(c, out)).join(",");
  const label = (n.label ?? []).map((c) => signature(c, out)).join(",");
  const sig = `${n.id}|${n.type}|${JSON.stringify(n.props)}|${JSON.stringify(n.mods ?? null, (k, v) => (k === "src" ? undefined : v))}|${n.event ?? ""}|[${kids}]|[${label}]`;
  out.set(n, sig);
  return sig;
}

function copySrc(into: ViewNode, from: ViewNode) {
  into.src = from.src;
  into.children?.forEach((c, i) => from.children?.[i] && copySrc(c, from.children[i]));
  into.label?.forEach((c, i) => from.label?.[i] && copySrc(c, from.label[i]));
}

function share(prev: ViewNode | null, next: ViewNode | null): ViewNode | null {
  if (!prev || !next) return next;
  const oldSigs = new Map<ViewNode, string>();
  signature(prev, oldSigs);
  const byId = new Map<string, { node: ViewNode; sig: string }>();
  for (const [node, sig] of oldSigs) byId.set(node.id, { node, sig });
  const newSigs = new Map<ViewNode, string>();
  signature(next, newSigs);
  const walk = (n: ViewNode): ViewNode => {
    const old = byId.get(n.id);
    if (old && old.sig === newSigs.get(n)) {
      copySrc(old.node, n);
      return old.node;
    }
    const children = n.children?.map(walk);
    const label = n.label?.map(walk);
    return { ...n, children, label };
  };
  return walk(next);
}

function animates(n: ViewNode | null): boolean {
  return !!n && (!!n.mods?.some((m) => m.m === "animation") || !!n.children?.some(animates));
}

function treeIds(tree: ViewNode | null): Set<string> {
  const ids = new Set<string>();
  const walk = (n: ViewNode) => {
    ids.add(n.id);
    n.children?.forEach(walk);
    n.label?.forEach(walk);
  };
  if (tree) walk(tree);
  return ids;
}

type VariantMode = "off" | "scheme" | "devices" | "previews" | "type" | "orientation";

interface VariantSpec {
  key: string;
  label: string;
  device: DeviceSpec;
  dark: boolean;
  target: string;
  landscape: boolean;
  typeSize: string;
}

const TYPE_LABELS: Record<string, string> = {
  xSmall: "XS",
  small: "S",
  medium: "M",
  large: "L",
  xLarge: "XL",
  xxLarge: "XXL",
  xxxLarge: "XXXL",
  accessibility1: "AX1",
  accessibility2: "AX2",
  accessibility3: "AX3",
  accessibility4: "AX4",
  accessibility5: "AX5",
};

interface VariantResult extends VariantSpec {
  tree: ViewNode | null;
}

function indexNodes(tree: ViewNode | null): Map<string, ViewNode> {
  const map = new Map<string, ViewNode>();
  const walk = (n: ViewNode) => {
    map.set(n.id, n);
    n.children?.forEach(walk);
    n.label?.forEach(walk);
    for (const m of n.mods ?? []) for (const [, list] of modViews(m)) list.forEach(walk);
  };
  if (tree) walk(tree);
  return map;
}

const sameFile = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function positionIn(text: string, offset: number): { line: number; column: number } {
  let line = 1;
  let start = 0;
  for (let i = 0; i < offset && i < text.length; i++) {
    if (text.charCodeAt(i) === 10) {
      line++;
      start = i + 1;
    }
  }
  return { line, column: offset - start + 1 };
}

function withAssets(tree: ViewNode | null, assets: Assets): ViewNode | null {
  if (!tree) return tree;
  let budget = 8 * 1024 * 1024;
  const walk = (n: ViewNode): ViewNode => {
    let props = n.props;
    const asset = n.type === "Image" && typeof props.name === "string" && !props.src ? assets[props.name] : undefined;
    const url = asset ? (asset.png ?? asset.url) : undefined;
    if (asset && url && !url.startsWith("data:image/svg") && url.length <= budget) {
      budget -= url.length;
      props = { ...props, src: url, scale: asset.png ? 3 : asset.scale, template: props.template ?? asset.template };
    }
    const mods = n.mods?.map((m) => mapModViews(m, walk));
    return { ...n, props, children: n.children?.map(walk), label: n.label?.map(walk), mods, src: undefined };
  };
  return walk(tree);
}

function pickTarget(targets: { key: string; label: string }[], path: string, previous: string | null): string | null {
  if (previous && targets.some((t) => t.key === previous)) return previous;
  const file = path.split(/[\\/]/).pop()?.replace(/\.swift$/, "") ?? "";
  return (
    targets.find((t) => t.key.startsWith("preview:"))?.key ??
    targets.find((t) => t.key.startsWith("widget:"))?.key ??
    targets.find((t) => t.key === `view:${file}`)?.key ??
    targets.find((t) => t.key.startsWith("view:"))?.key ??
    targets.find((t) => t.key.startsWith("provider:"))?.key ??
    targets[0]?.key ??
    null
  );
}

function screenBackground(tree: ViewNode | null): string {
  let n: ViewNode | null | undefined = tree;
  for (let i = 0; i < 4 && n; i++) {
    if (n.type === "List" || n.type === "Form") return n.mods?.some((m) => m.m === "listStyle" && m.value === "plain") ? "systemBackground" : "systemGroupedBackground";
    if (n.type === "NavigationStack" || n.type === "TabView" || n.type === "Group") n = n.children?.[0];
    else break;
  }
  return "systemBackground";
}

function sameEntries(a: StateEntry[], b: StateEntry[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((x, i) => x.key === b[i].key && x.cases?.length === b[i].cases?.length && describe(x.value) === describe(b[i].value));
}

function languageName(code: string): string {
  try {
    const name = new Intl.DisplayNames([locale()], { type: "language" }).of(code);
    return name ? name.charAt(0).toLocaleUpperCase(locale()) + name.slice(1) : code;
  } catch {
    return code;
  }
}

function rootScheme(tree: ViewNode | null): "light" | "dark" | null {
  const m = tree?.mods?.find((x) => x.m === "scheme");
  return m && m.m === "scheme" ? m.value : null;
}

export default function Canvas({ path, onClose }: { path: string; onClose: () => void }) {
  const project = useStore((s) => s.project)!;
  const devices = useStore((s) => s.devices);
  const tabCount = useStore((s) => s.tabs.length);
  const trusted = useStore((s) => s.trusted);
  const assetsTick = useStore((s) => s.assetsTick);
  const [deviceId, setDeviceId] = usePersisted("xwc.canvas.device", DEFAULT_DEVICE);
  const [schemePref, setSchemePref] = usePersisted<"auto" | "light" | "dark">("xwc.canvas.scheme", "auto");
  const [zoomPref, setZoomPref] = usePersisted<"fit" | "50" | "75" | "100">("xwc.canvas.zoom", "fit");
  const [selectMode, setSelectMode] = usePersisted("xwc.canvas.select", false);
  const [landscape, setLandscape] = usePersisted("xwc.canvas.landscape", false);
  const [folded, setFolded] = usePersisted("xwc.canvas.folded", false);
  const [typeSize, setTypeSize] = usePersisted("xwc.canvas.type", "large");
  const typeMenu = useMenu();
  const [variantMode, setVariantMode] = usePersisted<VariantMode>("xwc.canvas.variants", "off");
  const [variantResults, setVariantResults] = useState<VariantResult[]>([]);
  const variantMenu = useMenu();
  const [picked, setPicked] = useState<string | null>(null);
  const [dockOpen, setDockOpen] = usePersisted("xwc.canvas.dock", false);
  const [dockTab, setDockTab] = usePersisted<DockTab>("xwc.canvas.dockTab", "tree");
  const [stateList, setStateList] = useState<StateEntry[]>([]);
  const [lang, setLang] = usePersisted("xwc.canvas.lang", "");
  const [strings, setStrings] = useState<{ source: string; tables: StringTables }>({ source: "en", tables: {} });
  const langMenu = useMenu();
  const activeLang = lang && strings.tables[lang] ? lang : "";
  const tr = useMemo(() => (activeLang ? translator(strings.tables[activeLang]) : null), [activeLang, strings]);
  const trRef = useRef(tr);
  trRef.current = tr;
  const langRef = useRef(activeLang);
  langRef.current = activeLang;
  const [target, setTarget] = useState<string | null>(null);
  const [result, setResult] = useState<RenderResult | null>(null);
  const resultRef = useRef(result);
  resultRef.current = result;
  const [ready, setReady] = useState(false);
  const [catalog, setCatalog] = useState<Assets>({});
  const [remote, setRemote] = useState<Assets>({});
  const assets = useMemo<Assets>(() => ({ ...remote, ...catalog }), [remote, catalog]);
  const [accent, setAccentColor] = useState<{ light: Rgba; dark?: Rgba } | null>(null);
  const [appScheme, setAppScheme] = useState<"light" | "dark" | null>(null);
  const fonts = useRef<FontAsset[]>([]);
  const [motion, setMotion] = useState<{ curve: AnimCurve; entering: Set<string>; nonce: number } | null>(null);
  const prevIds = useRef<Set<string>>(new Set());
  const [live, setLive] = useState<LiveState>("off");
  const [liveError, setLiveError] = useState<string | null>(null);
  const [shooting, setShooting] = useState(false);
  const [rec, setRec] = useState<"off" | "starting" | "on" | "saving">("off");
  const [recSince, setRecSince] = useState(0);
  const [recDone, setRecDone] = useState(0);
  const [liveInfo, setLiveInfo] = useState<LiveInfo | null>(null);
  const [liveStats, setLiveStats] = useState<LiveStats | null>(null);
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });
  const stage = useRef<HTMLDivElement>(null);
  const session = useRef(0);
  const waiting = useRef<{ until: number; timer: number } | null>(null);
  const previewRoot = useRef<string | null>(null);
  const task = useStore((s) => s.task);
  const lastGood = useRef<ViewNode | null>(null);
  const variantTrees = useRef<(ViewNode | null)[]>([]);
  const renderedKey = useRef<string | null>(null);
  const pathRef = useRef(path);
  pathRef.current = path;
  const lastMessage = useRef("");
  const variantSpecs = useRef<VariantSpec[]>([]);
  const liveCtx = useRef({ live: "off" as LiveState, assets: {} as Assets, schemePref: "auto" as "auto" | "light" | "dark", dark: false, title: "" });
  const { rt, disk } = runtimeFor(project.root);
  const appDark = document.documentElement.dataset.theme !== "light";
  const dark = schemePref === "auto" ? (appScheme ? appScheme === "dark" : appDark) : schemePref === "dark";
  const baseDevice = deviceById(deviceId);
  const cover = coverOf(baseDevice);
  const device = cover && folded ? cover : baseDevice;

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const files = await api.listFiles(project.root).catch(() => [] as string[]);
      await reconcileSources(project.root);
      const full = (rel: string) => (/^[A-Za-z]:\\/.test(rel) ? rel : `${project.root}\\${rel.replace(/\//g, "\\")}`);
      const catalogs = await api.assetCatalogs(project.root).catch(() => []);
      const colors: Record<string, { light: Rgba; dark?: Rgba }> = {};
      for (const c of catalogs.flatMap((k) => k.colors)) if (c.light && !colors[c.name]) colors[c.name] = { light: c.light, dark: c.dark ?? undefined };
      setAssetColors(colors);
      const accentAsset = colors.AccentColor ?? null;
      setAccent(accentAsset ? cssColor({ rgba: accentAsset.light }, false) ?? null : null, accentAsset ? cssColor({ rgba: accentAsset.dark ?? accentAsset.light }, false) : null);
      if (!cancelled) setAccentColor(accentAsset);
      const manifest = await api.readTextFile(full("xtool.yml")).catch(() => null);
      const infoPath = (manifest ? /^infoPath:[ \t]*["']?([^"'\r\n#]+)/m.exec(manifest)?.[1].trim() : "") || "Info.plist";
      const plist = await api.readTextFile(full(infoPath)).catch(() => null);
      let forced = plist ? (/<key>UIUserInterfaceStyle<\/key>\s*<string>(Dark|Light)<\/string>/i.exec(plist)?.[1].toLowerCase() ?? null) : null;
      if (!forced) {
        for (const text of disk.values()) {
          if (!/@main\b/.test(text)) continue;
          forced = /\.preferredColorScheme\(\s*\.(dark|light)\s*\)/.exec(text)?.[1] ?? null;
          break;
        }
      }
      if (!cancelled) setAppScheme(forced === "dark" || forced === "light" ? forced : null);
      const fontFiles = files.filter((f) => /\.(ttf|otf)$/i.test(f) && !/[\\/](\.build|xtool)[\\/]/.test(f)).slice(0, 24);
      const loaded: FontAsset[] = [];
      await Promise.all(
        fontFiles.map(async (rel) => {
          const data = await api.readImageDataUrl(full(rel)).catch(() => null);
          if (!data) return;
          const buf = dataToBuffer(data);
          const names = fontNames(buf);
          const base = rel.split(/[\\/]/).pop()?.replace(/\.(ttf|otf)$/i, "");
          if (base) names.push(base);
          for (const name of new Set(names)) {
            try {
              const face = new FontFace(name, buf.slice(0));
              await face.load();
              document.fonts.add(face);
            } catch {}
          }
          loaded.push({ names: [...new Set(names)], data });
        }),
      );
      fonts.current = loaded;
      const loc = await readStrings(project.root, files);
      if (!cancelled) setStrings(loc);
      const sets = new Map<string, AssetImage>();
      for (const image of catalogs.flatMap((k) => k.images)) if (image.pictures.length && !sets.has(image.name)) sets.set(image.name, image);
      const found: Assets = {};
      await Promise.all(
        [...sets.values()].slice(0, MAX_PICTURES).map(async (image) => {
          const usable = image.pictures.filter((x) => /\.(png|jpe?g|svg)$/i.test(x.path));
          const best = [2, 3, 1].map((k) => usable.find((x) => x.scale === k)).find(Boolean);
          const url = best ? await api.readImageDataUrl(best.path).catch(() => null) : null;
          if (!best || !url) return;
          const svg = url.startsWith("data:image/svg");
          await measureRatio(image.name, url);
          found[image.name] = { url, scale: best.scale, png: svg ? await rasterize(url, 3) : undefined, template: image.template };
        }),
      );
      if (!cancelled) {
        setCatalog(found);
        rt.bundle = new Set(files.filter((f) => !skipped(f)).map((f) => (f.split(/[\\/]/).pop() ?? f).toLowerCase()));
        setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [project.root, disk, rt, assetsTick]);

  const sources = useCallback(() => {
    const list: { path: string; src: string }[] = [];
    const seen = new Set<string>();
    const add = (p: string, src: string) => {
      const k = p.toLowerCase();
      if (seen.has(k)) return;
      seen.add(k);
      list.push({ path: p, src });
    };
    const doc = getDoc(path);
    if (doc) add(path, doc.model.getValue());
    for (const p of useStore.getState().tabs) {
      const d = getDoc(p);
      if (d && p.toLowerCase().endsWith(".swift")) add(p, d.model.getValue());
    }
    for (const [p, src] of disk) add(p, src);
    return list;
  }, [path, disk]);

  const sourcesRef = useRef(sources);
  sourcesRef.current = sources;
  const primary = useRef({ dark, device, landscape, typeSize });
  primary.current = { dark, device, landscape, typeSize };

  const renderAll = useCallback(
    (key: string) => {
      const run = (d: DeviceSpec, isDark: boolean, k: string, wide: boolean, size: string) => {
        const sc = screenOf(d, wide);
        rt.scheme = isDark ? "dark" : "light";
        rt.size = { width: sc.width - sc.left - sc.right, height: sc.height - sc.top - sc.bottom };
        rt.sizeClass = sizeClasses(d, wide);
        rt.typeSize = size;
        const platform = isWatch(d) ? "watchOS" : "iOS";
        if (rt.platform !== platform) {
          rt.platform = platform;
          rt.setFiles(sourcesRef.current());
        }
        rt.locale = langRef.current || undefined;
        const out = rt.render(pathRef.current, k);
        const translate = trRef.current;
        return translate && out.tree ? { ...out, tree: localizeTree(out.tree, translate) } : out;
      };
      const prevVariants = variantTrees.current;
      const extra = variantSpecs.current.map((v, i) => ({ ...v, tree: share(prevVariants[i] ?? null, run(v.device, v.dark, v.target, v.landscape, v.typeSize).tree) }));
      variantTrees.current = extra.map((v) => v.tree);
      const p = primary.current;
      const fresh = run(p.device, p.dark, key, p.landscape, p.typeSize);
      const entries = rt.stateEntries();
      setStateList((old) => (sameEntries(old, entries) ? old : entries));
      if (fresh.waiting && lastGood.current) return { ...fresh, tree: lastGood.current };
      const r = { ...fresh, tree: share(lastGood.current, fresh.tree) };
      if (r.tree) lastGood.current = r.tree;
      prevIds.current = treeIds(r.tree);
      setResult((old) => (old && old.tree === r.tree && JSON.stringify(old.errors) === JSON.stringify(r.errors) && old.notes.join() === r.notes.join() && JSON.stringify(old.issues) === JSON.stringify(r.issues) ? old : r));
      setVariantResults((old) => (old.length === extra.length && old.every((v, i) => v.tree === extra[i].tree && v.key === extra[i].key) ? old : extra));
      return r;
    },
    [rt],
  );

  const renderTimer = useRef(0);
  const renderDue = useRef(0);
  const settle = useRef(false);
  const settleTimer = useRef(0);
  const motionUntil = useRef(0);
  const shots = useRef<{ taken: Snapshot; curve: AnimCurve | null } | null>(null);
  const runRender = useRef<() => void>(() => undefined);
  runRender.current = () => {
    if (!ready) return;
    if (settle.current) {
      settle.current = false;
      const el = stage.current;
      if (el) {
        el.classList.add("pv-settle");
        window.clearTimeout(settleTimer.current);
        settleTimer.current = window.setTimeout(() => el.classList.remove("pv-settle"), 90);
      }
    }
    try {
      rt.setFiles(sources());
      const targets = rt.targets(path);
      const key = pickTarget(targets, path, target);
      if (key !== target) setTarget(key);
      if (renderedKey.current !== null && renderedKey.current !== key) rt.halt();
      renderedKey.current = key;
      variantSpecs.current = specsFor(variantMode, key, targets, device, dark, landscape, typeSize);
      if (!key) {
        setResult(null);
        setVariantResults([]);
        return;
      }
      renderAll(key);
    } catch (e) {
      setResult({ tree: null, errors: [{ message: e instanceof Error ? e.message : String(e), line: 0, column: 0 }], notes: [], issues: [], stats: { views: 0, depth: 0, heavy: 0 } });
      setVariantResults([]);
    }
  };
  const scheduleRender = useCallback((delay = 120) => {
    const due = performance.now() + delay;
    if (renderDue.current && renderDue.current <= due) return;
    window.clearTimeout(renderTimer.current);
    renderDue.current = due;
    renderTimer.current = window.setTimeout(() => {
      renderDue.current = 0;
      runRender.current();
    }, delay);
  }, []);
  useEffect(
    () => () => {
      window.clearTimeout(renderTimer.current);
      window.clearTimeout(settleTimer.current);
      renderDue.current = 0;
    },
    [],
  );

  useEffect(() => {
    scheduleRender(0);
  }, [ready, path, target, dark, device, landscape, typeSize, tabCount, rt, sources, variantMode, renderAll, scheduleRender, tr]);

  const fsTick = useStore((s) => s.fsTick);
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    void reconcileSources(project.root).then((changed) => {
      if ((rt.forgetResources() || changed) && !cancelled) scheduleRender(0);
    });
    void api
      .listFiles(project.root)
      .then((files) => readStrings(project.root, files))
      .then((loc) => {
        if (!cancelled) setStrings((old) => (JSON.stringify(old) === JSON.stringify(loc) ? old : loc));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [fsTick, ready, project.root, rt, scheduleRender]);

  useEffect(() => {
    const doc = getDoc(path);
    if (!doc) return;
    const sub = doc.model.onDidChangeContent(() => scheduleRender());
    return () => sub.dispose();
  }, [path, ready, scheduleRender]);

  useEffect(() => {
    const sub = monaco.editor.onDidCreateModel(() => scheduleRender());
    return () => sub.dispose();
  }, [scheduleRender]);

  const sendLive = useCallback((next: ViewNode | null, animation?: AnimCurve | null) => {
    const ctx = liveCtx.current;
    if (ctx.live !== "live") return;
    const scheme = rootScheme(next);
    const isDark = scheme ? scheme === "dark" : ctx.dark;
    const message = JSON.stringify({ type: "render", tree: withAssets(next, ctx.assets), scheme: ctx.schemePref === "auto" ? null : isDark ? "dark" : "light", title: ctx.title, typeSize: primary.current.typeSize, animation: animation ?? null });
    if (message === lastMessage.current) return;
    lastMessage.current = message;
    void api.previewSend(message).catch((e) => {
      setLive("error");
      setLiveError(liveErrorText(e));
    });
  }, []);

  const rerenderNow = useCallback(
    (animation?: AnimCurve | null) => {
      const key = renderedKey.current;
      if (!key) return;
      const before = prevIds.current;
      const old = lastGood.current;
      const taken = !motionOff() && (animation || animates(old)) ? capture(stage.current) : null;
      const r = renderAll(key);
      const after = treeIds(r.tree);
      shots.current = taken && r.tree !== old ? { taken, curve: animation ?? null } : null;
      if (animation) {
        const entering = new Set([...after].filter((id) => !before.has(id)));
        setMotion({ curve: animation, entering, nonce: Date.now() });
      }
      prevIds.current = after;
      sendLive(r.tree ?? lastGood.current, animation);
    },
    [renderAll, sendLive],
  );

  useLayoutEffect(() => {
    const shot = shots.current;
    shots.current = null;
    const el = stage.current;
    if (!el || motionOff()) return;
    if (shot) {
      const { duration, easing } = curveCss(shot.curve ?? { kind: "default" });
      play(shot.taken, { duration, easing, delay: shot.curve?.delay ?? 0 }, !!shot.curve);
      if (shot.curve) loopTransitions(el, shot.curve);
    }
    for (const node of el.querySelectorAll<HTMLElement>("[data-loop]")) loopTransitions(node, JSON.parse(node.dataset.loop!) as AnimCurve);
  }, [result, variantResults, motion]);

  const wakeRef = useRef<() => void>(() => undefined);
  wakeRef.current = () => rerenderNow(rt.takeAnimation());
  useEffect(() => {
    if (!trusted) return;
    let frame = 0;
    rt.host = canvasHost(project.root, (name, picture) => setRemote((old) => ({ ...old, [name]: picture })));
    rt.onWake = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        wakeRef.current();
      });
    };
    return () => {
      cancelAnimationFrame(frame);
      rt.onWake = null;
      rt.host = null;
    };
  }, [rt, project.root, trusted]);

  const dispatch = useCallback(
    (ev: PreviewEvent) => {
      if (rt.dispatch(ev)) rerenderNow(rt.takeAnimation());
    },
    [rt, rerenderNow],
  );

  const setStateValue = useCallback(
    (key: string, value: V) => {
      if (rt.setStateValue(key, value)) rerenderNow();
    },
    [rt, rerenderNow],
  );

  useEffect(() => {
    if (!motion) {
      motionUntil.current = 0;
      return;
    }
    const span = (curveCss(motion.curve).duration + (motion.curve.delay ?? 0)) * 1000 + 120;
    motionUntil.current = performance.now() + span;
    const timer = window.setTimeout(() => setMotion(null), span);
    return () => window.clearTimeout(timer);
  }, [motion]);

  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setStageSize({ width: el.clientWidth, height: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const tree = result?.tree ?? lastGood.current;
  const nodeIndex = useMemo(() => indexNodes(tree), [tree]);

  useEffect(() => {
    const sel = useViewSelection.getState().sel;
    if (!sel) return;
    const node = nodeIndex.get(sel.id);
    const range = node?.src?.find((r) => sameFile(r.f, sel.path));
    if (range && (range.a !== sel.a || range.b !== sel.b)) selectView({ ...sel, a: range.a, b: range.b });
  }, [nodeIndex]);

  useEffect(() => {
    if (!selectMode) selectView(null);
  }, [selectMode]);

  useEffect(() => () => selectView(null), []);



  const pickNode = useCallback(
    (id: string) => {
      const node = nodeIndex.get(id);
      const range = node?.src?.find((r) => sameFile(r.f, path)) ?? node?.src?.[0];
      if (!range) return;
      setPicked(id);
      selectView({ path: range.f, id, type: node?.type ?? "View", a: range.a, b: range.b });
      const doc = getDoc(range.f);
      let from: { line: number; column: number };
      let to: { line: number; column: number };
      if (doc) {
        const a = doc.model.getPositionAt(range.a);
        const b = doc.model.getPositionAt(range.b);
        from = { line: a.lineNumber, column: a.column };
        to = { line: b.lineNumber, column: b.column };
      } else {
        const text = rt.sourceOf(range.f) ?? "";
        from = positionIn(text, range.a);
        to = positionIn(text, range.b);
      }
      void useStore.getState().openFile(range.f, { line: from.line, column: from.column, endLine: to.line, endColumn: to.column });
    },
    [nodeIndex, path, rt],
  );
  const effectiveDark = isWatch(device) || (rootScheme(tree) ? rootScheme(tree) === "dark" : dark);

  liveCtx.current.live = live;
  liveCtx.current.assets = assets;
  liveCtx.current.schemePref = schemePref;
  liveCtx.current.dark = dark;

  useEffect(() => {
    if (live !== "live") {
      lastMessage.current = "";
      return;
    }
    liveCtx.current.title = result ? (rt.targets(path).find((x) => x.key === target)?.label ?? "") : "";
    sendLive(tree);
  }, [live, tree, effectiveDark, schemePref, assets, rt, path, target, result, sendLive]);

  const handleMessage = useCallback(
    (text: string) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(text);
      } catch {
        return;
      }
      if (msg.type === "hello") {
        if (Number(msg.version ?? 1) < 2) useStore.getState().toast("info", t("canvas.liveOld"));
        const phoneFonts = fontsForPhone(fonts.current);
        if (phoneFonts.length) void api.previewSend(JSON.stringify({ type: "fonts", fonts: phoneFonts })).catch(() => undefined);
        const machine = typeof msg.machine === "string" ? msg.machine : null;
        const info = {
          name: modelName(machine) ?? String(msg.name ?? "iPhone"),
          width: Number(msg.width ?? 0),
          height: Number(msg.height ?? 0),
          maxFps: Number(msg.maxFps ?? 60),
        };
        setLiveInfo(info);
        const match = deviceForMachine(machine, info.width, info.height);
        if (match) setDeviceId(match.id);
        setLiveError(null);
        setLive("live");
      } else if (msg.type === "stats") {
        setLiveStats({
          fps: Number(msg.fps ?? 0),
          memoryMB: Number(msg.memoryMB ?? 0),
          cpu: Number(msg.cpu ?? 0),
          thermal: String(msg.thermal ?? "nominal"),
          lowPower: !!msg.lowPower,
          battery: Number(msg.battery ?? -1),
        });
      } else if (msg.type === "event") {
        dispatch({ id: String(msg.id), kind: msg.kind as PreviewEvent["kind"], value: msg.value });
      } else if (msg.type === "recording") {
        if (msg.state === "on") {
          setRecSince(Date.now());
          setRec("on");
        } else {
          setRec("off");
          if (msg.state === "error") useStore.getState().toast("error", t("err.recordFailed", { error: String(msg.message ?? "") }));
        }
      }
    },
    [dispatch, setDeviceId],
  );

  useEffect(() => {
    const offs = [
      on<{ session: number; message: string }>("preview://message", (e) => {
        if (e.session === session.current) handleMessage(e.message);
      }),
      on<{ session: number; part: number; parts: number; path: string | null; error: string | null }>("preview://video", (e) => {
        if (e.session !== session.current) return;
        const { toast } = useStore.getState();
        if (e.error) {
          setRec("off");
          toast("error", t("err.recordFailed", { error: e.error }));
        } else if (e.path) {
          const saved = e.path;
          setRec("off");
          toast("success", t("canvas.videoSaved"), { label: t("ctx.showInExplorer"), run: () => void revealInExplorer(saved) });
        } else {
          setRec("saving");
          setRecDone(e.parts ? (e.part + 1) / e.parts : 0);
        }
      }),
      on<{ session: number }>("preview://closed", (e) => {
        if (e.session !== session.current) return;
        session.current = 0;
        setRec("off");
        setLive("off");
        setLiveInfo(null);
        setLiveStats(null);
      }),
    ];
    return () => offs.forEach((off) => void off.then((f) => f()));
  }, [handleMessage]);

  useEffect(() => {
    if (live !== "live") setRec("off");
  }, [live]);

  useEffect(() => {
    if (rec !== "starting" && rec !== "saving") return;
    const timer = window.setTimeout(() => {
      setRec("off");
      useStore.getState().toast("error", t("canvas.recordNoAnswer"));
    }, 30000);
    return () => window.clearTimeout(timer);
  }, [rec, recDone]);

  const toggleRecording = () => {
    if (rec === "on") {
      setRecDone(0);
      setRec("saving");
      void api.previewSend(JSON.stringify({ type: "record", on: false })).catch(() => setRec("off"));
    } else if (rec === "off") {
      setRec("starting");
      void api.previewSend(JSON.stringify({ type: "record", on: true })).catch(() => setRec("off"));
    }
  };

  const stopWaiting = () => {
    if (waiting.current) window.clearTimeout(waiting.current.timer);
    waiting.current = null;
  };

  useEffect(() => {
    return () => {
      if (waiting.current) window.clearTimeout(waiting.current.timer);
      waiting.current = null;
      if (session.current) void api.previewDisconnect().catch(() => undefined);
    };
  }, []);

  useEffect(() => {
    if (!task || !waiting.current || !previewRoot.current || task.target?.root !== previewRoot.current) return;
    if (task.status === "failed" || task.status === "cancelled") {
      stopWaiting();
      setLive("off");
    }
  }, [task]);

  const [liveUdid, setLiveUdid] = usePersisted<string | null>("xwc.canvas.liveDevice", null);
  const iphone = devices.find((d) => d.udid === liveUdid) ?? devices.find((d) => d.deviceClass !== "iPad") ?? devices[0];
  const [mirror, setMirror] = useState<"off" | "starting" | "on" | "error">("off");
  const [mirrorFrame, setMirrorFrame] = useState<string | null>(null);
  const [mirrorError, setMirrorError] = useState<string | null>(null);
  const [mirrorWide, setMirrorWide] = useState(false);
  const [autoRun, setAutoRun] = usePersisted("xwc.canvas.autoRun", true);
  const mirrorId = useRef(0);
  const mirrorWanted = useRef(false);
  const runQueued = useRef(false);

  useEffect(() => {
    const subs = [
      on<{ id: number; data: string }>("mirror://frame", (f) => {
        if (!mirrorWanted.current || (mirrorId.current && f.id !== mirrorId.current)) return;
        mirrorId.current = f.id;
        setMirrorFrame(`data:image/png;base64,${f.data}`);
        setMirror("on");
      }),
      on<{ id: number; error: string | null }>("mirror://end", (e) => {
        if (e.id !== mirrorId.current) return;
        mirrorId.current = 0;
        mirrorWanted.current = false;
        setMirrorFrame(null);
        setMirror(e.error ? "error" : "off");
        setMirrorError(e.error);
      }),
    ];
    return () => {
      for (const s of subs) void s.then((u) => u());
      mirrorWanted.current = false;
      if (mirrorId.current) void api.mirrorStop(mirrorId.current).catch(() => undefined);
      mirrorId.current = 0;
    };
  }, []);

  const stopMirror = useCallback(() => {
    const id = mirrorId.current;
    mirrorWanted.current = false;
    mirrorId.current = 0;
    setMirror("off");
    setMirrorFrame(null);
    if (id) void api.mirrorStop(id).catch(() => undefined);
  }, []);

  const toggleMirror = async () => {
    if (mirrorWanted.current) {
      stopMirror();
      return;
    }
    if (!iphone) {
      setMirror("error");
      setMirrorError(t("canvas.noIphone"));
      return;
    }
    mirrorWanted.current = true;
    setMirror("starting");
    setMirrorError(null);
    try {
      const id = await api.mirrorStart(iphone.udid, iphone.osVersion ?? null);
      if (!mirrorWanted.current) {
        void api.mirrorStop(id).catch(() => undefined);
        return;
      }
      mirrorId.current = id;
    } catch (e) {
      if (!mirrorWanted.current) return;
      mirrorWanted.current = false;
      setMirror("error");
      setMirrorError(errorMessage(e));
    }
  };

  const runOnIphone = useCallback(async () => {
    const s = useStore.getState();
    if (!iphone) return;
    if (s.task?.status === "running") {
      if (s.task.action !== "run") {
        runQueued.current = true;
        return;
      }
      await s.stop();
      for (let i = 0; i < 50 && useStore.getState().task?.status === "running"; i++) await new Promise((r) => window.setTimeout(r, 100));
      if (useStore.getState().task?.status === "running") {
        runQueued.current = true;
        return;
      }
    }
    const d = useStore.getState().destination;
    if (d.kind !== "device" || d.udid !== iphone.udid) useStore.getState().setDestination({ kind: "device", udid: iphone.udid, name: iphone.name });
    await useStore.getState().build("run");
  }, [iphone]);

  useEffect(() => {
    if (task?.status === "running" || !runQueued.current) return;
    runQueued.current = false;
    if (mirrorWanted.current) void runOnIphone();
  }, [task?.status, runOnIphone]);

  useEffect(() => {
    if (mirror === "off" || mirror === "error" || !autoRun) return;
    let timer = 0;
    const root = project.root.toLowerCase();
    const saved = (e: Event) => {
      const file = String((e as CustomEvent<string>).detail ?? "");
      if (!/\.swift$/i.test(file) || !file.toLowerCase().startsWith(root)) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void runOnIphone(), 700);
    };
    window.addEventListener("xwc:saved", saved);
    return () => {
      window.removeEventListener("xwc:saved", saved);
      window.clearTimeout(timer);
    };
  }, [mirror, autoRun, project.root, runOnIphone]);
  const owned = devices
    .map((d) => (d.productType ? deviceForMachine(d.productType, 0, 0) : undefined))
    .filter((d, i, all): d is DeviceSpec => !!d && all.findIndex((x) => x?.id === d.id) === i);

  useEffect(() => {
    if (!iphone?.productType) return;
    let chosen: string | null = "";
    try {
      chosen = localStorage.getItem("xwc.canvas.device");
    } catch {}
    if (chosen !== null) return;
    const own = deviceForMachine(iphone.productType, 0, 0);
    if (own) setDeviceId(own.id);
  }, [iphone?.productType, setDeviceId]);

  const waitForApp = (ms: number) => {
    if (!iphone) return;
    stopWaiting();
    const udid = iphone.udid;
    setLive("waiting");
    setLiveError(null);
    const step = async () => {
      const w = waiting.current;
      if (!w) return;
      try {
        const res = await api.previewConnect(udid);
        if (waiting.current !== w) {
          void api.previewDisconnect().catch(() => undefined);
          return;
        }
        waiting.current = null;
        session.current = res.session;
        handleMessage(res.hello);
      } catch (e) {
        if (waiting.current !== w) return;
        if (Date.now() > w.until || !appNotOpen(e)) {
          waiting.current = null;
          setLive("error");
          setLiveError(liveErrorText(e));
          return;
        }
        w.timer = window.setTimeout(() => void step(), 2000);
      }
    };
    waiting.current = { until: Date.now() + ms, timer: window.setTimeout(() => void step(), 1000) };
  };

  const connect = async () => {
    if (live === "live" || live === "connecting" || live === "waiting") {
      stopWaiting();
      session.current = 0;
      await api.previewDisconnect().catch(() => undefined);
      setLive("off");
      setLiveInfo(null);
      setLiveStats(null);
      return;
    }
    if (!iphone) {
      setLive("error");
      setLiveError(t("canvas.noIphone"));
      return;
    }
    setLive("connecting");
    setLiveError(null);
    try {
      const res = await api.previewConnect(iphone.udid);
      session.current = res.session;
      handleMessage(res.hello);
    } catch (e) {
      session.current = 0;
      if (appNotOpen(e)) {
        waitForApp(5 * 60 * 1000);
        return;
      }
      setLive("error");
      setLiveError(liveErrorText(e));
    }
  };

  const install = async () => {
    if (!iphone) return;
    const prepared = await api.previewPrepare().catch((e) => {
      useStore.getState().toast("error", errorMessage(e));
      return null;
    });
    if (!prepared) return;
    previewRoot.current = prepared.root;
    await useStore.getState().runTask(
      t("canvas.installing"),
      "run",
      () => api.startBuild({ root: prepared.root, action: "run", configuration: "debug", destination: { kind: "device", udid: iphone.udid, name: iphone.name } }),
      { root: prepared.root, ios: true, udid: iphone.udid, deviceName: iphone.name },
    );
    if (useStore.getState().task?.status === "running") waitForApp(10 * 60 * 1000);
  };

  const reload = () => {
    rt.resetState();
    rt.forgetWeb();
    setRemote((old) => Object.fromEntries(Object.entries(old).filter(([name]) => !/^remote:https?:/i.test(name))));
    rerenderNow();
  };

  const targets = useMemo(() => (ready ? rt.targets(path) : []), [ready, rt, path, result]);
  const mirroring = mirror === "on" || mirror === "starting";
  const mirrorDevice = (iphone?.productType ? deviceForMachine(iphone.productType, 0, 0) : undefined) ?? baseDevice;
  const mirrorScreen = screenOf(mirrorDevice, mirrorWide);
  const mirrorBox = frameOf(mirrorDevice, mirrorScreen);
  const mirrorZoom = zoomPref === "fit" ? (stageSize.width && stageSize.height ? Math.min((stageSize.width - 24) / mirrorBox.width, (stageSize.height - 24) / mirrorBox.height, 1) : 0.5) : Number(zoomPref) / 100;
  const screen = screenOf(device, landscape);
  const frame = frameOf(device, screen);
  const fit = stageSize.width && stageSize.height ? Math.min((stageSize.width - 24) / frame.width, (stageSize.height - 24) / frame.height, 1) : 0.5;
  const zoom = zoomPref === "fit" ? fit : Number(zoomPref) / 100;
  const showVariants = variantMode !== "off" && variantResults.length > 0;
  const variantFrames = variantResults.map((v) => {
    const sc = screenOf(v.device, v.landscape);
    return { screen: sc, frame: frameOf(v.device, sc) };
  });
  const variantWidth = variantFrames.reduce((sum, v) => sum + v.frame.width, 0) + 28 * Math.max(variantResults.length - 1, 0);
  const variantHeight = variantFrames.reduce((max, v) => Math.max(max, v.frame.height), 0) + 60;
  const variantFit = stageSize.width && stageSize.height && variantWidth ? Math.min((stageSize.width - 24) / variantWidth, (stageSize.height - 24) / variantHeight, 1) : 0.4;
  const variantZoom = zoomPref === "fit" ? variantFit : Number(zoomPref) / 100;
  const openVariants = (e: React.MouseEvent<HTMLButtonElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const item = (mode: VariantMode, label: string, disabled = false): MenuEntry => ({ type: "item", label, checked: variantMode === mode, disabled, onSelect: () => setVariantMode(mode) });
    variantMenu.toggle({
      x: r.left,
      y: r.bottom + 4,
      entries: [
        item("off", t("canvas.variants.off")),
        { type: "separator" },
        item("scheme", t("canvas.variants.scheme")),
        item("devices", t("canvas.variants.devices")),
        item("previews", t("canvas.variants.previews"), targets.length < 2),
        item("type", t("canvas.variants.type")),
        item("orientation", t("canvas.variants.orientation")),
      ],
    });
  };
  const languages = Object.keys(strings.tables).sort((a, b) => languageName(a).localeCompare(languageName(b)));
  const openLang = (e: React.MouseEvent<HTMLButtonElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    langMenu.toggle({
      x: r.left,
      y: r.bottom + 4,
      entries: [
        { type: "title", label: t("canvas.language") },
        { type: "item", label: t("canvas.languageSource", { name: languageName(strings.source) }), checked: !activeLang, onSelect: () => setLang("") },
        { type: "separator" },
        ...languages.map((code): MenuEntry => ({ type: "item", label: `${languageName(code)} · ${code}`, checked: activeLang === code, onSelect: () => setLang(code) })),
      ],
    });
  };
  const openType = (e: React.MouseEvent<HTMLButtonElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    typeMenu.toggle({
      x: r.left,
      y: r.bottom + 4,
      entries: [
        { type: "title", label: t("canvas.textSize") },
        ...TYPE_SIZES.map(([name]): MenuEntry => ({
          type: "item",
          label: name === "large" ? `${TYPE_LABELS[name]} · ${t("canvas.textSizeDefault")}` : TYPE_LABELS[name],
          checked: typeSize === name,
          onSelect: () => setTypeSize(name),
        })),
      ],
    });
  };
  const looking = useRef<(request: LookRequest) => Promise<LookResult>>(() => Promise.reject(new Error("closed")));
  looking.current = async (request) => {
    if (!trusted) throw new Error("The project is in restricted mode, so the Canvas shows nothing.");
    if (mirroring) throw new Error("The Canvas shows the screen of the user's iPhone, which is never shared with the assistant. The user can close the iPhone screen to go back to the preview.");
    if (useStore.getState().sheet) throw new Error("A window covers the Canvas. Try again when the user closes it.");
    await reconcileSources(project.root);
    const loc = await readStrings(project.root, await api.listFiles(project.root).catch(() => []));
    const codes = Object.keys(loc.tables);
    if (request.language && request.language !== loc.source && !codes.includes(request.language)) throw new Error(`No translation for ${request.language}. Found: ${[loc.source, ...codes].join(", ")}.`);
    setStrings((old) => (JSON.stringify(old) === JSON.stringify(loc) ? old : loc));
    rt.setFiles(sourcesRef.current());
    const choices = rt.targets(path);
    const wanted = request.view?.trim().toLowerCase();
    const hit = wanted ? (choices.find((c) => c.label.toLowerCase() === wanted) ?? choices.find((c) => c.label.toLowerCase().includes(wanted))) : undefined;
    if (wanted && !hit) throw new Error(`No view named ${request.view} in this file. Found: ${choices.map((c) => c.label).join(", ") || "none"}.`);
    const before = { schemePref, zoomPref, selectMode, variantMode, lang };
    if (request.dark !== undefined) setSchemePref(request.dark ? "dark" : "light");
    if (request.language !== undefined) setLang(request.language === loc.source ? "" : request.language);
    setZoomPref("fit");
    setSelectMode(false);
    setVariantMode("off");
    if (hit) setTarget(hit.key);
    scheduleRender(0);
    const restore = () => {
      setSchemePref(before.schemePref);
      setLang(before.lang);
      setZoomPref(before.zoomPref);
      setSelectMode(before.selectMode);
      setVariantMode(before.variantMode);
    };
    for (let i = 0; i < 12; i++) {
      await new Promise((done) => window.setTimeout(done, 250));
      if (i >= 4 && !resultRef.current?.waiting) break;
    }
    const screen = stage.current?.querySelector<HTMLElement>(".pv-screen");
    const now = resultRef.current;
    if (!screen || !now?.tree || now.errors.length) {
      restore();
      const first = now?.errors[0];
      throw new Error(first ? `The Canvas cannot draw this view. ${first.line > 0 ? `Line ${first.line}: ` : ""}${first.message}` : "This file has no view to show.");
    }
    const area = screen.getBoundingClientRect();
    return {
      area,
      zoom: area.width / Math.max(1, screen.offsetWidth),
      shown: choices.find((c) => c.key === renderedKey.current)?.label ?? "view",
      device: device.name,
      dark: screen.dataset.dark === "1",
      views: choices.map((c) => c.label),
      languages: codes.length ? [loc.source, ...codes] : [],
      problems: now.issues.filter((i) => !i.message.startsWith("~")).map((i) => `${i.line > 0 ? `line ${i.line}: ` : ""}${i.kind === "error" ? i.message : i.kind === "skipped" ? `skipped ${i.message}` : `not supported by the Canvas: ${i.message.replace(/^\?/, "")}`}`).slice(0, 20),
      restore,
    };
  };
  useEffect(() => (ready ? openEye(path, (request) => looking.current(request)) : undefined), [ready, path]);
  const perf = result ? estimatePerf(device, result.stats) : null;
  const simulated = (result?.notes ?? []).filter((n) => n.startsWith("~")).map((n) => n.slice(1));
  const error = result?.errors[0];
  const issueMenu = useMenu();
  const failures = (result?.issues ?? []).filter((i) => i.kind !== "unsupported");
  const gaps = (result?.issues ?? []).filter((i) => i.kind === "unsupported" && !i.message.startsWith("~"));
  const openIssues = (e: React.MouseEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const entry = (i: Issue): MenuEntry => {
      const file = i.file;
      const located = file !== undefined && i.line > 0;
      return {
        type: "item",
        label: issueText(i),
        detail: located ? `${basename(file)}:${i.line}` : undefined,
        disabled: !located,
        danger: i.kind === "error",
        onSelect: () => {
          if (located) void useStore.getState().openFile(file, { line: i.line, column: i.column });
        },
      };
    };
    const entries: MenuEntry[] = [];
    if (failures.length) entries.push({ type: "title", label: t("canvas.issues.errors") }, ...failures.slice(0, 20).map(entry));
    if (failures.length && gaps.length) entries.push({ type: "separator" });
    if (gaps.length) entries.push({ type: "title", label: t("canvas.issues.gaps") }, ...gaps.slice(0, 30).map(entry));
    issueMenu.toggle({ x: r.left, y: r.top - 6, minWidth: 320, entries });
  };

  const entering = motion?.entering;
  const measure = useCallback(
    (key: string, width: number, height: number) => {
      if (!rt.setMeasured(key, width, height)) return;
      settle.current = true;
      scheduleRender(Math.max(30, motionUntil.current - performance.now()));
    },
    [rt, scheduleRender],
  );
  const arrange = useCallback<NonNullable<RenderEnv["arrange"]>>((key, proposal, gauge) => rt.arrange(key, proposal, gauge), [rt]);
  const native = useMemo(() => nativeApi(project.root), [project.root]);
  const env = useMemo<RenderEnv>(
    () => ({
      dark: effectiveDark,
      tint: accent ? (cssColor({ rgba: effectiveDark && accent.dark ? accent.dark : accent.light }, false) ?? "#0A84FF") : (cssColor({ name: "blue" }, effectiveDark) ?? "#0A84FF"),
      buttonStyle: "automatic",
      controlSize: "regular",
      listStyle: "automatic",
      pickerStyle: "automatic",
      textFieldStyle: "automatic",
      disabled: false,
      inList: false,
      watch: isWatch(device),
      assets,
      dispatch,
      entering,
      measure,
      arrange,
      native,
    }),
    [effectiveDark, accent, assets, dispatch, entering, measure, arrange, device, native],
  );
  const variantEnvs = useMemo(
    () =>
      variantResults.map((v) => {
        const isDark = isWatch(v.device) || (rootScheme(v.tree) ? rootScheme(v.tree) === "dark" : v.dark);
        return { ...env, dark: isDark, watch: isWatch(v.device), tint: cssColor({ name: "blue" }, isDark) ?? "#0A84FF" };
      }),
    [env, variantResults],
  );
  const preview = useMemo(() => (tree ? <Node node={tree} env={env} axis="y" edge={expands(tree).y ? 3 : 0} /> : null), [tree, env]);

  return (
    <div className="canvas">
      <div className="canvas-bar">
        <span className="canvas-title">{t("canvas.title")}</span>
        <span className="grow" />
        <button className={`icon-btn${dockOpen ? " on" : ""}`} title={t("canvas.dock.toggle")} onClick={() => setDockOpen(!dockOpen)}>
          <ListTree size={14} />
        </button>
        {languages.length > 0 && (
          <button className={`icon-btn${activeLang ? " on" : ""}`} title={activeLang ? `${t("canvas.language")} · ${languageName(activeLang)}` : t("canvas.language")} onClick={openLang}>
            <Languages size={14} />
          </button>
        )}
        {langMenu.node}
        <button className={`icon-btn${selectMode ? " on" : ""}`} title={t(selectMode ? "canvas.selectOn" : "canvas.selectOff")} onClick={() => (setSelectMode(!selectMode), setPicked(null))}>
          <MousePointer2 size={14} />
        </button>
        <button className={`icon-btn${variantMode !== "off" ? " on" : ""}`} title={t("canvas.variants")} onClick={openVariants}>
          <LayoutGrid size={14} />
        </button>
        {variantMenu.node}
        <button className={`icon-btn${landscape && !isWatch(device) ? " on" : ""}`} title={isWatch(device) ? t("canvas.watchRotate") : t("canvas.rotate")} disabled={isWatch(device)} onClick={() => setLandscape(!landscape)}>
          <RotateCwSquare size={14} />
        </button>
        <button className={`icon-btn${typeSize !== "large" ? " on" : ""}`} title={t("canvas.textSize")} onClick={openType}>
          <ALargeSmall size={15} />
        </button>
        {typeMenu.node}
        {cover && (
          <button className={`icon-btn${folded ? " on" : ""}`} title={t(folded ? "canvas.unfold" : "canvas.fold")} onClick={() => setFolded(!folded)}>
            {folded ? <UnfoldHorizontal size={14} /> : <FoldHorizontal size={14} />}
          </button>
        )}
        <DevicePicker device={baseDevice} owned={owned} onChange={setDeviceId} />
        <button
          className="icon-btn"
          title={t(schemePref === "auto" ? "canvas.schemeAuto" : schemePref === "dark" ? "canvas.schemeDark" : "canvas.schemeLight")}
          onClick={() => setSchemePref(schemePref === "auto" ? "light" : schemePref === "light" ? "dark" : "auto")}
        >
          {schemePref === "auto" ? <SunMoon size={15} /> : schemePref === "dark" ? <Moon size={15} /> : <Sun size={15} />}
        </button>
        <button
          className="icon-btn canvas-zoom-btn"
          title={t("canvas.zoomFit")}
          onClick={() => setZoomPref(zoomPref === "fit" ? "100" : zoomPref === "100" ? "75" : zoomPref === "75" ? "50" : "fit")}
        >
          {zoomPref === "fit" ? <Maximize size={14} /> : `${zoomPref}%`}
        </button>
        <button className="icon-btn" title={t("canvas.reset")} onClick={reload}>
          <RotateCcw size={14} />
        </button>
        <button className="icon-btn" title={t("canvas.close")} onClick={onClose}>
          <X size={15} />
        </button>
      </div>
      <div className="canvas-live">
        {targets.length > 1 && (
          <Select width={150} value={target ?? ""} options={targets.map((x) => ({ value: x.key, label: x.label }))} onChange={(v) => setTarget(v)} />
        )}
        {devices.length > 1 && (
          <Select
            width={140}
            value={iphone?.udid ?? ""}
            options={devices.map((d) => ({ value: d.udid, label: `${d.name.trim() || "iPhone"} · ${modelName(d.productType) ?? d.deviceClass ?? ""}` }))}
            onChange={(v) => {
              if (v === iphone?.udid) return;
              if (session.current) {
                session.current = 0;
                void api.previewDisconnect().catch(() => undefined);
                setLive("off");
                setLiveInfo(null);
                setLiveStats(null);
              }
              setLiveUdid(v);
            }}
          />
        )}
        {project.kind === "iosApp" && (
          <button className={`chip live-chip ${mirror === "on" ? "live" : mirror === "starting" ? "connecting" : "off"}`} onClick={() => void toggleMirror()} title={t("canvas.mirrorHint")}>
            <MonitorSmartphone size={12} />
            {mirror === "on" ? t("canvas.mirrorOn") : mirror === "starting" ? t("canvas.mirrorStarting") : t("canvas.mirrorOff")}
          </button>
        )}
        {mirroring && (
          <>
            <button className="btn small" disabled={!iphone} onClick={() => void runOnIphone()} title={t("canvas.mirrorRunHint")}>
              {t("canvas.mirrorRun")}
            </button>
            <button className={`chip live-chip${autoRun ? " live" : ""}`} onClick={() => setAutoRun(!autoRun)} title={t("canvas.autoRunHint")}>
              <RefreshCw size={11} />
              {t("canvas.autoRun")}
            </button>
          </>
        )}
        {mirror === "error" && mirrorError && (
          <span className="canvas-live-error" title={mirrorError}>
            {mirrorError}
          </span>
        )}
        <button className={`chip live-chip ${live}`} onClick={() => void connect()} title={t("canvas.liveHint")}>
          <Smartphone size={12} />
          {live === "live"
            ? t("canvas.liveOn", { name: liveInfo?.name ?? "iPhone" })
            : live === "connecting"
              ? t("canvas.connecting")
              : live === "waiting"
                ? t("canvas.waiting")
                : t("canvas.liveOff")}
        </button>
        {live === "live" && iphone && (
          <button
            className="icon-btn"
            title={t("canvas.screenshot")}
            disabled={shooting}
            onClick={() => {
              setShooting(true);
              void takeScreenshot(iphone).finally(() => setShooting(false));
            }}
          >
            {shooting ? <span className="spinner" /> : <Camera size={13} />}
          </button>
        )}
        {live === "live" && (
          <button className={`icon-btn rec-btn ${rec}`} title={rec === "on" ? t("canvas.stopRecording") : t("canvas.record")} disabled={rec === "starting" || rec === "saving"} onClick={toggleRecording}>
            {rec === "starting" || rec === "saving" ? <span className="spinner" /> : rec === "on" ? <Square size={10} fill="currentColor" /> : <Circle size={11} fill="currentColor" />}
          </button>
        )}
        {rec === "on" && <RecClock since={recSince} />}
        {rec === "saving" && <span className="canvas-stats">{t("canvas.savingVideo", { percent: Math.round(recDone * 100) })}</span>}
        {live === "error" && (
          <span className="canvas-live-error" title={liveError ?? ""}>
            {liveError}
          </span>
        )}
        {(live === "error" || live === "waiting") && iphone && (
          <button className="btn small" title={t("canvas.installHint")} onClick={() => void install()}>
            {t("canvas.installApp")}
          </button>
        )}
        {live === "live" && liveStats && (
          <span className="canvas-stats">
            <Zap size={11} />
            {t("canvas.liveStats", {
              fps: Math.round(liveStats.fps),
              max: liveInfo?.maxFps ?? 60,
              mem: Math.round(liveStats.memoryMB),
              cpu: Math.round(liveStats.cpu),
              thermal: t(`canvas.thermal.${liveStats.thermal}` as Parameters<typeof t>[0]),
            })}
          </span>
        )}
      </div>
      <div className="canvas-stage" ref={stage}>
        <PreviewBoundary resetKey={result}>
        {!trusted ? (
          <div className="canvas-empty">{t("canvas.restricted")}</div>
        ) : !ready ? (
          <div className="canvas-empty">{t("canvas.loading")}</div>
        ) : mirroring ? (
          <div className="canvas-zoom" style={{ width: mirrorBox.width * mirrorZoom, height: mirrorBox.height * mirrorZoom }}>
            <div style={{ transform: `scale(${mirrorZoom})`, transformOrigin: "0 0", width: mirrorBox.width, height: mirrorBox.height, position: "relative" }}>
              <DeviceFrame device={mirrorDevice} screen={mirrorScreen} typeSize="large" dark background="black" bare>
                {mirrorFrame ? (
                  <img className="mirror-img" src={mirrorFrame} alt={t("canvas.mirrorOn")} draggable={false} onLoad={(e) => setMirrorWide(e.currentTarget.naturalWidth > e.currentTarget.naturalHeight)} />
                ) : (
                  <div className="mirror-wait">
                    <span className="spinner" />
                    {t("canvas.mirrorStarting")}
                  </div>
                )}
              </DeviceFrame>
            </div>
          </div>
        ) : !tree ? (
          <div className="canvas-empty">{targets.length ? (error ? `${t("canvas.error")} ${error.message}` : t("canvas.nothing")) : t("canvas.noViews")}</div>
        ) : showVariants ? (
          <div className="canvas-variants" style={{ width: variantWidth * variantZoom, height: variantHeight * variantZoom }}>
            <div style={{ transform: `scale(${variantZoom})`, transformOrigin: "0 0", width: variantWidth, height: variantHeight, display: "flex", gap: 28, alignItems: "flex-start" }}>
              {variantResults.map((v, vi) => (
                <div key={v.key} className="canvas-variant">
                  <div className="canvas-variant-label" style={{ fontSize: 12 / variantZoom, height: 18 / variantZoom }}>
                    {v.label}
                  </div>
                  <div style={{ position: "relative", width: variantFrames[vi].frame.width, height: variantFrames[vi].frame.height }}>
                    <DeviceFrame device={v.device} screen={variantFrames[vi].screen} typeSize={v.typeSize} motion={motion?.curve} dark={rootScheme(v.tree) ? rootScheme(v.tree) === "dark" : v.dark} background={screenBackground(v.tree)}>
                      {v.tree && <Node node={v.tree} env={variantEnvs[vi]} axis="y" edge={expands(v.tree).y ? 3 : 0} />}
                    </DeviceFrame>
                    {selectMode && v.tree && <SelectLayer zoom={variantZoom} nodes={indexNodes(v.tree)} path={path} picked={picked} onPick={pickNode} tree={v.tree} />}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="canvas-zoom" style={{ width: frame.width * zoom, height: frame.height * zoom }}>
            <div style={{ transform: `scale(${zoom})`, transformOrigin: "0 0", width: frame.width, height: frame.height, position: "relative" }}>
              <DeviceFrame device={device} screen={screen} typeSize={typeSize} motion={motion?.curve} dark={effectiveDark} background={screenBackground(tree)}>
                {preview}
              </DeviceFrame>
              {selectMode && <SelectLayer zoom={zoom} nodes={nodeIndex} path={path} picked={picked} onPick={pickNode} tree={tree} />}
            </div>
          </div>
        )}
        </PreviewBoundary>
      </div>
      {dockOpen && trusted && ready && (
        <CanvasDock tab={dockTab} onTab={setDockTab} onClose={() => setDockOpen(false)} tree={tree} picked={picked} onPick={pickNode} stage={stage.current} entries={stateList} onSet={setStateValue} onReload={reload} />
      )}
      <div className="canvas-foot">
        {error && (
          <span className="canvas-err" title={error.message}>
            {error.line > 0 ? t("canvas.syntax", { line: error.line, message: error.message }) : `${t("canvas.error")} ${error.message}`}
          </span>
        )}
        {!mirroring && failures.length + gaps.length > 0 && (
          <button className={`canvas-issues${failures.length ? " bad" : ""}`} onClick={openIssues}>
            {tn("canvas.issues", failures.length + gaps.length)}
          </button>
        )}
        {issueMenu.node}
        {perf && !mirroring && (
          <span className={`canvas-perf ${perf.level}`} title={t("canvas.perfHint")}>
            {device.chip} · {device.ram} GB · {device.hz} Hz · {t(`canvas.perf.${perf.level}`)} · {t("canvas.frameTime", { ms: perf.frameMs.toFixed(1), budget: perf.budgetMs })}
          </span>
        )}
        {simulated.length > 0 && <span className="canvas-note" title={simulated.join(", ")}>{t("canvas.simulated", { list: simulated.slice(0, 3).join(", ") })}</span>}
      </div>
    </div>
  );
}

function issueText(i: Issue): string {
  const m = i.message;
  if (i.kind === "skipped") return t("canvas.issue.skipped", { name: m });
  if (i.kind === "error") return m;
  if (m.startsWith(".")) return t("canvas.issue.modifier", { name: m });
  if (m.startsWith("?")) return t("canvas.issue.member", { name: m.slice(1) });
  return t("canvas.issue.placeholder", { name: m });
}

function specsFor(mode: VariantMode, key: string | null, targets: { key: string; label: string }[], device: DeviceSpec, dark: boolean, landscape: boolean, typeSize: string): VariantSpec[] {
  if (!key || mode === "off") return [];
  const base = { device, dark, target: key, landscape, typeSize };
  if (mode === "scheme") {
    return [
      { ...base, key: "light", label: t("canvas.light"), dark: false },
      { ...base, key: "dark", label: t("canvas.dark"), dark: true },
    ];
  }
  if (mode === "devices") {
    const inner = DEVICES.find((d) => d.fold === device.id) ?? (device.fold ? device : null);
    const outer = inner && coverOf(inner);
    if (inner && outer) {
      return [
        { ...base, key: outer.id, label: t("canvas.folded"), device: outer },
        { ...base, key: inner.id, label: t("canvas.unfolded"), device: inner },
      ];
    }
    const ids =
      device.family === "iPad"
        ? ["ipadmini", device.id, device.id === "ipadpro13" ? "ipadair11" : "ipadpro13"]
        : isWatch(device)
          ? ["watchse3_40", device.id, device.id === "watchultra3" ? "watchs11_42" : "watchultra3"]
          : ["iphonese", device.id, device.id === "iphone17promax" ? "iphone13mini" : "iphone17promax"];
    const unique = [...new Set(ids)].map((id) => deviceById(id));
    unique.sort((a, b) => a.height - b.height);
    return unique.map((d) => ({ ...base, key: d.id, label: d.name, device: d }));
  }
  if (mode === "type") {
    return ["xSmall", "large", "xxxLarge", "accessibility3"].map((size) => ({ ...base, key: size, label: TYPE_LABELS[size], typeSize: size }));
  }
  if (mode === "orientation") {
    return [
      { ...base, key: "portrait", label: t("canvas.portrait"), landscape: false },
      { ...base, key: "landscape", label: t("canvas.landscape"), landscape: true },
    ];
  }
  return targets.slice(0, 6).map((x) => ({ ...base, key: x.key, label: x.label, target: x.key }));
}

function SelectLayer({ zoom, nodes, path, picked, onPick, tree }: { zoom: number; nodes: Map<string, ViewNode>; path: string; picked: string | null; onPick: (id: string) => void; tree: ViewNode }) {
  const cursor = useStore((s) => s.cursor);
  const marked = useMemo(() => {
    const doc = getDoc(path);
    let ids: string[] = [];
    if (doc) {
      const line = Math.min(cursor.line, doc.model.getLineCount());
      const offset = doc.model.getOffsetAt({ lineNumber: line, column: cursor.column });
      let best: SrcRange | null = null;
      const hits: { id: string; r: SrcRange }[] = [];
      for (const [id, n] of nodes) {
        for (const r of n.src ?? []) {
          if (!sameFile(r.f, path) || offset < r.a || offset > r.b) continue;
          hits.push({ id, r });
          if (!best || r.b - r.a < best.b - best.a) best = r;
          break;
        }
      }
      const b = best;
      if (b) ids = hits.filter((h) => h.r.a === b.a && h.r.b === b.b).map((h) => h.id);
    }
    return picked && ids.length === 0 ? [picked] : ids;
  }, [cursor, nodes, path, picked]);
  const layer = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [boxes, setBoxes] = useState<{ key: string; kind: "hover" | "mark"; x: number; y: number; w: number; h: number }[]>([]);
  const [moved, setMoved] = useState(0);

  useEffect(() => {
    const screen = layer.current?.parentElement?.querySelector<HTMLElement>(".pv-screen");
    if (!screen) return;
    const idAt = (target: EventTarget | null) => {
      const el = (target as Element | null)?.closest?.("[data-pv]");
      const id = el?.getAttribute("data-pv");
      return id && nodes.has(id) ? id : null;
    };
    const block = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
    };
    const click = (e: Event) => {
      block(e);
      const id = idAt(e.target);
      if (id) onPick(id);
    };
    const move = (e: Event) => setHover(idAt(e.target));
    const leave = () => setHover(null);
    const scroll = () => setMoved((n) => n + 1);
    const blocked = ["pointerdown", "mousedown", "mouseup", "dblclick", "keydown", "input", "change"] as const;
    for (const type of blocked) screen.addEventListener(type, block, true);
    screen.addEventListener("click", click, true);
    screen.addEventListener("mousemove", move, true);
    screen.addEventListener("mouseleave", leave);
    screen.addEventListener("scroll", scroll, true);
    screen.classList.add("pv-selecting");
    return () => {
      for (const type of blocked) screen.removeEventListener(type, block, true);
      screen.removeEventListener("click", click, true);
      screen.removeEventListener("mousemove", move, true);
      screen.removeEventListener("mouseleave", leave);
      screen.removeEventListener("scroll", scroll, true);
      screen.classList.remove("pv-selecting");
    };
  }, [nodes, onPick]);

  useLayoutEffect(() => {
    const host = layer.current;
    if (!host) return;
    const origin = host.getBoundingClientRect();
    const out: typeof boxes = [];
    const add = (id: string, kind: "hover" | "mark") => {
      const els = host.parentElement?.querySelectorAll<HTMLElement>(`[data-pv="${CSS.escape(id)}"]`) ?? [];
      els.forEach((el, i) => {
        const r = el.getBoundingClientRect();
        if (!r.width && !r.height) return;
        out.push({ key: `${kind}:${id}:${i}`, kind, x: (r.left - origin.left) / zoom, y: (r.top - origin.top) / zoom, w: r.width / zoom, h: r.height / zoom });
      });
    };
    for (const id of marked) add(id, "mark");
    if (hover && !marked.includes(hover)) add(hover, "hover");
    setBoxes(out);
  }, [hover, marked, zoom, tree, moved]);

  return (
    <div ref={layer} className="pv-select-layer">
      {boxes.map((b) => (
        <div key={b.key} className={`pv-select-box ${b.kind}`} style={{ left: b.x, top: b.y, width: b.w, height: b.h }}>
          {b.kind === "mark" && b.key === boxes.find((x) => x.kind === "mark")?.key && <span className="pv-select-tag">{nodes.get(b.key.split(":")[1])?.type}</span>}
        </div>
      ))}
    </div>
  );
}

function RecClock({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, []);
  const s = Math.max(0, Math.floor((now - since) / 1000));
  return (
    <span className="rec-clock">
      {Math.floor(s / 60)}:{String(s % 60).padStart(2, "0")}
    </span>
  );
}

function DevicePicker({ device, owned, onChange }: { device: DeviceSpec; owned: DeviceSpec[]; onChange: (id: string) => void }) {
  const menu = useMenu();
  const item = (d: DeviceSpec): Extract<MenuEntry, { type: "item" }> => ({
    type: "item",
    label: d.name,
    detail: d.mm ? `${d.mm} mm · ${d.width} × ${d.height} pt` : `${d.inches}″ · ${d.hz} Hz`,
    checked: d.id === device.id,
    onSelect: () => onChange(d.id),
  });
  const open = (e: React.MouseEvent<HTMLButtonElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const entries: MenuEntry[] = [];
    if (owned.length) entries.push({ type: "title", label: t(owned.length > 1 ? "canvas.connected" : "canvas.yourIphone") }, ...owned.map((d) => ({ ...item(d), icon: <Smartphone size={13} /> })), { type: "separator" });
    for (const family of FAMILIES) {
      const models = DEVICES.filter((d) => d.family === family);
      if (models.length === 1) entries.push(item(models[0]));
      else if (models.length > 1) entries.push({ type: "submenu", label: family === "iPad" ? "iPad" : family === "Watch" ? t("canvas.watch") : `iPhone ${family}`, checked: device.family === family, entries: models.map(item) });
    }
    menu.toggle({ x: r.left, y: r.bottom + 4, minWidth: Math.max(r.width, 170), entries });
  };
  return (
    <>
      <button className={`select${menu.isOpen ? " open" : ""}`} style={{ width: 136 }} title={`${device.name} · ${device.width} × ${device.height} pt · ${device.chip}`} onClick={open}>
        <span className="ellipsis">{device.name}</span>
        <ChevronsUpDown size={13} className="faint" />
      </button>
      {menu.node}
    </>
  );
}

function DeviceFrame({ device, screen, typeSize, dark, background, motion, bare, children }: { device: DeviceSpec; screen: Screen; typeSize: string; dark: boolean; background: string; motion?: AnimCurve | null; bare?: boolean; children: React.ReactNode }) {
  const anim = motion ? curveCss(motion) : null;
  const [layer, setLayer] = useState<HTMLDivElement | null>(null);
  const info = useMemo<ScreenInfo>(
    () => ({ el: layer, width: screen.width, height: screen.height, top: screen.top, bottom: screen.bottom, ipad: !!screen.ipad, watch: !!screen.watch, landscape: !!screen.landscape }),
    [layer, screen.width, screen.height, screen.top, screen.bottom, screen.ipad, screen.watch, screen.landscape],
  );
  const fg = dark ? "#fff" : "#000";
  const home = device.cutout === "none" && !screen.ipad && !screen.watch;
  const statusPad = screen.ipad ? "0 22px" : home ? "0 8px" : "0 30px";
  const lift = home || screen.ipad ? 0 : device.cutout === "island" ? 6 : 2;
  const classes = ["device-frame", home ? "home-button" : "", screen.ipad ? "ipad" : "", screen.watch ? "watch" : "", screen.landscape ? "landscape" : "", device.crease ? "crease" : ""].filter(Boolean).join(" ");
  return (
    <div className={classes} style={{ borderRadius: screen.watch ? device.radius + 14 : home ? 54 : device.radius + (screen.ipad ? 18 : 12) }}>
      <div
        className={`pv-screen${anim ? " pv-animating" : ""}`}
        data-dark={dark ? "1" : "0"}
        style={
          {
            "--pv-anim-dur": anim ? `${anim.duration}s` : undefined,
            "--pv-anim-ease": anim?.easing,
            "--pv-anim-delay": motion?.delay ? `${motion.delay}s` : undefined,
            width: screen.width,
            height: screen.height,
            borderRadius: device.radius,
            background: cssColor({ name: background }, dark),
            color: fg,
            "--pv-corner": `${device.radius}px`,
            "--pv-safe-top": `${screen.top}px`,
            "--pv-safe-bottom": `${screen.bottom}px`,
            "--pv-safe-left": `${screen.left}px`,
            "--pv-safe-right": `${screen.right}px`,
            "--pv-type": typeScale(typeSize) * (screen.watch ? (device.mm ?? 45) <= 41 ? 0.88 : (device.mm ?? 45) <= 44 ? 0.94 : 1 : 1),
            colorScheme: dark ? "dark" : "light",
          } as React.CSSProperties
        }
      >
        {bare && children}
        {!bare && screen.watch && (
          <div className="pv-status watch" style={{ height: screen.top, color: fg }}>
            <span className="pv-watch-time">10:09</span>
          </div>
        )}
        {!bare && screen.top > 0 && !screen.watch && (
          <div className={`pv-status${screen.ipad ? " ipad" : ""}`} style={{ height: screen.top, color: fg, padding: statusPad }}>
            <span className="pv-time" style={{ paddingTop: lift }}>
              9:41{screen.ipad && <span className="pv-date">Mon Jun 9</span>}
            </span>
            <span className="pv-status-icons" style={{ paddingTop: lift }}>
              <StatusIcons small={screen.ipad} />
            </span>
          </div>
        )}
        {device.cutout === "island" && <div className="pv-island" />}
        {device.cutout === "notch" && <div className="pv-notch" />}
        {device.cutout === "hole" && <div className="pv-hole" />}
        {!bare && (
          <div className="pv-safe" style={{ padding: `${screen.top}px ${screen.right}px ${screen.bottom}px ${screen.left}px` }}>
            <ScreenContext.Provider value={info}>{children}</ScreenContext.Provider>
          </div>
        )}
        {!bare && <div className="pv-layer" ref={setLayer} />}
        {!bare && (screen.bottom > 0 || screen.ipad) && !screen.watch && <div className="pv-home" style={{ background: fg, width: screen.ipad ? 200 : screen.landscape ? 220 : 140, marginLeft: screen.ipad ? -100 : screen.landscape ? -110 : -70 }} />}
      </div>
    </div>
  );
}
