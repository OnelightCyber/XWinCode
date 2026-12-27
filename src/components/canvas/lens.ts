import { useLayoutEffect, type RefObject } from "react";

const SVG = "http://www.w3.org/2000/svg";
const MAX_LENSES = 48;
const cache = new Map<string, string>();
let holder: SVGSVGElement | null = null;
let count = 0;

function host(): SVGSVGElement {
  if (holder?.isConnected) return holder;
  cache.clear();
  holder = document.createElementNS(SVG, "svg");
  holder.setAttribute("aria-hidden", "true");
  holder.style.cssText = "position:absolute;width:0;height:0;overflow:hidden;pointer-events:none";
  document.body.append(holder);
  return holder;
}

function bend(w: number, h: number, radius: number, rim: number): string | null {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d");
  if (!g) return null;
  const image = g.createImageData(w, h);
  const r = Math.min(radius, w / 2, h / 2);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = x + 0.5 - w / 2;
      const py = y + 0.5 - h / 2;
      const qx = Math.abs(px) - (w / 2 - r);
      const qy = Math.abs(py) - (h / 2 - r);
      const ox = Math.max(qx, 0);
      const oy = Math.max(qy, 0);
      const corner = Math.hypot(ox, oy);
      const inside = r - corner - Math.min(Math.max(qx, qy), 0);
      let nx = 0;
      let ny = 0;
      if (corner > 0) {
        nx = (ox / corner) * Math.sign(px);
        ny = (oy / corner) * Math.sign(py);
      } else if (qx > qy) nx = Math.sign(px);
      else ny = Math.sign(py);
      const t = Math.max(0, Math.min(1, 1 - inside / rim));
      const force = 1 - Math.sqrt(1 - t * t);
      const i = (y * w + x) * 4;
      image.data[i] = Math.round(128 - nx * force * 127);
      image.data[i + 1] = Math.round(128 - ny * force * 127);
      image.data[i + 2] = 128;
      image.data[i + 3] = 255;
    }
  }
  g.putImageData(image, 0, 0);
  return canvas.toDataURL("image/png");
}

function lensFor(width: number, height: number, radius: number): string | null {
  const w = Math.round(width);
  const h = Math.round(height);
  if (w < 12 || h < 12 || w * h > 400000) return null;
  const key = `${w}x${h}x${Math.round(radius)}`;
  const root = host();
  const hit = cache.get(key);
  if (hit) return hit;
  const rim = Math.min(18, Math.min(w, h) * 0.32);
  const map = bend(w, h, radius, rim);
  if (!map) return null;
  if (cache.size >= MAX_LENSES) {
    cache.clear();
    root.replaceChildren();
  }
  const id = `pv-lens-${++count}`;
  const make = (name: string, attrs: Record<string, string | number>) => {
    const el = document.createElementNS(SVG, name);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    return el;
  };
  const filter = make("filter", { id, x: 0, y: 0, width: w, height: h, filterUnits: "userSpaceOnUse", primitiveUnits: "userSpaceOnUse", "color-interpolation-filters": "sRGB" });
  filter.append(
    make("feImage", { href: map, x: 0, y: 0, width: w, height: h, result: "map", preserveAspectRatio: "none" }),
    make("feDisplacementMap", { in: "SourceGraphic", in2: "map", scale: Math.round(rim * 2.6), xChannelSelector: "R", yChannelSelector: "G" }),
  );
  root.append(filter);
  cache.set(key, id);
  return id;
}

export function useLens(ref: RefObject<HTMLElement | null>, clear = false) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const apply = () => {
      const radius = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
      const id = lensFor(el.offsetWidth, el.offsetHeight, radius);
      el.style.setProperty("--pv-lens", id ? `url(#${id})` : "blur(0px)");
    };
    apply();
    const watch = new ResizeObserver(apply);
    watch.observe(el);
    return () => watch.disconnect();
  }, [ref, clear]);
}
