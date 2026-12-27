import { t } from "../i18n";
import { api } from "./ipc";
import { basename, extname } from "./paths";
import { sfGlyph } from "./preview/sf";
import { useStore } from "./store";
import type { AssetCatalog, NewPicture, Shade } from "./types";

export const PICTURES = ["png", "jpg", "jpeg", "webp", "gif", "bmp", "svg"];
const LARGEST = 3072;

export const hexOf = (c: Shade) => `#${[c[0], c[1], c[2]].map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, "0")).join("")}`;

export function shadeOf(hex: string, alpha: number): Shade | null {
  const raw = hex.trim().replace(/^#/, "");
  const full = raw.length === 3 ? [...raw].map((c) => c + c).join("") : raw;
  if (!/^[0-9a-f]{6}$/i.test(full)) return null;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255).concat(alpha) as Shade;
}

export const cssShade = (c: Shade) => `rgb(${Math.round(c[0] * 255)} ${Math.round(c[1] * 255)} ${Math.round(c[2] * 255)} / ${c[3]})`;

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(t("err.imageInvalid")));
    img.src = src;
  });
}

function surface(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  return { canvas, ctx };
}

function resized(img: HTMLImageElement, width: number, height: number, jpeg: boolean): string {
  const { canvas, ctx } = surface(Math.max(1, Math.round(width)), Math.max(1, Math.round(height)));
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return jpeg ? canvas.toDataURL("image/jpeg", 0.92) : canvas.toDataURL("image/png");
}

export async function everyScale(dataUrl: string): Promise<NewPicture[]> {
  const img = await loadImage(dataUrl);
  const vector = dataUrl.startsWith("data:image/svg");
  const jpeg = dataUrl.startsWith("data:image/jpeg");
  const natural = { w: img.naturalWidth || 120, h: img.naturalHeight || 120 };
  const fit = Math.min(1, LARGEST / Math.max(natural.w, natural.h));
  const point = vector ? 1 : fit / 3;
  return [1, 2, 3].map((scale) => ({ scale, data: resized(img, natural.w * point * scale, natural.h * point * scale, jpeg) }));
}

export async function oneScale(dataUrl: string, scale: number): Promise<NewPicture> {
  if (/^data:image\/(png|jpeg)/.test(dataUrl)) return { scale, data: dataUrl };
  const img = await loadImage(dataUrl);
  const by = dataUrl.startsWith("data:image/svg") ? scale : 1;
  return { scale, data: resized(img, (img.naturalWidth || 120) * by, (img.naturalHeight || 120) * by, false) };
}

export function freeName(wanted: string, taken: string[]): string {
  const used = new Set(taken.map((n) => n.toLowerCase()));
  if (!used.has(wanted.toLowerCase())) return wanted;
  let n = 2;
  while (used.has(`${wanted}${n}`.toLowerCase())) n++;
  return `${wanted}${n}`;
}

export async function addPictures(root: string, catalog: AssetCatalog, paths: string[]): Promise<string[]> {
  const groups = new Map<string, { path: string; scale: number | null }[]>();
  for (const path of paths) {
    if (!PICTURES.includes(extname(path))) continue;
    const bare = basename(path).replace(/\.[^.]+$/, "");
    const mark = /^(.+)@([123])x$/i.exec(bare);
    const name = (mark?.[1] ?? bare).replace(/[<>:"|?*%]/g, "").trim() || "Image";
    groups.set(name, [...(groups.get(name) ?? []), { path, scale: mark ? Number(mark[2]) : null }]);
  }
  const taken = catalog.images.map((i) => i.name);
  const made: string[] = [];
  for (const [wanted, files] of groups) {
    const name = freeName(wanted, taken);
    taken.push(name);
    const marked = files.some((f) => f.scale);
    const pictures: NewPicture[] = [];
    if (marked) for (const f of files) pictures.push(await oneScale(await api.readImageDataUrl(f.path), f.scale ?? 1));
    else pictures.push(...(await everyScale(await api.readImageDataUrl(files[0].path))));
    const set = `${catalog.path}\\${name}.imageset`;
    await api.assetImage(root, set, false, pictures, true);
    made.push(set);
  }
  return made;
}

export function assetsChanged() {
  useStore.setState((s) => ({ assetsTick: s.assetsTick + 1 }));
  void useStore.getState().refreshTree();
}

export async function openAssets() {
  const st = useStore.getState();
  if (!st.project) return;
  const root = st.project.root;
  const found = await api.assetCatalogs(root).catch(() => []);
  const own = found.find((c) => !/\\Packages\\/i.test(c.path.slice(root.length))) ?? found[0];
  const path = own?.path ?? (await api.assetCreate(root));
  if (!own) await st.refreshTree();
  await st.openFile(path);
}

export interface IconDesign {
  kind: "symbol" | "text";
  symbol: string;
  text: string;
  ink: string;
  from: string;
  to: string;
  size: number;
}

export async function drawIcon(canvas: HTMLCanvasElement, design: IconDesign, side: number) {
  const glyph = design.kind === "symbol" ? sfGlyph(design.symbol)?.glyph : null;
  const letters = `"Inter Variable", "Segoe UI Variable Display", "Segoe UI", sans-serif`;
  if (glyph) await document.fonts.load(`56px "XWinCode Symbols"`, glyph.char).catch(() => undefined);
  else await document.fonts.load(`600 56px "Inter Variable"`, design.text).catch(() => undefined);
  canvas.width = side;
  canvas.height = side;
  const ctx = canvas.getContext("2d")!;
  const fill = ctx.createLinearGradient(0, 0, 0, side);
  fill.addColorStop(0, design.from);
  fill.addColorStop(1, design.to);
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, side, side);
  ctx.fillStyle = design.ink;
  const room = side * design.size;
  if (glyph) {
    const [x0, y0, x1, y1] = glyph.box;
    const k = room / Math.max(x1 - x0, y1 - y0, 1);
    ctx.font = `${56 * k}px "XWinCode Symbols"`;
    ctx.fillText(glyph.char, side / 2 - ((x0 + x1) / 2) * k, side / 2 + (56 - (y0 + y1) / 2) * k);
    return;
  }
  const text = design.text.trim();
  if (!text) return;
  ctx.font = `600 100px ${letters}`;
  const probe = ctx.measureText(text);
  const w = probe.actualBoundingBoxLeft + probe.actualBoundingBoxRight;
  const h = probe.actualBoundingBoxAscent + probe.actualBoundingBoxDescent;
  const k = room / Math.max(w, h, 1);
  ctx.font = `600 ${100 * k}px ${letters}`;
  ctx.fillText(text, side / 2 - (w / 2 - probe.actualBoundingBoxLeft) * k, side / 2 + (h / 2 - probe.actualBoundingBoxDescent) * k);
}

export async function squareIcon(dataUrl: string): Promise<string> {
  const img = await loadImage(dataUrl);
  const { canvas, ctx } = surface(1024, 1024);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, 1024, 1024);
  const w = img.naturalWidth || 1024;
  const h = img.naturalHeight || 1024;
  const side = Math.min(w, h);
  ctx.drawImage(img, (w - side) / 2, (h - side) / 2, side, side, 0, 0, 1024, 1024);
  return canvas.toDataURL("image/png").replace(/^data:image\/png;base64,/, "");
}
