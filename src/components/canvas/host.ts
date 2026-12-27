import { api, errorMessage, on } from "../../lib/ipc";
import { throughNetwork } from "../../lib/network";
import type { PreviewHost } from "../../lib/preview/tasks";
import { photoData } from "./photos";
import type { NativeApi } from "./PreviewNative";
import { measureRatio } from "./ratios";

export interface Picture {
  url: string;
  scale: number;
  png?: string;
  template?: boolean;
}

const MAX_SIDE = 1600;
const KEEP_BELOW = 600_000;

function mimeOf(base64: string, declared: string): string {
  if (/^image\//i.test(declared)) return declared.split(";")[0].trim();
  if (base64.startsWith("iVBOR")) return "image/png";
  if (base64.startsWith("/9j/")) return "image/jpeg";
  if (base64.startsWith("R0lGOD")) return "image/gif";
  if (base64.startsWith("UklGR")) return "image/webp";
  return "image/svg+xml";
}

export function decodePicture(url: string): Promise<Picture | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onerror = () => resolve(null);
    img.onload = () => {
      const { naturalWidth: w, naturalHeight: h } = img;
      const k = Math.min(1, MAX_SIDE / Math.max(w, h, 1));
      if (!url.startsWith("data:image/svg") && k === 1 && url.length <= KEEP_BELOW) return resolve({ url, scale: 1 });
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round((w || 300) * k));
      canvas.height = Math.max(1, Math.round((h || 300) * k));
      const ctx = canvas.getContext("2d");
      if (!ctx) return resolve({ url, scale: 1 });
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const opaque = /^data:image\/jpe?g/.test(url);
      const small = canvas.toDataURL(opaque ? "image/jpeg" : "image/png", 0.86);
      if (url.startsWith("data:image/svg")) return resolve({ url, scale: 1, png: small });
      resolve({ url: small, scale: k });
    };
    img.src = url;
  });
}

function whenVisible(run: () => void): () => void {
  if (!document.hidden) {
    run();
    return () => undefined;
  }
  const check = () => {
    if (document.hidden) return;
    document.removeEventListener("visibilitychange", check);
    run();
  };
  document.addEventListener("visibilitychange", check);
  return () => document.removeEventListener("visibilitychange", check);
}

const tiles = new Map<string, Promise<string | null>>();
const MAX_TILES = 500;

function tile(z: number, x: number, y: number): Promise<string | null> {
  const key = `${z}/${x}/${y}`;
  const hit = tiles.get(key);
  if (hit) {
    tiles.delete(key);
    tiles.set(key, hit);
    return hit;
  }
  const made = api.canvasTile(z, x, y).then(
    (bytes) => URL.createObjectURL(new Blob([bytes], { type: "image/png" })),
    () => {
      window.setTimeout(() => tiles.delete(key), 5000);
      return null;
    },
  );
  tiles.set(key, made);
  if (tiles.size > MAX_TILES) {
    const [oldest, gone] = tiles.entries().next().value!;
    tiles.delete(oldest);
    void gone.then((url) => url && URL.revokeObjectURL(url));
  }
  return made;
}

export function nativeApi(root: string): NativeApi {
  const quiet = () => undefined;
  return {
    tile,
    media: (url) => api.canvasMedia(root, url).catch(() => null),
    web: {
      async open(request, onFrame) {
        let id = 0;
        const early: { id: number; data: string }[] = [];
        const off = await on<{ id: number; data: string }>("canvas://web", (frame) => {
          if (!id) early.push(frame);
          else if (frame.id === id) onFrame(frame.data);
        });
        try {
          id = await api.canvasWebOpen(root, request);
        } catch (e) {
          off();
          throw e;
        }
        const last = early.filter((f) => f.id === id).pop();
        if (last) onFrame(last.data);
        return {
          id,
          close: () => {
            off();
            void api.canvasWebClose(id).catch(quiet);
          },
        };
      },
      load: (id, url, html) => api.canvasWebLoad(id, url, html).catch(quiet),
      size: (id, width, height) => api.canvasWebSize(id, width, height).catch(quiet),
      input: (id, value) => api.canvasWebInput(id, value).catch(quiet),
    },
  };
}

export function canvasHost(root: string, keep: (name: string, picture: Picture) => void): PreviewHost {
  const host: PreviewHost = {
    later(ms, run) {
      let undo: () => void = () => undefined;
      const timer = window.setTimeout(() => {
        undo = whenVisible(run);
      }, ms);
      return () => {
        window.clearTimeout(timer);
        undo();
      };
    },
    load: (request) => throughNetwork(request, (r) => api.canvasFetch(root, r).catch((e: unknown) => ({ error: errorMessage(e) }))),
    file: (name) => api.canvasResource(root, name),
    async picture(url) {
      let data = photoData(url) ?? url;
      if (url.startsWith("bundle:")) {
        const body = await host.file(url.slice(7));
        if (body === null) return false;
        data = `data:${mimeOf(body, "")};base64,${body}`;
      } else if (/^https?:/i.test(url)) {
        const reply = await host.load({ url, method: "GET", headers: {}, body: null, timeout: 30 });
        if ("error" in reply || reply.status >= 400) return false;
        const type = Object.entries(reply.headers).find(([k]) => k.toLowerCase() === "content-type")?.[1] ?? "";
        data = `data:${mimeOf(reply.body, type)};base64,${reply.body}`;
      }
      const picture = await decodePicture(data);
      if (!picture) return false;
      await measureRatio(`remote:${url}`, picture.url);
      keep(`remote:${url}`, picture);
      return true;
    },
  };
  return host;
}
