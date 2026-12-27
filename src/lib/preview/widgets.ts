import type { ColorSpec, Mod, ShapeSpec, ViewNode } from "./types";

export const HOME_FAMILIES = ["systemSmall", "systemMedium", "systemLarge"];

const KNOWN = new Set([...HOME_FAMILIES, "systemExtraLarge", "accessoryCircular", "accessoryRectangular", "accessoryInline", "accessoryCorner"]);

export function familySize(family: string, width: number): { width: number; height: number } {
  if (family === "accessoryCircular" || family === "accessoryCorner") return { width: 72, height: 72 };
  if (family === "accessoryRectangular") return { width: 160, height: 72 };
  if (family === "accessoryInline") return { width: 234, height: 26 };
  const [small, wide, tall] = width >= 700 ? [155, 342, 342] : width >= 428 ? [170, 364, 382] : width >= 390 ? [158, 338, 354] : width >= 375 ? [148, 321, 324] : [141, 292, 311];
  if (family === "systemMedium") return { width: wide, height: small };
  if (family === "systemLarge") return { width: wide, height: tall };
  if (family === "systemExtraLarge") return { width: wide * 2 + 24, height: tall };
  return { width: small, height: small };
}

export function shownFamilies(listed: unknown, width: number): string[] {
  const all = (Array.isArray(listed) ? listed : HOME_FAMILIES).filter((f): f is string => typeof f === "string" && KNOWN.has(f));
  const fit = all.filter((f) => familySize(f, width).width <= width);
  return fit.length ? fit : ["systemSmall"];
}

function lift(nodes: ViewNode[], depth: number): { nodes: ViewNode[]; back: Mod | null } {
  let back: Mod | null = null;
  const out = nodes.map((n) => {
    if (back) return n;
    const at = n.mods?.findIndex((m) => m.m === "background" && m.widget) ?? -1;
    if (at >= 0) {
      back = n.mods![at];
      return { ...n, mods: n.mods!.filter((_m, i) => i !== at) };
    }
    if (depth <= 0 || !n.children?.length) return n;
    const inner = lift(n.children, depth - 1);
    back = inner.back;
    return back ? { ...n, children: inner.nodes } : n;
  });
  return { nodes: out, back };
}

export function widgetBox(nodes: ViewNode[], family: string, screen: number, bleed: boolean): ViewNode {
  const size = familySize(family, screen);
  const lock = family.startsWith("accessory");
  const round = family === "accessoryCircular" || family === "accessoryCorner";
  const { nodes: content, back } = lift(nodes, 4);
  const shape: ShapeSpec = round ? { shape: "circle" } : { shape: "roundedRect", radius: lock ? 12 : 24 };
  const mods: Mod[] = [];
  const pad = lock || bleed ? 0 : 16;
  if (pad) mods.push({ m: "padding", top: pad, leading: pad, bottom: pad, trailing: pad });
  mods.push({ m: "frame", width: size.width, height: size.height });
  if (lock) {
    mods.push({ m: "effect", kind: "grayscale", value: 1 }, { m: "foreground", color: { name: "white" } });
    if (round) mods.push({ m: "background", color: { name: "white", opacity: 0.16 } });
  } else mods.push(back ?? { m: "background", color: { name: "systemBackground" } });
  mods.push({ m: "clip", shape });
  if (!lock) mods.push({ m: "shadow", radius: 12, x: 0, y: 5, color: { name: "black", opacity: 0.16 } });
  return { id: "", type: "ZStack", props: {}, children: content, mods };
}

const WALLPAPER: ColorSpec[] = [
  { rgba: [0.369, 0.541, 0.839, 1], dark: [0.086, 0.133, 0.267, 1] },
  { rgba: [0.643, 0.561, 0.839, 1], dark: [0.204, 0.141, 0.306, 1] },
  { rgba: [0.925, 0.698, 0.643, 1], dark: [0.329, 0.18, 0.204, 1] },
];

export function widgetBoard(boxes: { box: ViewNode; name: string }[]): ViewNode {
  const label = (name: string): ViewNode => ({ id: "", type: "Text", props: { text: name }, mods: [{ m: "font", font: { size: 12, weight: "medium" } }, { m: "foreground", color: { name: "white" } }] });
  const items = boxes.map(({ box, name }): ViewNode => ({ id: "", type: "VStack", props: { alignment: "center", spacing: 7 }, children: name ? [box, label(name)] : [box] }));
  const stack: ViewNode = { id: "", type: "VStack", props: { alignment: "center", spacing: 24 }, children: items, mods: [{ m: "padding", top: 24, leading: 0, bottom: 24, trailing: 0 }, { m: "frame", maxWidth: "inf" }] };
  const back: ViewNode = { id: "", type: "Color", props: { color: { ...WALLPAPER[0], gradient: { kind: "linear", stops: WALLPAPER.map((color, i) => ({ color, at: i / 2 })), from: [0, 0], to: [1, 1] } } }, mods: [{ m: "ignoresSafeArea" }] };
  return { id: "", type: "ZStack", props: {}, children: [back, items.length > 1 ? { id: "", type: "ScrollView", props: { axis: "vertical" }, children: [stack] } : stack] };
}
