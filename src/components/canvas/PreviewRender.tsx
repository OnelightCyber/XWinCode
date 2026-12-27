import { Fragment, memo, useContext, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type UIEvent } from "react";
import { cssColor, cssPaint } from "../../lib/preview/colors";
import type { AnimCurve, ColorSpec, FontSpec, Mod, PreviewEvent, ShapeSpec, TextStyle, ViewNode, Weight } from "../../lib/preview/types";
import { Arranged, FirstFitting, type Arrange } from "./PreviewLayout";
import { CanvasView, ChartView, CircleView, GaugeView, GlassDisc, LARGE_PLACEHOLDERS, Measured, PathView, Placeholder } from "./PreviewExtras";
import { MapView, PhotoGrid, TableView, VideoView, WebPageView, type NativeApi } from "./PreviewNative";
import { RollingText, SymbolMotion } from "./PreviewMotion";
import { SfIcon } from "./PreviewSymbol";
import { FitText, Glass, GlassButton } from "./PreviewGlass";
import { ratioOf } from "./ratios";
import { designVars, lineOf, sizeVars } from "./typeface";
import { ContextMenu, GestureBox, MenuPopup, menuRows, Presentation, RefreshBox, ScreenContext, SwipeRow, useFarewell, type Draw } from "./PreviewLayers";

export interface RenderEnv {
  dark: boolean;
  tint: string;
  buttonStyle: string;
  controlSize: string;
  listStyle: string;
  listBg?: boolean;
  pickerStyle: string;
  textFieldStyle: string;
  disabled: boolean;
  inList: boolean;
  watch?: boolean;
  lineLimit?: number;
  lineMin?: number;
  assets: Record<string, { url: string; scale: number; png?: string; template?: boolean }>;
  entering?: Set<string>;
  dispatch: (ev: PreviewEvent) => void;
  measure?: (key: string, width: number, height: number) => void;
  arrange?: Arrange;
  native?: NativeApi;
  symbolMods?: Mod[];
  listRow?: boolean;
  bar?: boolean;
  shrink?: number;
  borderShape?: { value: string; radius?: number };
  toggleStyle?: string;
  labelsHidden?: boolean;
  symbolVariant?: string;
}

const STYLES: Record<TextStyle, [number, number]> = {
  largeTitle: [34, 400],
  title: [28, 400],
  title2: [22, 400],
  title3: [20, 400],
  headline: [17, 600],
  subheadline: [15, 400],
  body: [17, 400],
  callout: [16, 400],
  footnote: [13, 400],
  caption: [12, 400],
  caption2: [11, 400],
};

const WEIGHTS: Record<Weight, number> = {
  ultraLight: 100,
  thin: 200,
  light: 300,
  regular: 400,
  medium: 500,
  semibold: 600,
  bold: 700,
  heavy: 800,
  black: 900,
};

const ALIGN: Record<string, string> = { leading: "flex-start", top: "flex-start", center: "center", trailing: "flex-end", bottom: "flex-end" };

const FAMILY: Record<string, string> = { default: "var(--pv-font)", monospaced: "var(--pv-mono)", serif: "Georgia, 'Times New Roman', serif", rounded: "var(--pv-rounded)" };

function fontCss(f: FontSpec): CSSProperties {
  const out: CSSProperties = {};
  const size = f.size ?? (f.style ? STYLES[f.style][0] : undefined);
  if (size !== undefined) {
    const scale = f.size === undefined ? "var(--pv-type, 1)" : "1";
    out.fontSize = `calc(${size}px * ${scale})`;
    out.lineHeight = `calc(${lineOf(size).toFixed(3)}px * ${scale})`;
    out.fontWeight = f.style ? STYLES[f.style][1] : 400;
    Object.assign(out, sizeVars(size));
  }
  if (f.weight) out.fontWeight = WEIGHTS[f.weight];
  if (out.fontWeight) (out as Record<string, unknown>)["--pv-sym-w"] = symbolStroke(Number(out.fontWeight));
  if (f.italic) out.fontStyle = "italic";
  if (f.design) Object.assign(out, { fontFamily: FAMILY[f.design] }, designVars(f.design));
  if (f.custom) Object.assign(out, { fontFamily: `"${f.custom.replace(/"/g, "")}", var(--pv-font)` }, designVars("custom"));
  return out;
}

export const symbolStroke = (weight: number) => Math.max(0, Math.round((weight - 400) * 0.08) / 10);

export function curveCss(c: AnimCurve): { duration: number; easing: string } {
  const springy = ["spring", "interactiveSpring", "interpolatingSpring", "bouncy", "snappy", "smooth", "default"].includes(c.kind);
  const duration = c.duration ?? (springy ? 0.5 : 0.35);
  const easing =
    c.kind === "linear"
      ? "linear"
      : c.kind === "easeIn"
        ? "cubic-bezier(0.42, 0, 1, 1)"
        : c.kind === "easeOut"
          ? "cubic-bezier(0, 0, 0.58, 1)"
          : c.kind === "easeInOut"
            ? "cubic-bezier(0.42, 0, 0.58, 1)"
            : c.kind === "bouncy" || (c.bounce ?? 0) > 0.15
              ? "cubic-bezier(0.34, 1.45, 0.64, 1)"
              : "cubic-bezier(0.2, 0.8, 0.2, 1)";
  return { duration, easing };
}

const color = (c: ColorSpec | undefined, env: RenderEnv) => cssColor(c, env.dark, "blue");
const paint = (c: ColorSpec | undefined, env: RenderEnv) => cssPaint(c, env.dark, "blue");

interface Expand {
  x: boolean;
  y: boolean;
  cx?: boolean;
  cy?: boolean;
}

function edgeMasks(mods: Mod[], steps: Expand[], edge: number): number[] {
  const out = new Array<number>(mods.length + 1).fill(0);
  out[mods.length] = edge;
  for (let i = mods.length - 1; i >= 0 && out[i + 1]; i--) {
    let mask = out[i + 1];
    const mod = mods[i];
    switch (mod.m) {
      case "padding":
        if (mod.top > 0) mask &= ~1;
        if (mod.bottom > 0) mask &= ~2;
        break;
      case "frame":
        if (!steps[i].y) {
          const a = mod.alignment ?? "center";
          mask &= (/^top|Top/.test(a) ? 1 : 0) | (/^bottom|Bottom/.test(a) ? 2 : 0);
        }
        break;
      case "inset":
        if (mod.edge === "top") mask &= ~1;
        else if (mod.edge === "bottom") mask &= ~2;
        break;
      case "ignoresSafeArea":
      case "offset":
      case "position":
      case "scale":
      case "rotation":
      case "aspect":
      case "clip":
      case "cornerRadius":
      case "glass":
        mask = 0;
        break;
    }
    out[i] = mask;
  }
  return out;
}

type FrameMod = Extract<Mod, { m: "frame" }>;

function aspectBox(n: ViewNode, at: number, ex: Expand): CSSProperties | null {
  const m = n.mods?.[at];
  if (!m || m.m !== "aspect" || !ex.x || !ex.y) return null;
  const ratio = ratioOf(n, m);
  if (ratio === undefined) return null;
  const next = n.mods?.slice(at + 1).find((x): x is FrameMod => x.m === "frame");
  const w = next?.width;
  const h = next?.height;
  if (w !== undefined && h !== undefined) {
    if (n.props.system) return null;
    const fit = m.mode === "fill" ? Math.max(w, h * ratio) : Math.min(w, h * ratio);
    return { width: fit, height: fit / ratio, flex: "0 0 auto" };
  }
  if (w !== undefined) return { width: w, height: w / ratio, flex: "0 0 auto" };
  const wide = typeof next?.maxWidth === "number" ? next.maxWidth : Infinity;
  const tall = h ?? (typeof next?.maxHeight === "number" ? next.maxHeight : Infinity);
  const most = Math.min(wide, tall * ratio);
  if (m.mode === "fill" && h !== undefined) return { width: most, height: h, flex: "0 0 auto" };
  if (m.mode === "fit" && Number.isFinite(most)) return { width: most, maxWidth: "100%", aspectRatio: String(ratio), flex: "0 0 auto" };
  return { aspectRatio: String(ratio), alignSelf: "stretch", flex: n.type === "Image" ? "0 1 auto" : "0 0 auto" };
}

function yields(n: ViewNode): number {
  if (n.mods?.some((m) => m.m === "frame" && m.height !== undefined)) return 0;
  if (n.type !== "Image") return /^(VStack|HStack|ZStack|Group)$/.test(n.type) ? Math.max(0, ...(n.children ?? []).map(yields)) : 0;
  const at = n.mods?.findIndex((m) => m.m === "aspect") ?? -1;
  const box = at >= 0 ? aspectBox(n, at, intrinsic(n)) : null;
  return box?.alignSelf === "stretch" ? Math.min(1000, Math.max(0.01, Number(box.aspectRatio) ** -4)) : 0;
}

function afterMod(n: ViewNode, at: number, ex: Expand): Expand {
  const m = n.mods?.[at];
  if (!m) return ex;
  if (m.m === "frame") {
    let out = ex;
    if (m.width !== undefined) out = { ...out, x: false, cx: false };
    else if (m.maxWidth === "inf") out = { ...out, x: true, cx: false };
    else if (typeof m.maxWidth === "number") out = { ...out, x: true, cx: true };
    if (m.height !== undefined) out = { ...out, y: false, cy: false };
    else if (m.maxHeight === "inf") out = { ...out, y: true, cy: false };
    else if (typeof m.maxHeight === "number") out = { ...out, y: true, cy: true };
    return out;
  }
  if (m.m === "relative") return { x: m.x ? false : ex.x, y: m.y ? false : ex.y };
  if (m.m === "fixed") return { ...ex, x: m.x ? false : ex.x, y: m.y ? false : ex.y };
  if (m.m === "labelsHidden" && /^(Toggle|Stepper)$/.test(n.type)) return { ...ex, x: false };
  if (m.m === "aspect") {
    const box = aspectBox(n, at, ex);
    if (box) return { x: box.width === undefined, y: false };
  }
  return ex;
}

export function expands(n: ViewNode): Expand {
  let ex = intrinsic(n);
  const count = n.mods?.length ?? 0;
  for (let i = 0; i < count; i++) ex = afterMod(n, i, ex);
  return ex;
}

function intrinsic(n: ViewNode): Expand {
  let base: Expand;
  switch (n.type) {
    case "ScrollView":
      base = { x: true, y: n.props.axis !== "horizontal" };
      break;
    case "Button":
    case "NavigationLink": {
      const kids = (n.label ?? []).map(expands);
      base = { x: !!n.props.watchWide || kids.some((k) => k.x && !k.cx), y: kids.some((k) => k.y && !k.cy) };
      break;
    }
    case "Color":
    case "Rectangle":
    case "RoundedRectangle":
    case "Capsule":
    case "Ellipse":
    case "Circle":
    case "List":
    case "Form":
    case "NavigationStack":
    case "TabView":
    case "SplitView":
    case "Chart":
    case "Canvas":
    case "Path":
    case "Map":
    case "Video":
    case "Web":
    case "Table":
    case "PhotoGrid":
      base = { x: true, y: true };
      break;
    case "Gauge":
      base = { x: !/^(accessoryCircular|circular)/.test(String(n.props.style ?? "")), y: false };
      break;
    case "Unsupported":
      base = LARGE_PLACEHOLDERS.has(String(n.props.kind ?? "")) && !n.props.error ? { x: true, y: true } : { x: false, y: false };
      break;
    case "TextField":
    case "SecureField":
      base = { x: true, y: !!n.props.editor };
      break;
    case "Slider":
    case "Toggle":
    case "ProgressView":
    case "Stepper":
      base = { x: true, y: false };
      break;
    case "Picker":
      base = { x: n.mods?.some((m) => m.m === "pickerStyle" && m.value === "segmented") ?? false, y: false };
      break;
    case "Divider":
      base = { x: true, y: false };
      break;
    case "VStack":
    case "LazyVStack":
    case "HStack":
    case "LazyHStack":
    case "ZStack":
    case "Group":
    case "LazyVGrid":
    case "Section": {
      const kids = (n.children ?? []).map(expands);
      const spacerY = (n.type === "VStack" || n.type === "LazyVStack") && (n.children ?? []).some((c) => c.type === "Spacer");
      const spacerX = (n.type === "HStack" || n.type === "LazyHStack") && (n.children ?? []).some((c) => c.type === "Spacer");
      base = n.props.geometry ? { x: true, y: true } : { x: spacerX || kids.some((k) => k.x && !k.cx) || n.type === "LazyVGrid", y: spacerY || kids.some((k) => k.y && !k.cy) };
      break;
    }
    case "ViewThatFits": {
      const first = n.children?.[0];
      base = first ? expands(first) : { x: false, y: false };
      break;
    }
    default:
      base = { x: false, y: false };
  }
  if (n.mods?.some((m) => m.m === "aspect") && n.mods.some((m) => m.m === "resizable")) base = { x: true, y: true };
  return base;
}

function shapeRadius(s: ShapeSpec | undefined): string | number | undefined {
  if (!s) return undefined;
  switch (s.shape) {
    case "roundedRect":
      return s.radius;
    case "capsule":
      return 9999;
    case "circle":
    case "ellipse":
      return "50%";
    default:
      return 0;
  }
}

function envAfter(env: RenderEnv, mods: Mod[] | undefined): RenderEnv {
  let out = env;
  for (const m of mods ?? []) {
    switch (m.m) {
      case "tint":
        out = { ...out, tint: color(m.color, out) ?? out.tint };
        break;
      case "buttonStyle":
        out = { ...out, buttonStyle: m.value };
        break;
      case "controlSize":
        out = { ...out, controlSize: m.value };
        break;
      case "listStyle":
        out = { ...out, listStyle: m.value };
        break;
      case "scrollBg":
        out = { ...out, listBg: !m.hidden };
        break;
      case "pickerStyle":
        out = { ...out, pickerStyle: m.value };
        break;
      case "textFieldStyle":
        out = { ...out, textFieldStyle: m.value };
        break;
      case "disabled":
        out = { ...out, disabled: true };
        break;
      case "lineLimit":
        out = { ...out, lineLimit: m.value, lineMin: m.min };
        break;
      case "shrink":
        out = { ...out, shrink: m.value };
        break;
      case "borderShape":
        out = { ...out, borderShape: { value: m.value, radius: m.radius } };
        break;
      case "toggleStyle":
        out = { ...out, toggleStyle: m.value };
        break;
      case "labelsHidden":
        out = { ...out, labelsHidden: true };
        break;
      case "symbolVariant":
        out = { ...out, symbolVariant: m.value };
        break;
      case "scheme":
        out = { ...out, dark: m.value === "dark" };
        break;
    }
  }
  return out;
}

function inheritedCss(mods: Mod[] | undefined, env: RenderEnv): CSSProperties {
  let css: CSSProperties = {};
  for (const m of mods ?? []) {
    switch (m.m) {
      case "font":
        css = { ...css, ...fontCss(m.font) };
        break;
      case "bold":
        css.fontWeight = 700;
        break;
      case "italic":
        css.fontStyle = "italic";
        break;
      case "fontWeight":
        css.fontWeight = WEIGHTS[m.weight];
        break;
      case "fontDesign":
        css = { ...css, ...fontCss({ design: m.design }) };
        break;
      case "monospaced":
        css = { ...css, ...fontCss({ design: "monospaced" }) };
        break;
      case "underline":
        css.textDecoration = "underline";
        break;
      case "strikethrough":
        css.textDecoration = "line-through";
        break;
      case "textCase":
        css.textTransform = m.value;
        break;
      case "lineSpacing":
        css.lineHeight = `calc(1.1934em + ${m.value}px)`;
        break;
      case "foreground":
        css.color = color(m.color, env);
        break;
      case "align":
        css.textAlign = m.value === "leading" ? "left" : m.value === "trailing" ? "right" : "center";
        break;
      case "scheme":
        css.color = m.value === "dark" ? "#fff" : "#000";
        break;
      case "track":
        Object.assign(css, { "--pv-kern": `${m.value}px` });
        break;
      case "digits":
        css.fontVariantNumeric = "tabular-nums";
        break;
    }
  }
  if (css.fontFamily === FAMILY.rounded) css.fontWeight = Math.min(1000, Number(css.fontWeight ?? 400) + 90);
  return css;
}

function spot(e: { currentTarget: HTMLElement; clientX: number; clientY: number }): { x: number; y: number } {
  const el = e.currentTarget;
  const r = el.getBoundingClientRect();
  const k = r.width / Math.max(1, el.offsetWidth) || 1;
  return { x: (e.clientX - r.left) / k, y: (e.clientY - r.top) / k };
}

const WRAPPERS = new Set(["padding", "frame", "background", "overlay", "clip", "cornerRadius", "border", "shadow", "opacity", "offset", "rotation", "scale", "hidden", "onTap", "ignoresSafeArea", "inset", "glass", "effect", "position", "badge", "aspect", "gesture", "menu", "refresh", "mask", "blend", "multiply", "redacted", "baseline", "relative"]);

const BLENDS: Record<string, string> = { colorDodge: "color-dodge", colorBurn: "color-burn", softLight: "soft-light", hardLight: "hard-light", plusLighter: "plus-lighter", plusDarker: "darken" };

const SINGLE = new Set(["bars", "subtitle", "present", "sheetStyle", "search", "toolbar", "navTitle"]);

const EFFECTS: Record<Extract<Mod, { m: "effect" }>["kind"], (v: number) => string> = {
  blur: (v) => `blur(${v}px)`,
  brightness: (v) => `brightness(${1 + v})`,
  contrast: (v) => `contrast(${v})`,
  saturation: (v) => `saturate(${v})`,
  grayscale: (v) => `grayscale(${v})`,
  hueRotation: (v) => `hue-rotate(${v}deg)`,
  colorInvert: () => "invert(1)",
};

export const Node = memo(function PreviewNode({ node, env, axis, edge = 0 }: { node: ViewNode; env: RenderEnv; axis: "x" | "y" | "z" | "none"; edge?: number }) {
  const inner = useMemo(() => {
    const next = envAfter(env, node.mods);
    const effects = node.type === "Image" ? [] : (node.mods ?? []).filter((m) => m.m === "symbolEffect");
    return effects.length ? { ...next, symbolMods: [...(next.symbolMods ?? []), ...effects] } : next;
  }, [env, node.mods, node.type]);
  const grouped = useMemo(() => {
    if (node.type !== "Group") return null;
    const extra = node.mods ?? [];
    const shared = extra.filter((m) => !SINGLE.has(m.m));
    return (node.children ?? []).map((c, i) => {
      const own = i === 0 ? extra : shared;
      return own.length ? { ...c, mods: [...(c.mods ?? []), ...own] } : c;
    });
  }, [node]);
  if (grouped) {
    if (!grouped.length) return null;
    return (
      <>
        {grouped.map((c, i) => (
          <Node key={c.id} node={c} env={env} axis={axis} edge={axis === "y" ? (i === 0 ? edge & 1 : 0) | (i === grouped.length - 1 ? edge & 2 : 0) : edge} />
        ))}
      </>
    );
  }
  const mods = node.mods ?? [];
  const own = intrinsic(node);
  const narrow = node.props.watchWide && (inner.inList || inner.buttonStyle === "plain" || inner.buttonStyle === "borderless" || inner.buttonStyle === "custom");
  const steps: Expand[] = [narrow ? { ...own, x: false } : own];
  for (let i = 0; i < mods.length; i++) steps.push(afterMod(node, i, steps[i]));
  const masks = edgeMasks(mods, steps, edge);
  let ex = steps[0];
  let el: ReactNode = <Base node={node} env={inner} ex={ex} edge={masks[0]} />;
  const inherited = inheritedCss(node.mods, inner);
  if (Object.keys(inherited).length) el = <div style={{ display: "contents", ...inherited }}>{el}</div>;
  let wrapped = false;
  let rigid = node.type === "Image" && !mods.some((m) => m.m === "resizable");
  let capX: number | undefined;
  let capY: number | undefined;
  for (let i = 0; i < mods.length; i++) {
    const m = mods[i];
    if (m.m === "frame") {
      if (m.width !== undefined || m.maxWidth === "inf") capX = undefined;
      else if (typeof m.maxWidth === "number") capX = m.maxWidth;
      if (m.height !== undefined || m.maxHeight === "inf") capY = undefined;
      else if (typeof m.maxHeight === "number") capY = m.maxHeight;
    } else if (m.m === "padding") {
      if (capX !== undefined) capX += m.leading + m.trailing;
      if (capY !== undefined) capY += m.top + m.bottom;
    }
    const box = m.m === "aspect" ? aspectBox(node, i, ex) : null;
    if (WRAPPERS.has(m.m) && (m.m !== "aspect" || box)) {
      wrapped = true;
      el = (
        <Wrap mod={m} env={inner} ex={ex} box={box} edge={masks[i + 1]}>
          {el}
        </Wrap>
      );
    }
    if (m.m === "fixed" && m.x) rigid = true;
    if (m.m === "relative" && m.x) rigid = true;
    if (m.m === "frame") rigid = m.width !== undefined ? true : m.maxWidth === "inf" ? false : rigid;
    if (box) rigid = box.width !== undefined;
    ex = steps[i + 1];
  }
  if (wrapped && env.inList && !ex.x) el = <div className="pv-lead">{el}</div>;
  const outer: CSSProperties = { display: "flex", flexDirection: "column", minWidth: 0, minHeight: 0, boxSizing: "border-box" };
  if (axis === "y") {
    if (ex.y) outer.flex = node.type === "Spacer" ? "1 1 0" : "1 1 auto";
    else outer.flex = `0 ${yields(node)} auto`;
    if (ex.x) outer.alignSelf = "stretch";
  } else if (axis === "x") {
    if (ex.x) outer.flex = node.type === "Spacer" ? "1 1 0" : "1 1 auto";
    else outer.flex = rigid ? "0 0 auto" : "0 1 auto";
    if (ex.y) outer.alignSelf = "stretch";
  } else if (axis === "z") {
    if (ex.x) outer.justifySelf = "stretch";
    if (ex.y) outer.alignSelf = "stretch";
  }
  if (capX !== undefined && ex.x) {
    if (axis === "x") outer.flex = `0 1 ${capX}px`;
    else {
      outer.width = capX;
      outer.maxWidth = "100%";
      if (axis === "y") outer.alignSelf = undefined;
      else outer.justifySelf = undefined;
    }
  }
  if (capY !== undefined && ex.y) {
    if (axis === "y") outer.flex = `0 1 ${capY}px`;
    else {
      outer.height = capY;
      outer.maxHeight = "100%";
      outer.alignSelf = undefined;
    }
  }
  if (node.type === "Spacer") {
    const min = Number(node.props.minLength ?? 8);
    if (axis === "y") outer.minHeight = min;
    if (axis === "x") outer.minWidth = min;
    if (axis === "x" || axis === "y") outer.flex = "1 1 0";
  }
  for (const m of mods) {
    if (m.m === "z") {
      outer.zIndex = Math.round(m.value * 10);
      outer.position = "relative";
    } else if (m.m === "priority" && (axis === "x" || axis === "y") && node.type !== "Spacer") outer.flexShrink = m.value > 0 ? 0 : m.value < 0 ? 1000 : outer.flexShrink;
    else if (m.m === "fixed" && m.y && axis === "y") outer.flexShrink = 0;
  }
  const span = node.mods?.find((m) => m.m === "gridSpan") as Extract<Mod, { m: "gridSpan" }> | undefined;
  if (span) outer.gridColumn = `span ${span.value}`;
  const animation = node.mods?.find((m) => m.m === "animation") as Extract<Mod, { m: "animation" }> | undefined;
  if (animation) {
    const { duration, easing } = curveCss(animation.curve);
    (outer as Record<string, string>)["--pv-anim-dur"] = `${duration}s`;
    (outer as Record<string, string>)["--pv-anim-ease"] = easing;
    (outer as Record<string, string>)["--pv-anim-delay"] = `${animation.curve.delay ?? 0}s`;
  }
  const shown = mods.filter((m): m is Extract<Mod, { m: "present" }> => m.m === "present");
  let enter = "";
  const tr = node.mods?.find((m) => m.m === "transition") as Extract<Mod, { m: "transition" }> | undefined;
  const match = node.mods?.find((m) => m.m === "match") as Extract<Mod, { m: "match" }> | undefined;
  if (env.entering?.has(node.id)) {
    const kind = tr ? tr.kind : "opacity";
    enter = ` pv-enter pv-enter-${kind}${tr?.edge ? `-${tr.edge}` : ""}`;
  }
  return (
    <div className={`pv-n pv-${node.type}${enter}${animation ? " pv-anim" : ""}`} data-pv={node.id} data-match={match?.id} data-leave={tr ? `${tr.leave ?? tr.kind}${tr.leave ? (tr.leaveEdge ? ` ${tr.leaveEdge}` : "") : tr.edge ? ` ${tr.edge}` : ""}` : undefined} data-loop={animation?.curve.repeat ? JSON.stringify(animation.curve) : undefined} style={outer}>
      {el}
      {shown.map((m) => (
        <PresentedLayer key={m.event} mod={m} anchor={node.id} env={inner} />
      ))}
    </div>
  );
});

function drawWith(env: RenderEnv): Draw {
  return (nodes, axis, edge = 0) => nodes.map((n) => <Node key={n.id} node={n} env={env} axis={axis} edge={edge && expands(n).y ? edge : 0} />);
}

function pageBackground(nodes: ViewNode[] | undefined): string {
  let n: ViewNode | undefined = nodes?.[0];
  for (let i = 0; i < 5 && n; i++) {
    if (n.type === "List" || n.type === "Form") return n.mods?.some((m) => m.m === "listStyle" && m.value === "plain") ? "systemBackground" : "systemGroupedBackground";
    if (n.type !== "NavigationStack" && n.type !== "TabView" && n.type !== "Group" && n.type !== "Page") break;
    n = n.children?.[0];
  }
  return "systemBackground";
}

let probe: CanvasRenderingContext2D | null = null;

function rgbOf(css: string | undefined): [number, number, number] {
  probe ??= document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  if (!probe || !css) return [1, 1, 1];
  probe.clearRect(0, 0, 1, 1);
  probe.fillStyle = css;
  probe.fillRect(0, 0, 1, 1);
  const d = probe.getImageData(0, 0, 1, 1).data;
  return [d[0] / 255, d[1] / 255, d[2] / 255];
}

function maskCss(view: ViewNode[], env: RenderEnv): CSSProperties {
  const n = view[0];
  if (!n || view.length > 1) return {};
  const pad = n.mods?.find((m) => m.m === "padding") as Extract<Mod, { m: "padding" }> | undefined;
  const inset = pad ? `${pad.top}px ${pad.trailing}px ${pad.bottom}px ${pad.leading}px` : "0";
  if (n.type === "Circle") return { clipPath: "circle(closest-side)" };
  if (n.type === "Ellipse") return { clipPath: "ellipse(closest-side closest-side)" };
  if (n.type === "Capsule") return { clipPath: `inset(${inset} round 9999px)` };
  if (n.type === "RoundedRectangle") return { clipPath: `inset(${inset} round ${Number(n.props.radius ?? 8)}px)` };
  const fill = n.mods?.find((m) => m.m === "fill") as Extract<Mod, { m: "fill" }> | undefined;
  const shade = n.type === "Color" ? (n.props.color as ColorSpec | undefined) : n.type === "Rectangle" ? fill?.color : undefined;
  if (shade) {
    const css = paint(shade, env);
    return css && shade.gradient ? { maskImage: css, maskMode: "alpha" } : {};
  }
  const url = n.type === "Image" ? ((n.props.src as string | undefined) ?? env.assets[String(n.props.name ?? "")]?.url) : undefined;
  if (url) return { maskImage: `url("${url}")`, maskSize: n.mods?.some((m) => m.m === "resizable") ? "100% 100%" : "auto", maskPosition: "center", maskRepeat: "no-repeat" };
  return {};
}

function PresentedLayer({ mod, anchor, env }: { mod: Extract<Mod, { m: "present" }>; anchor: string; env: RenderEnv }) {
  const fresh = useMemo<RenderEnv>(() => ({ ...env, inList: false, buttonStyle: "automatic", controlSize: "regular", listStyle: "automatic", listBg: undefined, pickerStyle: "automatic", textFieldStyle: "automatic", disabled: false, lineLimit: undefined, lineMin: undefined, shrink: undefined, borderShape: undefined, toggleStyle: undefined, labelsHidden: undefined, symbolVariant: undefined }), [env]);
  const draw = useMemo(() => drawWith(fresh), [fresh]);
  const wide = mod.view.some((n) => n.type === "NavigationStack" || n.type === "List" || n.type === "Form");
  return <Presentation mod={mod} anchor={anchor} env={fresh} draw={draw} background={pageBackground(mod.view)} wide={wide} />;
}

function Wrap({ mod, env, ex, box, edge, children }: { mod: Mod; env: RenderEnv; ex: Expand; box: CSSProperties | null; edge: number; children: ReactNode }) {
  const plain: CSSProperties = { display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", boxSizing: "border-box", position: "relative", minWidth: 0, minHeight: 0 };
  const base: CSSProperties = { ...plain };
  if (ex.x) base.alignSelf = "stretch";
  if (ex.y) base.flex = "1 1 auto";
  switch (mod.m) {
    case "padding":
      return <div style={{ ...base, padding: `${mod.top}px ${mod.trailing}px ${mod.bottom}px ${mod.leading}px` }}>{children}</div>;
    case "aspect":
      return <div style={{ ...plain, ...box }}>{children}</div>;
    case "frame": {
      const s: CSSProperties = { ...plain };
      if (mod.width !== undefined) s.width = mod.width;
      else if (mod.maxWidth === "inf") s.alignSelf = "stretch";
      else if (typeof mod.maxWidth === "number") {
        s.maxWidth = mod.maxWidth;
        s.width = "100%";
      } else if (ex.x) s.alignSelf = "stretch";
      if (mod.height !== undefined) {
        s.height = mod.height;
        s.flexShrink = 0;
      } else if (mod.maxHeight === "inf") s.flex = "1 1 auto";
      else if (typeof mod.maxHeight === "number") {
        s.maxHeight = mod.maxHeight;
        s.flex = "1 1 auto";
      } else if (ex.y) s.flex = "1 1 auto";
      if (mod.minWidth !== undefined) s.minWidth = mod.minWidth;
      if (mod.minHeight !== undefined) s.minHeight = mod.minHeight;
      const a = mod.alignment ?? "center";
      s.alignItems = /leading|Leading/.test(a) ? "flex-start" : /trailing|Trailing/.test(a) ? "flex-end" : "center";
      s.justifyContent = /^top|Top/.test(a) ? "flex-start" : /^bottom|Bottom/.test(a) ? "flex-end" : "center";
      return <div style={s}>{children}</div>;
    }
    case "background": {
      const radius = shapeRadius(mod.shape);
      if (mod.view) {
        return (
          <div style={{ ...base, isolation: "isolate" }}>
            <div className="pv-zstack pv-under" style={{ borderRadius: radius, overflow: radius !== undefined ? "hidden" : undefined }}>
              {mod.view.map((v) => (
                <Node key={v.id} node={v} env={env} axis="z" />
              ))}
            </div>
            {children}
          </div>
        );
      }
      const round = mod.shape?.shape === "circle";
      const bleed = mod.shape ? "" : `${edge & 1 ? " pv-fill-top" : ""}${edge & 2 ? " pv-fill-bottom" : ""}`;
      if (mod.material) {
        return (
          <div className={`pv-material${bleed}`} style={{ ...base, borderRadius: round ? undefined : radius, clipPath: round ? "circle(closest-side)" : undefined, background: env.dark ? "rgba(40,40,44,0.72)" : "rgba(246,246,248,0.72)", backdropFilter: "blur(20px) saturate(180%)" }}>
            {children}
          </div>
        );
      }
      if (round && mod.color?.gradient) return <div style={{ ...base, background: paint(mod.color, env), clipPath: "circle(closest-side)" }}>{children}</div>;
      if (round) return <div style={{ ...base, background: `radial-gradient(circle closest-side, ${color(mod.color, env) ?? "transparent"} calc(100% - 0.5px), transparent 100%)` }}>{children}</div>;
      return (
        <div className={bleed.trim() || undefined} style={{ ...base, background: paint(mod.color, env), borderRadius: radius }}>
          {children}
        </div>
      );
    }
    case "overlay": {
      const a = mod.alignment ?? "center";
      return (
        <div style={base}>
          {children}
          <div className="pv-zstack pv-over" style={{ justifyItems: /leading|Leading/.test(a) ? "start" : /trailing|Trailing/.test(a) ? "end" : "center", alignItems: /^top|Top/.test(a) ? "start" : /^bottom|Bottom/.test(a) ? "end" : "center" }}>
            {mod.view.map((v) => (
              <Node key={v.id} node={v} env={env} axis="z" />
            ))}
          </div>
        </div>
      );
    }
    case "clip":
      if (mod.shape.shape === "circle") return <div style={{ ...base, clipPath: "circle(closest-side)" }}>{children}</div>;
      return <div style={{ ...base, borderRadius: shapeRadius(mod.shape), overflow: "hidden" }}>{children}</div>;
    case "cornerRadius":
      return <div style={{ ...base, borderRadius: mod.radius, overflow: "hidden" }}>{children}</div>;
    case "border":
      return (
        <div style={base}>
          {children}
          <span className="pv-border" style={{ boxShadow: `inset 0 0 0 ${mod.width}px ${color(mod.color, env)}` }} />
        </div>
      );
    case "shadow":
      return <div style={{ ...base, filter: `drop-shadow(${mod.x}px ${mod.y}px ${mod.radius}px ${color(mod.color ?? { rgba: [0, 0, 0, 0.33] }, env)})` }}>{children}</div>;
    case "opacity":
      return <div style={{ ...base, opacity: mod.value }}>{children}</div>;
    case "offset":
      return <div style={{ ...base, transform: `translate(${mod.x}px, ${mod.y}px)` }}>{children}</div>;
    case "rotation":
      return <div style={{ ...base, transform: `rotate(${mod.degrees}deg)` }}>{children}</div>;
    case "scale":
      return <div style={{ ...base, transform: `scale(${mod.value})` }}>{children}</div>;
    case "hidden":
      return <div style={{ ...base, visibility: "hidden" }}>{children}</div>;
    case "ignoresSafeArea":
      return <div className="pv-bleed" style={base}>{children}</div>;
    case "onTap":
      return (
        <div className="pv-tap" style={{ ...base, cursor: "pointer" }} onClick={(e) => (mod.count ?? 1) <= Math.max(1, e.detail) && (e.stopPropagation(), env.dispatch({ id: mod.event, kind: "tap", value: spot(e) }))}>
          {children}
        </div>
      );
    case "gesture":
      return (
        <GestureBox mod={mod} env={env} style={base}>
          {children}
        </GestureBox>
      );
    case "menu":
      return (
        <ContextMenu mod={mod} env={env} draw={drawWith(env)} style={base}>
          {children}
        </ContextMenu>
      );
    case "refresh":
      return (
        <RefreshBox mod={mod} env={env} style={base}>
          {children}
        </RefreshBox>
      );
    case "glass": {
      const glass = `pv-glass${env.dark ? " dark" : ""}${mod.clear ? " clear" : ""}`;
      const tinted = color(mod.tint, env) ?? "transparent";
      if (mod.shape?.shape === "circle")
        return (
          <GlassDisc className={glass} style={base} tint={tinted}>
            {children}
          </GlassDisc>
        );
      return (
        <Glass className={glass} style={{ ...base, borderRadius: shapeRadius(mod.shape) ?? 9999, ["--pv-glass-tint" as string]: tinted } as CSSProperties}>
          {children}
        </Glass>
      );
    }
    case "baseline":
      return <div style={{ ...base, top: -mod.value }}>{children}</div>;
    case "blend":
      return <div style={{ ...base, mixBlendMode: (BLENDS[mod.value] ?? mod.value) as CSSProperties["mixBlendMode"] }}>{children}</div>;
    case "redacted":
      return (
        <div className="pv-redacted" style={base}>
          {children}
        </div>
      );
    case "multiply": {
      const [r, g, b] = rgbOf(color(mod.color, env));
      const matrix = `<svg xmlns="http://www.w3.org/2000/svg"><filter id="m" color-interpolation-filters="sRGB"><feColorMatrix values="${r} 0 0 0 0 0 ${g} 0 0 0 0 0 ${b} 0 0 0 0 0 1 0"/></filter></svg>`;
      return <div style={{ ...base, filter: `url("data:image/svg+xml,${encodeURIComponent(matrix)}#m")` }}>{children}</div>;
    }
    case "relative": {
      const s: CSSProperties = { ...plain };
      if (mod.x) s.width = `calc(100cqw * ${mod.x.scale} + ${mod.x.plus}px)`;
      else if (ex.x) s.alignSelf = "stretch";
      if (mod.y) s.height = `calc(100cqh * ${mod.y.scale} + ${mod.y.plus}px)`;
      else if (ex.y) s.flex = "1 1 auto";
      const a = mod.alignment ?? "center";
      s.alignItems = /leading|Leading/.test(a) ? "flex-start" : /trailing|Trailing/.test(a) ? "flex-end" : "center";
      s.justifyContent = /^top|Top/.test(a) ? "flex-start" : /^bottom|Bottom/.test(a) ? "flex-end" : "center";
      s.flexShrink = 0;
      return <div style={s}>{children}</div>;
    }
    case "mask":
      return <div style={{ ...base, ...maskCss(mod.view, env) }}>{children}</div>;
    case "effect":
      return <div style={{ ...base, filter: EFFECTS[mod.kind](mod.value) }}>{children}</div>;
    case "position":
      return <div style={{ position: "absolute", left: mod.x, top: mod.y, transform: "translate(-50%, -50%)", display: "flex", flexDirection: "column", alignItems: "center" }}>{children}</div>;
    case "badge":
      return (
        <div style={base}>
          {children}
          <span className="pv-badge">{mod.text}</span>
        </div>
      );
    case "inset": {
      const vertical = mod.edge === "top" || mod.edge === "bottom";
      const before = mod.edge === "top" || mod.edge === "leading";
      const bar = (
        <div className="pv-inset" style={{ flexDirection: vertical ? "column" : "row" }}>
          {mod.view.map((v) => (
            <Node key={v.id} node={v} env={env} axis={vertical ? "y" : "x"} edge={mod.edge === "bottom" ? edge & 2 : mod.edge === "top" ? edge & 1 : 0} />
          ))}
        </div>
      );
      return (
        <div style={{ ...base, flexDirection: vertical ? "column" : "row", alignItems: "stretch", justifyContent: "flex-start" }}>
          {before && bar}
          <div style={{ flex: (vertical ? ex.y : ex.x) ? "1 1 auto" : "0 0 auto", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", minHeight: 0, minWidth: 0 }}>{children}</div>
          {!before && bar}
        </div>
      );
    }
  }
  return <>{children}</>;
}

function Kids({ nodes, env, axis, edge = 0, spread, rest = 0 }: { nodes?: ViewNode[]; env: RenderEnv; axis: "x" | "y" | "z" | "none"; edge?: number; spread?: boolean; rest?: number }) {
  const list = nodes ?? [];
  const last = list.length - 1;
  return (
    <>
      {list.map((c, i) => (
        <Node key={c.id} node={c} env={env} axis={axis} edge={!edge ? 0 : spread ? (i === 0 ? edge & 1 : 0) | (i === last ? edge & 2 : 0) : expands(c).y ? edge : edge & rest} />
      ))}
    </>
  );
}

function Symbol({ name, mods, style }: { name: string; mods?: Mod[]; style?: CSSProperties }) {
  const scale = mods?.find((m) => m.m === "imageScale");
  const k = scale && scale.m === "imageScale" ? (scale.value === "small" ? 0.75 : scale.value === "large" ? 1.3 : 1) : 1;
  const resizable = mods?.some((m) => m.m === "resizable");
  const drawn = <SfIcon name={name} size={k} fit={resizable} style={style} />;
  const effects = (mods ?? []).filter((m): m is Extract<Mod, { m: "symbolEffect" }> => m.m === "symbolEffect");
  const replace = !!mods?.some((m) => m.m === "content" && m.kind !== "numericText");
  if (!effects.length && !replace) return drawn;
  return (
    <SymbolMotion name={name} effects={effects} replace={replace}>
      {drawn}
    </SymbolMotion>
  );
}

function varied(name: string, env: RenderEnv): string {
  const v = env.symbolVariant;
  if (!v || v === "none" || name.split(".").includes(v)) return name;
  return `${name}.${v}`;
}

function textOf(nodes: ViewNode[] | undefined): string {
  return (nodes ?? []).map((n) => String(n.props.text ?? n.props.title ?? textOf(n.children) ?? "")).join(" ");
}

function Base({ node, env, ex, edge }: { node: ViewNode; env: RenderEnv; ex: Expand; edge: number }) {
  const p = node.props;
  switch (node.type) {
    case "Text": {
      const fixed = node.mods?.find((m) => m.m === "fixed") as Extract<Mod, { m: "fixed" }> | undefined;
      const clamp = fixed?.y ? undefined : env.lineLimit;
      const least = env.lineMin ? { minHeight: `${env.lineMin}lh` } : undefined;
      const shape: CSSProperties | undefined = fixed?.x
        ? { whiteSpace: "pre" }
        : clamp && Number.isFinite(clamp)
          ? { display: "-webkit-box", WebkitLineClamp: clamp, WebkitBoxOrient: "vertical", overflow: "hidden", ...least }
          : least && { display: "block", ...least };
      const body = node.mods?.some((m) => m.m === "content" && m.kind === "numericText") ? <RollingText text={String(p.text ?? "")} /> : String(p.text ?? "");
      if (env.shrink !== undefined && !fixed)
        return (
          <FitText min={env.shrink} style={shape}>
            {body}
          </FitText>
        );
      return (
        <span className="pv-text" style={shape}>
          {body}
        </span>
      );
    }
    case "Image": {
      if (p.system) return <Symbol name={varied(String(p.system), env)} mods={env.symbolMods ? [...(node.mods ?? []), ...env.symbolMods] : node.mods} />;
      const asset = env.assets[String(p.name ?? "")];
      const src = (p.src as string | undefined) ?? asset?.url;
      const scale = typeof p.scale === "number" ? p.scale : (asset?.scale ?? 1);
      const resizable = node.mods?.some((m) => m.m === "resizable");
      const aspect = node.mods?.find((m) => m.m === "aspect") as Extract<Mod, { m: "aspect" }> | undefined;
      const fit = aspect?.ratio !== undefined ? "fill" : aspect ? (aspect.mode === "fill" ? "cover" : "contain") : "fill";
      if (src && (p.template ?? asset?.template)) {
        return (
          <span className="pv-img-tint" style={resizable ? { width: "100%", height: "100%" } : scale > 1 ? { zoom: 1 / scale } : undefined}>
            <img className="pv-img" src={src} alt="" style={resizable ? { width: "100%", height: "100%", objectFit: fit } : undefined} />
            <i style={{ maskImage: `url("${src}")`, maskSize: resizable && fit !== "fill" ? fit : "100% 100%" }} />
          </span>
        );
      }
      if (src)
        return (
          <img
            className="pv-img"
            src={src}
            alt=""
            style={resizable ? { width: "100%", height: "100%", objectFit: fit } : scale > 1 ? { zoom: 1 / scale } : undefined}
          />
        );
      return (
        <div className="pv-img-ph" style={resizable ? { width: "100%", height: "100%", minHeight: 44 } : undefined}>
          <Symbol name="photo" />
        </div>
      );
    }
    case "Label": {
      const showIcon = p.labelStyle !== "titleOnly";
      const showTitle = p.labelStyle !== "iconOnly" && !(env.bar && p.labelStyle !== "titleAndIcon" && (p.system || node.children?.length));
      const tinted = env.listRow && !node.mods?.some((m) => m.m === "foreground");
      const icon = node.children?.length ? <Kids nodes={node.children} env={env} axis="x" /> : p.system ? <Symbol name={varied(String(p.system), env)} style={tinted ? { color: env.tint } : undefined} /> : null;
      return (
        <span className={`pv-label${env.listRow && showTitle ? " row" : ""}`}>
          {showIcon && icon ? env.listRow && showTitle ? <span className="pv-label-icon">{icon}</span> : icon : null}
          {showTitle ? node.label?.length ? <Kids nodes={node.label} env={env} axis="x" /> : <span className="pv-text">{String(p.title ?? "")}</span> : null}
        </span>
      );
    }
    case "Button":
      return <ButtonView node={node} env={env} ex={ex} />;
    case "NavigationLink":
      if (!env.inList && /^(bordered|glass)/.test(env.buttonStyle)) return <ButtonView node={node} env={env} ex={ex} />;
      return (
        <button className={`pv-navlink${env.inList ? " in-list" : ""}${p.current ? " current" : ""}`} style={{ color: env.inList || env.buttonStyle === "plain" || env.buttonStyle === "custom" ? "inherit" : env.tint }} onClick={() => !env.disabled && node.event && env.dispatch({ id: node.event, kind: "tap" })}>
          <span className="pv-row-label">{node.label?.length ? <Kids nodes={node.label} env={{ ...env, inList: false }} axis="x" /> : <span className="pv-text">{String(p.title ?? "")}</span>}</span>
          {env.inList && <Symbol name="chevron.right" style={{ color: color({ name: "tertiaryLabel" }, env), fontSize: 13 }} />}
        </button>
      );
    case "Toggle":
      if (env.toggleStyle === "button")
        return (
          <button
            className="pv-btn"
            style={{ padding: "7px 12px", borderRadius: radiusOf(env), color: p.isOn ? "#fff" : env.tint, background: p.isOn ? env.tint : "transparent" }}
            disabled={env.disabled}
            onClick={() => node.event && env.dispatch({ id: node.event, kind: "set", value: !p.isOn })}
          >
            {node.label?.length ? <Kids nodes={node.label} env={env} axis="x" /> : <span className="pv-text">{String(p.title ?? "")}</span>}
          </button>
        );
      return (
        <div className={`pv-toggle-row${env.labelsHidden ? " alone" : ""}`}>
          {!env.labelsHidden && <span className="pv-row-label">{node.label?.length ? <Kids nodes={node.label} env={env} axis="x" /> : <span className="pv-text">{String(p.title ?? "")}</span>}</span>}
          <button
            className={`pv-switch${p.isOn ? " on" : ""}`}
            style={p.isOn ? { background: env.tint === cssColor({ name: "blue" }, env.dark) ? cssColor({ name: "green" }, env.dark) : env.tint } : undefined}
            disabled={env.disabled}
            onClick={() => node.event && env.dispatch({ id: node.event, kind: "set", value: !p.isOn })}
          >
            <i />
          </button>
        </div>
      );
    case "Slider": {
      const min = Number(p.min ?? 0);
      const max = Number(p.max ?? 1);
      const value = Number(p.value ?? 0);
      const pct = max > min ? ((value - min) / (max - min)) * 100 : 0;
      return (
        <input
          className="pv-slider"
          type="range"
          min={min}
          max={max}
          step={p.step === undefined || p.step === null ? (max - min) / 1000 : Number(p.step)}
          value={value}
          disabled={env.disabled}
          style={{ background: `linear-gradient(to right, ${env.tint} ${pct}%, ${cssColor({ name: "systemFill" }, env.dark)} ${pct}%)` }}
          onChange={(e) => node.event && env.dispatch({ id: node.event, kind: "set", value: Number(e.target.value) })}
        />
      );
    }
    case "Stepper":
      return (
        <div className={`pv-toggle-row${env.labelsHidden ? " alone" : ""}`}>
          {!env.labelsHidden && <span className="pv-row-label">{node.label?.length ? <Kids nodes={node.label} env={env} axis="x" /> : <span className="pv-text">{String(p.title ?? "")}</span>}</span>}
          <span className="pv-stepper">
            <button onClick={() => node.event && env.dispatch({ id: node.event, kind: "decrement" })}>−</button>
            <i />
            <button onClick={() => node.event && env.dispatch({ id: node.event, kind: "increment" })}>+</button>
          </span>
        </div>
      );
    case "TextField":
    case "SecureField":
      if (p.editor || p.vertical)
        return (
          <textarea
            className={`pv-field ${p.editor ? "editor" : "tall"}${env.textFieldStyle === "roundedBorder" && !p.editor ? " rounded" : ""}`}
            rows={1}
            style={{ minHeight: env.lineMin ? `${env.lineMin}lh` : undefined, maxHeight: env.lineLimit && Number.isFinite(env.lineLimit) ? `${env.lineLimit}lh` : undefined }}
            value={String(p.text ?? "")}
            placeholder={p.editor ? undefined : String(p.placeholder ?? "")}
            disabled={env.disabled}
            onChange={(e) => node.event && env.dispatch({ id: node.event, kind: "set", value: e.target.value })}
          />
        );
      return (
        <input
          className={`pv-field ${env.textFieldStyle === "roundedBorder" ? "rounded" : ""}`}
          type={node.type === "SecureField" ? "password" : "text"}
          value={String(p.text ?? "")}
          placeholder={String(p.placeholder ?? "")}
          disabled={env.disabled}
          onChange={(e) => node.event && env.dispatch({ id: node.event, kind: "set", value: e.target.value })}
        />
      );
    case "Picker":
      return <PickerView node={node} env={env} />;
    case "ProgressView":
      if (p.value === undefined || p.value === null)
        return (
          <span className="pv-spinner">
            {Array.from({ length: 8 }, (_v, i) => (
              <i key={i} style={{ transform: `rotate(${i * 45}deg)`, opacity: 0.25 + i * 0.09 }} />
            ))}
          </span>
        );
      return (
        <div className="pv-progress">
          {p.title ? <span className="pv-text">{String(p.title)}</span> : null}
          <span className="pv-progress-track" style={{ background: cssColor({ name: "systemFill" }, env.dark) }}>
            <span style={{ width: `${Math.max(0, Math.min(1, Number(p.value) / Number(p.total ?? 1))) * 100}%`, background: env.tint }} />
          </span>
        </div>
      );
    case "Link":
      return <span className="pv-text" style={{ color: env.tint }}>{String(p.title ?? "")}</span>;
    case "Spacer":
      return null;
    case "Divider":
      return <div className="pv-divider" style={{ background: cssColor({ name: "separator" }, env.dark) }} />;
    case "Color":
      return <div className="pv-color" style={{ background: paint(p.color as ColorSpec, env) }} />;
    case "Rectangle":
    case "RoundedRectangle":
    case "Capsule":
    case "Circle":
    case "Ellipse":
      return <ShapeView node={node} env={env} />;
    case "VStack":
    case "LazyVStack":
      return (
        <div className="pv-stack" style={{ flexDirection: "column", alignItems: ALIGN[String(p.alignment ?? "center")] ?? "center", gap: p.spacing === undefined || p.spacing === null ? 8 : Number(p.spacing), flex: ex.y ? "1 1 auto" : undefined, minHeight: ex.y || yields(node) ? 0 : undefined, alignSelf: ex.x ? "stretch" : undefined }}>
          <Kids nodes={node.children} env={env} axis="y" edge={edge} spread />
        </div>
      );
    case "HStack":
    case "LazyHStack": {
      const a = String(p.alignment ?? "center");
      return (
        <div className="pv-stack" style={{ flexDirection: "row", alignItems: a.includes("Baseline") ? "baseline" : (ALIGN[a] ?? "center"), gap: p.spacing === undefined || p.spacing === null ? 8 : Number(p.spacing), flex: ex.y ? "1 1 auto" : undefined, minHeight: ex.y || yields(node) ? 0 : undefined, alignSelf: ex.x ? "stretch" : undefined }}>
          <Kids nodes={node.children} env={env} axis="x" edge={edge} />
        </div>
      );
    }
    case "Layout":
    case "ViewThatFits": {
      const items = (node.children ?? []).map((child) => <Node key={child.id} node={child} env={env} axis="y" />);
      return node.type === "Layout" ? <Arranged id={String(p.layout ?? "")} arrange={env.arrange} items={items} /> : <FirstFitting axes={String(p.axes ?? "both")} items={items} />;
    }
    case "ZStack": {
      const a = String(p.alignment ?? "center");
      const style: CSSProperties = {
        justifyItems: /leading|Leading/.test(a) ? "start" : /trailing|Trailing/.test(a) ? "end" : "center",
        alignItems: /^top|Top/.test(a) ? "start" : /^bottom|Bottom/.test(a) ? "end" : "center",
        flex: ex.y ? "1 1 auto" : undefined,
        alignSelf: ex.x ? "stretch" : undefined,
      };
      if (typeof p.measure === "string")
        return (
          <Measured node={node} env={env} className={p.geometry ? "pv-zstack pv-geo" : "pv-zstack"} style={style}>
            <Kids nodes={node.children} env={env} axis="z" />
          </Measured>
        );
      return (
        <div className="pv-zstack" style={style}>
          <Kids nodes={node.children} env={env} axis="z" edge={edge} rest={(/^top|Top/.test(a) ? 1 : 0) | (/^bottom|Bottom/.test(a) ? 2 : 0)} />
        </div>
      );
    }
    case "Map":
      return <MapView node={node} env={env} draw={drawWith({ ...env, inList: false })} edge={edge} />;
    case "Video":
      return <VideoView node={node} env={env} draw={drawWith(env)} />;
    case "Web":
      return <WebPageView node={node} env={env} draw={drawWith(env)} />;
    case "Table":
      return <TableView node={node} env={env} draw={drawWith(env)} />;
    case "PhotoGrid":
      return <PhotoGrid node={node} env={env} draw={drawWith(env)} />;
    case "Path":
      return <PathView node={node} env={env} />;
    case "Canvas":
      return <CanvasView node={node} env={env} />;
    case "Chart":
      return <ChartView node={node} env={env} />;
    case "Gauge":
      return <GaugeView node={node} env={env} />;
    case "SplitView":
      return (
        <div className="pv-split" style={{ borderColor: cssColor({ name: "separator" }, env.dark) }}>
          {(node.children ?? []).map((c) => (
            <div key={c.id} className={`pv-split-col ${String(c.props.column ?? "detail")}`}>
              <Node node={c} env={env} axis="y" edge={3} />
            </div>
          ))}
        </div>
      );
    case "ToolbarItem":
      return <Kids nodes={node.children} env={env} axis="x" />;
    case "LazyVGrid":
      return (
        <div className="pv-grid" style={{ gridTemplateColumns: `repeat(${Number(p.columns ?? 2)}, minmax(0, 1fr))`, gap: p.spacing === undefined || p.spacing === null ? 8 : Number(p.spacing) }}>
          <Kids nodes={node.children} env={env} axis="z" />
        </div>
      );
    case "ScrollView":
      return (
        <div className={`pv-scroll ${p.axis === "horizontal" ? "h" : `v${under(edge)}`}`}>
          <div className="pv-scroll-content" style={padsOf(node)}>
            <Kids nodes={node.children} env={env} axis={p.axis === "horizontal" ? "x" : "y"} />
          </div>
        </div>
      );
    case "List":
    case "Form":
      return <ListView node={node} env={env} edge={edge} />;
    case "Section":
      return (
        <div className="pv-stack" style={{ flexDirection: "column", alignItems: "stretch", gap: 8 }}>
          {p.header ? <span className="pv-text pv-section-header">{String(p.header)}</span> : null}
          <Kids nodes={node.label} env={env} axis="y" />
          <Kids nodes={node.children} env={env} axis="y" />
        </div>
      );
    case "NavigationStack":
      return <NavStack node={node} env={env} edge={edge} />;
    case "TabView":
      return <TabsView node={node} env={env} edge={edge} />;
    case "Unsupported":
      return <Placeholder node={node} />;
  }
  if (node.children?.length)
    return (
      <div className="pv-stack" style={{ flexDirection: "column", alignItems: "center", gap: 8 }}>
        <Kids nodes={node.children} env={env} axis="y" edge={edge} spread />
      </div>
    );
  return null;
}

const radiusOf = (env: RenderEnv): number | string => {
  const s = env.borderShape;
  if (s?.value === "roundedRectangle") return s.radius ?? 12;
  return s?.value === "circle" ? "50%" : 9999;
};

function ButtonView({ node, env, ex }: { node: ViewNode; env: RenderEnv; ex: Expand }) {
  const p = node.props;
  const wide = !!env.watch && !env.inList;
  const fill: CSSProperties = { alignSelf: ex.x || wide ? "stretch" : undefined, flex: ex.y ? "1 1 auto" : undefined, minHeight: wide ? 44 : undefined };
  const destructive = p.role === "destructive";
  const tint = destructive ? (cssColor({ name: "red" }, env.dark) ?? env.tint) : env.tint;
  const content = node.label?.length ? <Kids nodes={node.label} env={{ ...env, inList: false }} axis="x" /> : <span className="pv-text">{String(p.title ?? "")}</span>;
  const size = env.controlSize;
  const [padY, padX] = size === "mini" ? [4, 9] : size === "small" ? [5, 10] : size === "large" ? [15, 20] : size === "extraLarge" ? [18, 24] : [7, 12];
  const pad = env.borderShape?.value === "circle" ? `${padY}px` : `${padY}px ${padX}px`;
  const [menu, setMenu] = useState(false);
  const self = useRef<HTMLSpanElement | null>(null);
  const click = () => {
    if (env.disabled) return;
    if (node.event) env.dispatch({ id: node.event, kind: "tap" });
    else if (p.menu) setMenu(true);
  };
  if (p.menu)
    return (
      <span ref={self} className="pv-menu-host" style={{ alignSelf: fill.alignSelf, flex: fill.flex }} onContextMenu={(e) => (e.preventDefault(), e.stopPropagation(), !env.disabled && setMenu(true))}>
        <ButtonBody node={node} env={env} fill={fill} pad={pad} tint={tint} destructive={destructive} content={content} click={click} />
        {menu && <MenuPopup rows={menuRows(node.children ?? [], env)} anchor={() => self.current} env={env} onClose={() => setMenu(false)} />}
      </span>
    );
  return <ButtonBody node={node} env={env} fill={fill} pad={pad} tint={tint} destructive={destructive} content={content} click={click} />;
}

function ButtonBody({ env, fill, pad, tint, destructive, content, click }: { node: ViewNode; env: RenderEnv; fill: CSSProperties; pad: string; tint: string; destructive: boolean; content: ReactNode; click: () => void }) {
  const style = env.buttonStyle;
  if (style === "custom")
    return (
      <button className="pv-btn bare" style={fill} onClick={click} disabled={env.disabled}>
        {content}
      </button>
    );
  if (style === "glass" || style === "glassProminent")
    return (
      <GlassButton
        className={`pv-btn pv-glass${env.dark ? " dark" : ""}`}
        style={{ ...fill, padding: pad, borderRadius: radiusOf(env), color: style === "glassProminent" ? "#fff" : "inherit", fontWeight: style === "glassProminent" ? 600 : undefined, ["--pv-glass-tint" as string]: style === "glassProminent" ? tint : "transparent", ["--pv-glass-mix" as string]: style === "glassProminent" ? "88%" : "0%" } as CSSProperties}
        onClick={click}
        disabled={env.disabled}
      >
        {content}
      </GlassButton>
    );
  if (style === "borderedProminent")
    return (
      <button className="pv-btn" style={{ ...fill, background: tint, color: "#fff", padding: pad, borderRadius: radiusOf(env), fontWeight: 600 }} onClick={click} disabled={env.disabled}>
        {content}
      </button>
    );
  if (style === "bordered")
    return (
      <button className="pv-btn" style={{ ...fill, background: `color-mix(in srgb, ${tint} 16%, transparent)`, color: tint, padding: pad, borderRadius: radiusOf(env) }} onClick={click} disabled={env.disabled}>
        {content}
      </button>
    );
  if (env.watch && !env.inList && style !== "plain" && style !== "borderless")
    return (
      <button className="pv-btn pv-watch-btn" style={{ ...fill, alignSelf: "stretch", color: destructive ? tint : "inherit" }} onClick={click} disabled={env.disabled}>
        {content}
      </button>
    );
  return (
    <button className={`pv-btn plain${env.inList ? " in-list" : ""}`} style={{ ...fill, color: style === "plain" ? "inherit" : tint }} onClick={click} disabled={env.disabled}>
      {content}
    </button>
  );
}

function PickerView({ node, env }: { node: ViewNode; env: RenderEnv }) {
  const p = node.props;
  const options = (p.options as { tag: unknown; label: ViewNode[] }[] | undefined) ?? [];
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement | null>(null);
  const selected = options.find((o) => o.tag === p.selection);
  const pick = (tag: unknown) => {
    setOpen(false);
    if (node.event) env.dispatch({ id: node.event, kind: "set", value: tag });
  };
  if (env.pickerStyle === "segmented")
    return (
      <div className="pv-segmented" style={{ background: cssColor({ name: "systemFill" }, env.dark) }}>
        {options.map((o, i) => (
          <button key={i} className={o.tag === p.selection ? "on" : ""} style={o.tag === p.selection && env.dark ? { background: "#636366", color: "#fff" } : undefined} onClick={() => pick(o.tag)}>
            {textOf(o.label)}
          </button>
        ))}
      </div>
    );
  if (env.pickerStyle === "inline" || env.pickerStyle === "wheel")
    return (
      <div className="pv-stack" style={{ flexDirection: "column", alignItems: "stretch", gap: 0, alignSelf: "stretch" }}>
        {options.map((o, i) => (
          <button key={i} className="pv-option" onClick={() => pick(o.tag)}>
            <span>{textOf(o.label)}</span>
            {o.tag === p.selection && <Symbol name="checkmark" style={{ color: env.tint }} />}
          </button>
        ))}
      </div>
    );
  return (
    <div className="pv-toggle-row pv-menu-picker">
      {p.title && !env.labelsHidden ? <span className="pv-row-label">{String(p.title)}</span> : null}
      <button ref={button} className="pv-menu-btn" style={{ color: env.inList ? color({ name: "secondary" }, env) : env.tint }} onClick={() => setOpen(!open)}>
        <span>{selected ? textOf(selected.label) : ""}</span>
        <Symbol name="chevron.up.chevron.down" style={{ fontSize: 12 }} />
      </button>
      {open && <MenuPopup rows={options.map((o, i) => ({ key: String(i), title: textOf(o.label), on: o.tag === p.selection, run: () => pick(o.tag) }))} anchor={() => button.current} env={env} onClose={() => setOpen(false)} />}
    </div>
  );
}

function ShapeView({ node, env }: { node: ViewNode; env: RenderEnv }) {
  const fill = node.mods?.filter((m) => m.m === "fill").pop() as Extract<Mod, { m: "fill" }> | undefined;
  const stroke = node.mods?.filter((m) => m.m === "stroke").pop() as Extract<Mod, { m: "stroke" }> | undefined;
  const fillCss = stroke && !fill ? "transparent" : (paint(fill?.color, env) ?? "currentColor");
  const plainDisc = node.type === "Circle" && !!fill?.color.gradient && !stroke && !node.mods?.some((m) => m.m === "trim");
  if (plainDisc) return <div className="pv-shape" style={{ background: fillCss, clipPath: "circle(closest-side)" }} />;
  if (node.type === "Circle") return <CircleView node={node} env={env} />;
  const radius =
    node.type === "Circle" || node.type === "Ellipse" ? "50%" : node.type === "Capsule" ? 9999 : node.type === "RoundedRectangle" ? Number(node.props.radius ?? 8) : 0;
  if (stroke?.color.gradient && !fill)
    return (
      <div
        className="pv-shape pv-ring"
        style={{
          borderRadius: radius,
          border: `${stroke.width}px solid transparent`,
          background: `${paint(stroke.color, env)} border-box`,
        }}
      />
    );
  return (
    <div
      className="pv-shape"
      style={{
        background: fillCss,
        borderRadius: radius,
        boxShadow: stroke ? `inset 0 0 0 ${stroke.width}px ${color(stroke.color, env)}` : undefined,
      }}
    />
  );
}

function rowsOf(nodes: ViewNode[]): { header?: ViewNode; rows: ViewNode[] }[] {
  const out: { header?: ViewNode; rows: ViewNode[] }[] = [];
  let loose: ViewNode[] = [];
  const flush = () => {
    if (loose.length) out.push({ rows: loose });
    loose = [];
  };
  for (const n of nodes) {
    if (n.type === "Section") {
      flush();
      out.push({ header: n, rows: n.children ?? [] });
    } else if (n.type === "Group" && !n.mods?.length) loose.push(...(n.children ?? []));
    else loose.push(n);
  }
  flush();
  return out;
}

function padsOf(node: ViewNode): CSSProperties | undefined {
  const pads = node.mods?.filter((m): m is Extract<Mod, { m: "contentPad" }> => m.m === "contentPad") ?? [];
  if (!pads.length) return undefined;
  const sum = (k: "top" | "leading" | "bottom" | "trailing") => pads.reduce((n, m) => n + m[k], 0);
  return { padding: `${sum("top")}px ${sum("trailing")}px ${sum("bottom")}px ${sum("leading")}px`, boxSizing: "border-box" };
}

const under = (edge: number) => `${edge & 1 ? " pv-under-top" : ""}${edge & 2 ? " pv-under-bottom" : ""}`;

function ListView({ node, env, edge }: { node: ViewNode; env: RenderEnv; edge: number }) {
  const plain = env.listStyle === "plain";
  const sections = rowsOf(node.children ?? []);
  const rowEnv = useMemo<RenderEnv>(() => ({ ...env, inList: true, listRow: true, buttonStyle: env.buttonStyle }), [env]);
  const card = plain ? "transparent" : cssColor({ name: "secondarySystemGroupedBackground" }, env.dark);
  const backdrop = env.listBg === false ? "transparent" : plain ? cssColor({ name: "systemBackground" }, env.dark) : cssColor({ name: "systemGroupedBackground" }, env.dark);
  const rowMod = <K extends Mod["m"]>(r: ViewNode, kind: K) => r.mods?.filter((m): m is Extract<Mod, { m: K }> => m.m === kind).pop();
  const bare = (r: ViewNode | undefined) => !!r && rowMod(r, "rowSep")?.hidden === true;
  const editing = node.props.editing === true;
  const gaps = node.mods?.filter((m): m is Extract<Mod, { m: "listGap" }> => m.m === "listGap") ?? [];
  const rowGap = gaps.find((g) => g.row !== undefined)?.row ?? 0;
  const sectionGap = gaps.find((g) => g.section !== undefined)?.section;
  const loud = node.mods?.some((m) => m.m === "prominent") ?? false;
  const special = (r: ViewNode) => r.mods?.some((m) => m.m === "swipe" || m.m === "move" || m.m === "select") ?? false;
  const pickRow = (r: ViewNode) => {
    const select = rowMod(r, "select");
    if (select) env.dispatch({ id: select.event, kind: "tap" });
  };
  const watchList = () => (
      <div className="pv-list watch">
        {sections.map((s, i) => (
          <div key={i} className="pv-list-section">
            {(s.header?.props.header || s.header?.label?.length) && (
              <div className="pv-list-header" style={{ color: cssColor({ name: "secondary" }, true) }}>
                {s.header?.label?.length ? <Kids nodes={s.header.label} env={env} axis="x" /> : String(s.header?.props.header ?? "")}
              </div>
            )}
            {s.rows.map((r) => {
              const bg = rowMod(r, "rowBg");
              return (
                <div key={r.id} className="pv-row pv-watch-row" style={bg ? { background: bg.view ? "transparent" : color(bg.color, env) } : undefined} onClick={special(r) ? () => pickRow(r) : undefined}>
                  <Node node={r} env={rowEnv} axis="x" />
                </div>
              );
            })}
            {s.header?.props.footer ? <div className="pv-list-footer" style={{ color: cssColor({ name: "secondary" }, true) }}>{String(s.header.props.footer)}</div> : null}
          </div>
        ))}
      </div>
    );
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const k = el.getBoundingClientRect().width / Math.max(1, el.offsetWidth) || 1;
    const seps = [...el.querySelectorAll<HTMLElement>(".pv-sep")].slice(0, 400);
    const left = seps.map((sep) => {
      const text = (sep.previousElementSibling?.querySelector(".pv-text") ?? sep.previousElementSibling?.querySelector(".pv-row-label"));
      const row = sep.parentElement?.getBoundingClientRect();
      return text && row ? (text.getBoundingClientRect().left - row.left) / k : 16;
    });
    seps.forEach((sep, i) => {
      sep.style.marginLeft = `${left[i] >= 8 && left[i] < 130 ? Math.round(left[i]) : 16}px`;
    });
  });
  if (env.watch) return watchList();
  return (
    <div ref={box} className={`pv-list${plain ? " plain" : ""}${under(edge)}`} style={{ background: backdrop }}>
      {sections.map((s, i) => (
        <div key={i} className="pv-list-section" style={sectionGap === undefined || i === 0 ? undefined : { marginTop: sectionGap }}>
          {(s.header?.props.header || s.header?.label?.length) && (
            <div className={`pv-list-header${loud || s.header?.mods?.some((m) => m.m === "prominent") ? " loud" : ""}`} style={{ color: cssColor({ name: loud || s.header?.mods?.some((m) => m.m === "prominent") ? "label" : "secondary" }, env.dark) }}>
              {s.header?.label?.length ? <Kids nodes={s.header.label} env={env} axis="x" /> : String(s.header?.props.header ?? "")}
            </div>
          )}
          <div className={`pv-list-card${rowGap ? " spaced" : ""}`} style={{ background: rowGap || s.rows.some((r) => rowMod(r, "rowBg")) ? "transparent" : card, gap: rowGap || undefined }}>
            {s.rows.map((r, j) => {
              const bg = rowMod(r, "rowBg");
              const insets = rowMod(r, "rowInsets");
              const style: CSSProperties = {};
              if (bg) style.background = bg.view ? "transparent" : (color(bg.color, env) ?? card);
              else if (rowGap || s.rows.some((x) => rowMod(x, "rowBg"))) style.background = card;
              if (bg?.view) {
                style.position = "relative";
                style.isolation = "isolate";
              }
              if (insets) style.padding = `${insets.top}px ${insets.trailing}px ${insets.bottom}px ${insets.leading}px`;
              return (
                <Fragment key={r.id}>
                  {j > 0 && !rowGap && !bare(r) && !bare(s.rows[j - 1]) && <div className="pv-sep" style={{ background: cssColor({ name: "separator" }, env.dark) }} />}
                  {(() => {
                    const menu = rowMod(r, "menu");
                    const shown = menu ? { ...r, mods: r.mods?.filter((m) => m.m !== "menu") } : r;
                    const inside = (
                      <>
                        {bg?.view && (
                          <div className="pv-zstack pv-under">
                            {bg.view.map((v) => (
                              <Node key={v.id} node={v} env={env} axis="z" />
                            ))}
                          </div>
                        )}
                        <Node node={shown} env={rowEnv} axis="x" />
                      </>
                    );
                    const line = special(r) ? (
                      <SwipeRow row={r} env={env} editing={editing} className="pv-row" style={{ background: plain ? backdrop : card, ...style }}>
                        {inside}
                      </SwipeRow>
                    ) : (
                      <div className="pv-row" style={style}>
                        {inside}
                      </div>
                    );
                    return menu ? (
                      <ContextMenu mod={menu} env={env} draw={drawWith(env)}>
                        {line}
                      </ContextMenu>
                    ) : (
                      line
                    );
                  })()}
                </Fragment>
              );
            })}
          </div>
          {s.header?.props.footer ? (
            <div className="pv-list-footer" style={{ color: cssColor({ name: "secondary" }, env.dark) }}>
              {String(s.header.props.footer)}
            </div>
          ) : null}
        </div>
      ))}
    </div>
  );
}

function pageMods<K extends Mod["m"]>(nodes: ViewNode[] | undefined, kind: K, out: Extract<Mod, { m: K }>[] = []): Extract<Mod, { m: K }>[] {
  for (const n of nodes ?? []) {
    for (const m of n.mods ?? []) if (m.m === kind) out.push(m as Extract<Mod, { m: K }>);
    if (n.type === "NavigationStack" || n.type === "TabView" || n.type === "SplitView") continue;
    pageMods(n.type === "NavigationLink" ? n.label : [...(n.children ?? []), ...(n.label ?? [])], kind, out);
  }
  return out;
}

function findTitle(nodes: ViewNode[] | undefined): { title: string; mode?: string } | null {
  const m = pageMods(nodes, "navTitle")[0];
  return m ? { title: m.title, mode: m.mode } : null;
}

type BarItem = Extract<Mod, { m: "toolbar" }>["items"][number];

function BarItems({ items, env }: { items: BarItem[]; env: RenderEnv }) {
  const groups: (BarItem[] | null)[] = [];
  for (const item of items) {
    const last = groups[groups.length - 1];
    if (item.view.length === 1 && item.view[0].type === "Spacer") groups.push(null);
    else if (last && !/cancel|confirm|destructive/.test(item.placement)) last.push(item);
    else groups.push([item]);
  }
  return (
    <>
      {groups.map((group, i) =>
        group ? (
          <Glass key={i} className={`pv-bar-item pv-glass${env.dark ? " dark" : ""}`}>
            <Kids nodes={group.flatMap((item) => item.view)} env={env} axis="x" />
          </Glass>
        ) : (
          <span key={i} className="pv-bar-gap" />
        ),
      )}
    </>
  );
}

function NavStack({ node, env, edge }: { node: ViewNode; env: RenderEnv; edge: number }) {
  const pages = node.label ?? [];
  const levels: { id: string; nodes: ViewNode[]; back?: string }[] = [{ id: "root", nodes: node.children ?? [] }, ...pages.map((p) => ({ id: p.id, nodes: p.children ?? [], back: p.event }))];
  const first = useRef(true);
  const born = first.current;
  first.current = false;
  return (
    <div className={`pv-nav${env.watch ? " watch" : ""}`}>
      {levels.map((level, i) => (
        <NavLevel key={i} nodes={level.nodes} env={env} edge={edge} back={level.back} depth={i} buried={i < levels.length - 1} still={born} />
      ))}
    </div>
  );
}

function SearchField({ mod, env }: { mod: Extract<Mod, { m: "search" }>; env: RenderEnv }) {
  const value = mod.text ?? "";
  return (
    <label className="pv-search" style={{ background: cssColor({ name: "systemFill" }, env.dark), color: cssColor({ name: "secondary" }, env.dark) }}>
      <Symbol name="magnifyingglass" />
      <input value={value} placeholder={mod.prompt} readOnly={!mod.event} onChange={(e) => mod.event && env.dispatch({ id: mod.event, kind: "set", value: e.target.value })} style={{ color: env.dark ? "#fff" : "#000" }} />
      {value && (
        <button onClick={() => mod.event && env.dispatch({ id: mod.event, kind: "set", value: "" })}>
          <Symbol name="xmark.circle.fill" />
        </button>
      )}
    </label>
  );
}

function NavLevel({ nodes: page, env, edge, back, depth, buried, still }: { nodes: ViewNode[]; env: RenderEnv; edge: number; back?: string; depth: number; buried: boolean; still: boolean }) {
  const screen = useContext(ScreenContext);
  const ref = useFarewell(depth ? screen.el : null, "pv-pop", 320);
  const title = findTitle(page);
  const barEnv = useMemo<RenderEnv>(() => ({ ...env, inList: false, listRow: false, bar: true, buttonStyle: "plain" }), [env]);
  const items = pageMods(page, "toolbar").flatMap((m) => m.items);
  const leading = items.filter((i) => /[lL]eading|cancellation|^navigation$/.test(i.placement));
  const bottom = items.filter((i) => /bottomBar|status/.test(i.placement));
  const principal = items.filter((i) => i.placement === "principal");
  const trailing = items.filter((i) => !leading.includes(i) && !bottom.includes(i) && !principal.includes(i) && i.placement !== "keyboard");
  const search = pageMods(page, "search")[0];
  const inline = title?.mode === "inline" || (depth > 0 && title?.mode !== "large");
  const bars = pageMods(page, "bars");
  const subtitle = pageMods(page, "subtitle")[0]?.text;
  const showBar = !bars.some((b) => b.nav) && (!!title?.title || depth > 0 || leading.length > 0 || trailing.length > 0 || principal.length > 0);
  const large = showBar && !inline && !!title?.title;
  const insets = { "--pv-nav-top": `${(showBar ? 44 : 0) + (large ? (subtitle ? 71 : 51) : 0) + (search ? 46 : 0)}px`, "--pv-nav-bottom": bottom.length ? "52px" : "0px" } as CSSProperties;
  const collapse = (e: UIEvent<HTMLDivElement>) => {
    const scroller = e.target as HTMLElement;
    if (!scroller.classList.contains("pv-under-top") || scroller.closest(".pv-nav-layer") !== e.currentTarget) return;
    const y = scroller.scrollTop;
    e.currentTarget.style.setProperty("--pv-scroll", `${-Math.min(y, 110)}px`);
    e.currentTarget.style.setProperty("--pv-late", String(Math.max(0, Math.min(1, (y - 30) / 16))));
  };
  const pop = () => back && env.dispatch({ id: back, kind: "tap" });
  const layer = `pv-nav-layer${depth ? " pushed" : ""}${buried ? " buried" : ""}${depth && !still ? " pv-push" : ""}`;
  const shade = depth ? ({ "--pv-page": env.watch ? "#000" : cssColor({ name: pageBackground(page) }, env.dark) } as CSSProperties) : undefined;
  if (env.watch)
    return (
      <div ref={ref} className={layer} style={shade}>
        <div className="pv-watch-bar" style={{ color: env.tint }}>
          {depth > 0 && (
            <button className="pv-watch-back" onClick={pop}>
              <Symbol name="chevron.left" />
            </button>
          )}
          <span className="pv-watch-title">{title?.title ?? ""}</span>
        </div>
        <div className="pv-nav-content watch">
          <div className="pv-nav-page">
            <Kids nodes={page} env={env} axis="y" edge={edge & 2} />
          </div>
        </div>
      </div>
    );
  return (
    <div ref={ref} className={layer} style={shade} onScrollCapture={large ? collapse : undefined}>
      {showBar && <div className="pv-nav-fade" style={{ "--pv-page": cssColor({ name: pageBackground(page) }, env.dark) } as CSSProperties} />}
      {showBar && (
        <div className="pv-navbar">
          <div className="pv-bar-side">
            {depth > 0 && !bars.some((b) => b.back) && (
              <GlassButton className={`pv-back pv-glass${env.dark ? " dark" : ""}`} onClick={pop}>
                <Symbol name="chevron.left" style={{ fontSize: 20 }} />
              </GlassButton>
            )}
            <BarItems items={leading} env={barEnv} />
          </div>
          <div className="pv-bar-center">{principal.length ? <Kids nodes={principal.flatMap((i) => i.view)} env={barEnv} axis="x" /> : title?.title ? <span className={`pv-navbar-title${inline ? "" : " pv-late"}`}>{title.title}{inline && subtitle ? <small>{subtitle}</small> : null}</span> : null}</div>
          <div className="pv-bar-side end">
            <BarItems items={trailing} env={barEnv} />
          </div>
        </div>
      )}
      <div className="pv-nav-content" style={insets}>
        {large ? <div className="pv-large-title">{title?.title}{subtitle ? <small>{subtitle}</small> : null}</div> : null}
        {search && <SearchField mod={search} env={env} />}
        <div className="pv-nav-page">
          <Kids nodes={page} env={env} axis="y" edge={(edge & 2) | 1} />
        </div>
      </div>
      {bottom.length > 0 && (
        <div className="pv-bottombar">
          <BarItems items={bottom} env={barEnv} />
        </div>
      )}
    </div>
  );
}

function topPage(shown: ViewNode | null): ViewNode[] {
  if (!shown) return [];
  const stack = shown.type === "NavigationStack" ? shown : shown.children?.find((c) => c.type === "NavigationStack");
  const last = stack?.label?.[stack.label.length - 1];
  return last ? (last.children ?? []) : stack ? (stack.children ?? []) : [shown];
}

function TabsView({ node, env, edge }: { node: ViewNode; env: RenderEnv; edge: number }) {
  const [local, setLocal] = useState(0);
  const { ipad } = useContext(ScreenContext);
  const tabs = node.children ?? [];
  const index = typeof node.props.selected === "number" ? node.props.selected : local;
  const setIndex = (i: number) => {
    setLocal(i);
    if (node.event) env.dispatch({ id: node.event, kind: "set", value: i });
  };
  const current = tabs[Math.min(index, tabs.length - 1)];
  const accessory = node.mods?.find((m) => m.m === "accessory") as Extract<Mod, { m: "accessory" }> | undefined;
  const shown = useMemo(() => (current ? { ...current, mods: current.mods?.filter((m) => m.m !== "tabItem") } : null), [current]);
  const bare = pageMods(topPage(shown), "bars").some((b) => b.tab);
  const under = ipad || bare ? 0 : accessory ? 126 : 70;
  if (env.watch || node.props.style === "page" || node.props.style === "verticalPage") return <PagesView tabs={tabs} index={Math.min(index, tabs.length - 1)} env={env} edge={edge} onChange={setIndex} />;
  return (
    <div className={`pv-tabs${ipad ? " ipad" : ""}`}>
      <div className="pv-tab-content" style={{ paddingBottom: under, "--pv-tab-bottom": `${under}px` } as CSSProperties}>
        {shown ? <Node node={shown} env={env} axis="y" edge={expands(shown).y ? (edge & 1) | 2 : 0} /> : null}
      </div>
      {!ipad && !bare && <div className="pv-tab-fade" style={{ "--pv-page": cssColor({ name: pageBackground(shown ? [shown] : []) }, env.dark) } as CSSProperties} />}
      {accessory && (
        <Glass className={`pv-accessory pv-glass${env.dark ? " dark" : ""}`}>
          <Kids nodes={accessory.view} env={env} axis="x" />
        </Glass>
      )}
      {!bare && (<div className="pv-tabrow">
        {[false, true].map((alone) => {
          const shownTabs = tabs.map((t, i) => ({ t, i })).filter(({ t }) => (t.props.role === "search") === alone);
          if (!shownTabs.length) return null;
          return (
      <Glass key={String(alone)} className={`pv-tabbar pv-glass${env.dark ? " dark" : ""}${alone ? " alone" : ""}`}>
        {shownTabs.map(({ t, i }) => {
          const item = t.mods?.find((m) => m.m === "tabItem") as Extract<Mod, { m: "tabItem" }> | undefined;
          const label = item?.label ?? [];
          const lbl = label.find((l) => l.type === "Label");
          const img = label.find((l) => l.type === "Image");
          const txt = label.find((l) => l.type === "Text");
          const icon = lbl?.children?.find((c) => c.type === "Image");
          const system = String(lbl?.props.system ?? icon?.props.system ?? img?.props.system ?? "circle");
          const title = String(lbl?.props.title ?? (lbl?.label?.length ? textOf(lbl.label) : undefined) ?? txt?.props.text ?? "");
          return (
            <button key={t.id} className={`pv-tab${i === index ? " on" : ""}`} style={{ color: i === index ? env.tint : cssColor({ name: "label" }, env.dark) }} onClick={() => setIndex(i)}>
              {(!ipad || alone) && <Symbol name={i === index && !system.endsWith(".fill") ? `${system}.fill` : system} style={{ fontSize: ipad ? 17 : 22 }} />}
              {!alone && <span>{title}</span>}
            </button>
          );
        })}
      </Glass>
          );
        })}
      </div>)}
    </div>
  );
}

function PagesView({ tabs, index, env, edge, onChange }: { tabs: ViewNode[]; index: number; env: RenderEnv; edge: number; onChange: (i: number) => void }) {
  const drag = useRef<{ x: number; k: number } | null>(null);
  const [shift, setShift] = useState(0);
  const box = useRef<HTMLDivElement | null>(null);
  const wheel = useRef(0);
  const settle = (dx: number) => {
    const w = box.current?.offsetWidth ?? 1;
    setShift(0);
    if (dx < -w * 0.2 && index < tabs.length - 1) onChange(index + 1);
    else if (dx > w * 0.2 && index > 0) onChange(index - 1);
  };
  return (
    <div
      ref={box}
      className="pv-pages"
      onPointerDown={(e) => {
        if (e.button !== 0 || (e.target as HTMLElement).closest("input, .pv-gesture")) return;
        const el = e.currentTarget;
        const from = { x: e.clientX, k: el.getBoundingClientRect().width / Math.max(1, el.offsetWidth) };
        drag.current = from;
        let dx = 0;
        const move = (ev: PointerEvent) => {
          dx = (ev.clientX - from.x) / from.k;
          if (Math.abs(dx) > 6) setShift((index === 0 && dx > 0) || (index === tabs.length - 1 && dx < 0) ? dx * 0.3 : dx);
        };
        const up = () => {
          window.removeEventListener("pointermove", move);
          window.removeEventListener("pointerup", up);
          window.removeEventListener("pointercancel", up);
          drag.current = null;
          settle(dx);
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
        window.addEventListener("pointercancel", up);
      }}
      onWheel={(e) => {
        if (Math.abs(e.deltaX) < 20 || performance.now() - wheel.current < 450) return;
        wheel.current = performance.now();
        settle(e.deltaX > 0 ? -1e6 : 1e6);
      }}
    >
      <div className={`pv-pages-track${shift ? " live" : ""}`} style={{ transform: `translateX(calc(${-index * 100}% + ${shift}px))` }}>
        {tabs.map((t) => (
          <div key={t.id} className="pv-pages-page">
            <Node node={{ ...t, mods: t.mods?.filter((m) => m.m !== "tabItem") }} env={env} axis="y" edge={expands(t).y ? edge : 0} />
          </div>
        ))}
      </div>
      {tabs.length > 1 && (
        <div className="pv-dots">
          {tabs.map((t, i) => (
            <button key={t.id} className={i === index ? "on" : ""} onClick={() => onChange(i)} />
          ))}
        </div>
      )}
    </div>
  );
}
