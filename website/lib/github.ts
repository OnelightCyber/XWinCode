import { site } from "@/lib/site";

export type Release = { version: string | null; url: string; size: string | null };

const api = `https://api.github.com/repos${new URL(site.repo).pathname}`;

async function read(path: string): Promise<unknown> {
  const token = process.env.GITHUB_TOKEN;
  try {
    const response = await fetch(`${api}${path}`, {
      headers: { Accept: "application/vnd.github+json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(8000),
    });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

let stars: Promise<number> | null = null;
let release: Promise<Release> | null = null;

export function getStars(): Promise<number> {
  stars ??= read("").then((data) => (data as { stargazers_count?: number } | null)?.stargazers_count ?? 0);
  return stars;
}

export function getRelease(): Promise<Release> {
  release ??= read("/releases/latest").then((data) => {
    const latest = data as { tag_name?: string; assets?: { name: string; size: number; browser_download_url: string }[] } | null;
    const setup = latest?.assets?.find((asset) => asset.name.endsWith("-setup.exe"));
    return {
      version: latest?.tag_name?.replace(/^v/, "") ?? null,
      url: setup?.browser_download_url ?? site.latest,
      size: setup ? `${Math.round(setup.size / 1e6)} MB` : null,
    };
  });
  return release;
}

export function isOut(release: Release, version: string) {
  if (!release.version) return true;
  const [a, b] = [release.version, version].map((text) => text.split(".").map(Number));
  for (let index = 0; index < 3; index += 1) if (a[index] !== b[index]) return a[index] > b[index];
  return true;
}

export function formatStars(count: number) {
  if (count < 1000) return String(count);
  const thousands = count / 1000;
  return `${thousands < 10 ? thousands.toFixed(1).replace(".0", "") : Math.round(thousands)}k`;
}
