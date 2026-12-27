export const CHAPTERS = ["write", "tap", "watch", "ai", "run", "debug"] as const;
export type Chapter = (typeof CHAPTERS)[number];
export const LAST = CHAPTERS.length - 1;
export const WORLD = { width: 1440, height: 843 };

export const SCROLL = { intro: 0.85, rest: 0.4, chapter: 0.85, exit: 0.9 } as const;
export const MAX_RATE = 2.2;

const MOVING = 0.7;

export type Camera = { x: number; y: number; zoom: number };

const CAMERA: Record<Chapter, Camera> = {
  write: { x: 720, y: 421.5, zoom: 1 },
  tap: { x: 914, y: 500, zoom: 1.4 },
  watch: { x: 914, y: 455, zoom: 1.4 },
  ai: { x: 914, y: 402, zoom: 1.4 },
  run: { x: 852, y: 505, zoom: 1.25 },
  debug: { x: 838, y: 518, zoom: 1.3 },
};

const CAMERA_COMPACT: Record<Chapter, Camera> = {
  write: { x: 1165, y: 421.5, zoom: 1 },
  tap: { x: 1200, y: 476, zoom: 1.15 },
  watch: { x: 1200, y: 455, zoom: 1.15 },
  ai: { x: 1165, y: 421.5, zoom: 1 },
  run: { x: 562, y: 421.5, zoom: 1 },
  debug: { x: 562, y: 421.5, zoom: 1 },
};

const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value));
const ease = (t: number) => t * t * (3 - 2 * t);

export function clockAt(screens: number) {
  const run = screens - SCROLL.intro - SCROLL.rest;
  if (run <= 0) return 0;
  const index = Math.floor(run / SCROLL.chapter);
  const within = (run - index * SCROLL.chapter) / SCROLL.chapter;
  return Math.min(LAST, index + clamp(within / MOVING));
}

export function restAt(chapter: number) {
  if (chapter <= 0) return SCROLL.intro + SCROLL.rest * 0.5;
  return SCROLL.intro + SCROLL.rest + (chapter - 1) * SCROLL.chapter + SCROLL.chapter * (MOVING + 0.1);
}

export const SCENE_SCREENS = SCROLL.intro + SCROLL.rest + LAST * SCROLL.chapter + SCROLL.exit + 1;

export function cameraAt(p: number, compact: boolean): Camera {
  const table = compact ? CAMERA_COMPACT : CAMERA;
  const from = Math.min(LAST, Math.floor(p));
  const to = Math.min(LAST, from + 1);
  const t = ease(clamp((p - from - 0.05) / 0.8));
  const a = table[CHAPTERS[from]];
  const b = table[CHAPTERS[to]];
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, zoom: a.zoom + (b.zoom - a.zoom) * t };
}

export function pointerAt(p: number) {
  const t = ease(clamp((p - 0.35) / 0.5));
  const shown = clamp((p - 0.3) / 0.15) * (1 - clamp((p - 1.15) / 0.15));
  const press = clamp((p - 0.86) / 0.06) * (1 - clamp((p - 0.95) / 0.05));
  return { x: 1030 + (1204 - 1030) * t, y: 470 + (656 - 470) * t, shown, press };
}

export function flagsAt(p: number) {
  return {
    layer: p < 0.93 ? 0 : p < 1.4 ? 1 : p < 2.4 ? 2 : p < 3.4 ? 3 : p < 4.4 ? 4 : 5,
    chapter: Math.min(LAST, Math.floor(p + 0.6)),
  };
}

export type Flags = ReturnType<typeof flagsAt>;
export const sameFlags = (a: Flags, b: Flags) => a.layer === b.layer && a.chapter === b.chapter;
