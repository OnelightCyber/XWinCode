const SCENES: [string, string, string, string, string][] = [
  ["#0f2c59", "#f8a04b", "#ffe3a8", "#2b2350", "#140f2b"],
  ["#8ec9f0", "#e6f5fd", "#fff6cf", "#5b9a6b", "#2f6b48"],
  ["#30205c", "#d96a8f", "#ffd2c2", "#4d2f63", "#22163b"],
  ["#4aa3c7", "#c4ebee", "#ffffff", "#e8cf9a", "#d2ac68"],
  ["#1b2430", "#50637b", "#e9eef5", "#33404f", "#161d26"],
  ["#f2b36b", "#fbe3b4", "#fff9e6", "#c4703d", "#7c3a22"],
  ["#5d8fd6", "#bcd6f6", "#fffbe0", "#f0f5fb", "#b8cbe2"],
  ["#123c38", "#6fb59a", "#eaf6d7", "#1f5a4c", "#0d2d2a"],
  ["#d8b4e2", "#fbe6ee", "#fff5e0", "#a07bbd", "#5f4a86"],
];

function ridge(seed: number, base: number, swing: number): string {
  let d = `M0 600 L0 ${base}`;
  for (let i = 1; i <= 8; i++) {
    const y = base + Math.sin(seed * 1.7 + i * 1.3) * swing + Math.cos(seed + i * 2.9) * swing * 0.45;
    const x = i * 100;
    d += ` Q${x - 50} ${(y - swing * 0.5).toFixed(0)} ${x} ${y.toFixed(0)}`;
  }
  return `${d} L800 600 Z`;
}

function scene(i: number): string {
  const [top, low, sun, far, near] = SCENES[i];
  const x = 160 + ((i * 173) % 480);
  const y = 170 + ((i * 97) % 120);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset=".75" stop-color="${low}"/></linearGradient><radialGradient id="g"><stop offset="0" stop-color="${sun}"/><stop offset="1" stop-color="${sun}" stop-opacity="0"/></radialGradient></defs><rect width="800" height="600" fill="url(#s)"/><circle cx="${x}" cy="${y}" r="190" fill="url(#g)" opacity=".55"/><circle cx="${x}" cy="${y}" r="44" fill="${sun}"/><path d="${ridge(i + 1, 390, 54)}" fill="${far}" opacity=".8"/><path d="${ridge(i + 5, 475, 38)}" fill="${near}"/></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export interface Photo {
  src: string;
  url: string;
}

const samples: Photo[] = SCENES.map((_, i) => ({ src: `sample:${i + 1}`, url: scene(i) }));
const locals = new Map<string, string>();

export function photoLibrary(): Photo[] {
  return [...[...locals].map(([src, url]) => ({ src, url })).reverse(), ...samples];
}

export function photoData(src: string): string | null {
  return locals.get(src) ?? samples.find((s) => s.src === src)?.url ?? null;
}

const readFile = (file: File) =>
  new Promise<string | null>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : null);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });

export async function addPhotos(files: File[]): Promise<string[]> {
  const added: string[] = [];
  for (const file of files.filter((f) => f.type.startsWith("image/") && f.size <= 40 * 1024 * 1024).slice(0, 30)) {
    const url = await readFile(file);
    if (!url) continue;
    const src = `local:${file.name}:${file.size}:${file.lastModified}`;
    locals.set(src, url);
    added.push(src);
  }
  return added;
}
