import { readFileSync } from "node:fs";
import { join } from "node:path";
import { site } from "@/lib/site";

export type Kind = "Added" | "Changed" | "Fixed" | "Security";
export type Group = { kind: Kind; area: string; items: string[] };
export type ChangelogEntry = { version: string; date: string | null; groups: Group[]; counts: Record<Kind, number> };

const source = () => readFileSync(join(process.cwd(), "..", "CHANGELOG.md"), "utf8");

function parse(text: string): ChangelogEntry[] {
  const entries: ChangelogEntry[] = [];
  let kind: Kind = "Added";
  let group: Group | null = null;
  for (const line of text.split(/\r?\n/)) {
    const release = /^## \[(.+?)\](?: - (\d{4}-\d{2}-\d{2}))?/.exec(line);
    if (release) {
      entries.push({ version: release[1], date: release[2] ?? null, groups: [], counts: { Added: 0, Changed: 0, Fixed: 0, Security: 0 } });
      group = null;
      continue;
    }
    const entry = entries.at(-1);
    if (!entry) continue;
    if (line.startsWith("### ")) {
      kind = line.slice(4).trim() as Kind;
      group = null;
    } else if (line.startsWith("#### ")) {
      group = { kind, area: line.slice(5).trim(), items: [] };
      entry.groups.push(group);
    } else if (line.startsWith("- ")) {
      if (!group) {
        group = { kind, area: kind, items: [] };
        entry.groups.push(group);
      }
      group.items.push(line.slice(2).trim().replaceAll("\\\\", "\\"));
      entry.counts[kind] += 1;
    }
  }
  const kept = entries.filter((entry) => entry.groups.length > 0);
  const last = kept.find((entry) => entry.date)?.version.split(".").map(Number);
  return kept.map((entry) => (entry.date || !last ? entry : { ...entry, version: `${last[0]}.${last[1] + 1}.0` }));
}

let cache: ChangelogEntry[] | null = null;
export const getChangelog = () => (cache ??= parse(source()));

export const anchor = (version: string) => `v${version.replaceAll(".", "-")}`;
export const releasePage = (version: string) => `${site.releases}/tag/v${version}`;
export const formatDate = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
