import type { Mod, ViewNode } from "../../lib/preview/types";

const pictures = new Map<string, number>();
const SQUARES = new Set(["Rectangle", "RoundedRectangle", "UnevenRoundedRectangle", "Circle", "Capsule", "Ellipse", "Color"]);

export function learnRatio(name: string, width: number, height: number) {
  if (width > 0 && height > 0) pictures.set(name, width / height);
}

export function measureRatio(name: string, url: string): Promise<void> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      learnRatio(name, img.naturalWidth, img.naturalHeight);
      resolve();
    };
    img.onerror = () => resolve();
    img.src = url;
  });
}

export function ratioOf(n: ViewNode, m: Extract<Mod, { m: "aspect" }>): number | undefined {
  if (m.ratio !== undefined) return m.ratio > 0 ? m.ratio : undefined;
  if (n.type !== "Image") return SQUARES.has(n.type) ? 1 : undefined;
  if (m.mode === "fill" || !n.mods?.some((x) => x.m === "resizable")) return undefined;
  if (n.props.system) return 1;
  return pictures.get(String(n.props.name ?? ""));
}
