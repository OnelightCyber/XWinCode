import { mapModViews, modViews, type Mod, type ViewNode } from "./types";

export type StringTables = Record<string, Record<string, string>>;

const SPEC = /%(?:(\d+)\$)?[-+ 0#']*\d*(?:\.\d+)?(?:hh|h|ll|l|q|z|t|j|L)?[@dDiuUxXoOfFeEgGcCsSpaA]/g;

function unescapeStrings(s: string): string {
  return s.replace(/\\(U[0-9a-fA-F]{4}|u[0-9a-fA-F]{4}|.)/g, (_, c: string) => {
    if (c.length === 5) return String.fromCharCode(parseInt(c.slice(1), 16));
    return c === "n" ? "\n" : c === "t" ? "\t" : c === "r" ? "\r" : c;
  });
}

export function parseStringsFile(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  const clean = text.replace(/^\uFEFF/, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const re = /"((?:[^"\\]|\\.)*)"\s*=\s*"((?:[^"\\]|\\.)*)"\s*;/g;
  for (let m = re.exec(clean); m; m = re.exec(clean)) out[unescapeStrings(m[1])] = unescapeStrings(m[2]);
  return out;
}

type Unit = { stringUnit?: { value?: string }; variations?: Record<string, Record<string, Unit>> };

function unitValue(u: Unit | undefined, depth = 0): string | undefined {
  if (!u || depth > 3) return undefined;
  if (typeof u.stringUnit?.value === "string") return u.stringUnit.value;
  for (const group of Object.values(u.variations ?? {})) {
    const pick = group.other ?? group.many ?? Object.values(group)[0];
    const v = unitValue(pick, depth + 1);
    if (v !== undefined) return v;
  }
  return undefined;
}

export function parseXcstrings(text: string): { source: string; tables: StringTables } {
  const tables: StringTables = {};
  let json: { sourceLanguage?: string; strings?: Record<string, { localizations?: Record<string, Unit> }> };
  try {
    json = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    return { source: "en", tables };
  }
  for (const [key, entry] of Object.entries(json.strings ?? {})) {
    for (const [lang, unit] of Object.entries(entry?.localizations ?? {})) {
      const v = unitValue(unit);
      if (v === undefined) continue;
      (tables[lang] ??= {})[key] = v;
    }
  }
  return { source: json.sourceLanguage ?? "en", tables };
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function translator(table: Record<string, string> | undefined): ((s: string) => string) | null {
  if (!table || !Object.keys(table).length) return null;
  const exact = new Map<string, string>();
  const patterns: { re: RegExp; value: string }[] = [];
  for (const [key, value] of Object.entries(table)) {
    const plain = key.replace(/%%/g, "%");
    SPEC.lastIndex = 0;
    if (!SPEC.test(key)) {
      exact.set(plain, value.replace(/%%/g, "%"));
      continue;
    }
    if (patterns.length >= 600) continue;
    const parts = key.split(/%%/).map((chunk) => chunk.split(SPEC).filter((_, i) => i % 2 === 0).map(escapeRe).join("(.+?)"));
    patterns.push({ re: new RegExp(`^${parts.join("%")}$`, "s"), value });
  }
  return (s: string) => {
    const hit = exact.get(s);
    if (hit !== undefined) return hit;
    for (const p of patterns) {
      const m = p.re.exec(s);
      if (!m) continue;
      const args = m.slice(1);
      let next = 0;
      return p.value.replace(/%%|%(?:(\d+)\$)?[-+ 0#']*\d*(?:\.\d+)?(?:hh|h|ll|l|q|z|t|j|L)?[@dDiuUxXoOfFeEgGcCsSpaA]/g, (spec, pos?: string) => {
        if (spec === "%%") return "%";
        const i = pos ? Number(pos) - 1 : next++;
        return args[i] ?? "";
      });
    }
    return s;
  };
}

const KEYS = ["title", "placeholder", "prompt", "header", "footer", "low", "high"];

function mapList(list: ViewNode[] | undefined, tr: (s: string) => string): ViewNode[] | undefined {
  if (!list) return list;
  let changed = false;
  const out = list.map((n) => {
    const m = localizeTree(n, tr);
    if (m !== n) changed = true;
    return m;
  });
  return changed ? out : list;
}

function localizeMod(m: Mod, tr: (s: string) => string): Mod {
  let next = m;
  if (modViews(m).some(([, views]) => mapList(views, tr) !== views)) next = mapModViews(m, (n) => localizeTree(n, tr));
  if (next.m === "navTitle") {
    const title = tr(next.title);
    if (title !== next.title) next = { ...next, title };
  } else if (next.m === "badge") {
    const text = tr(next.text);
    if (text !== next.text) next = { ...next, text };
  } else if (next.m === "search") {
    const prompt = tr(next.prompt);
    if (prompt !== next.prompt) next = { ...next, prompt };
  } else if (next.m === "present" && next.title) {
    const title = tr(next.title);
    if (title !== next.title) next = { ...next, title };
  }
  return next;
}

export function localizeTree(node: ViewNode, tr: (s: string) => string): ViewNode {
  let props = node.props;
  const set = (k: string) => {
    const v = props[k];
    if (typeof v !== "string" || !v) return;
    const t = tr(v);
    if (t === v) return;
    if (props === node.props) props = { ...props };
    props[k] = t;
  };
  if (node.type === "Text") set("text");
  for (const k of KEYS) set(k);
  const children = mapList(node.children, tr);
  const label = mapList(node.label, tr);
  let mods = node.mods;
  if (mods) {
    const next = mods.map((m) => localizeMod(m, tr));
    if (next.some((m, i) => m !== mods![i])) mods = next;
  }
  if (props === node.props && children === node.children && label === node.label && mods === node.mods) return node;
  return { ...node, props, children, label, mods };
}
