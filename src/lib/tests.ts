import { create } from "zustand";
import { api, on } from "./ipc";
import { getDoc } from "./models";
import { relative } from "./paths";
import { useStore } from "./store";

export type TestKind = "xctest" | "testing";
export type TestState = "idle" | "running" | "passed" | "failed" | "skipped";

export interface TestCase {
  id: string;
  name: string;
  label: string;
  suite: string | null;
  module: string;
  path: string;
  line: number;
  kind: TestKind;
}

export interface TestResult {
  state: TestState;
  message?: string;
  seconds?: number;
}

interface TestsState {
  cases: TestCase[] | null;
  results: Record<string, TestResult>;
  running: boolean;
}

export const useTests = create<TestsState>(() => ({ cases: null, results: {}, running: false }));

const set = useTests.setState;
const get = useTests.getState;

const MAX_FILES = 300;

function mask(src: string): string {
  const out = src.split("");
  let i = 0;
  const blank = (from: number, to: number) => {
    for (let k = from; k < to && k < out.length; k++) if (out[k] !== "\n") out[k] = " ";
  };
  while (i < src.length) {
    if (src.startsWith("//", i)) {
      const end = src.indexOf("\n", i);
      const stop = end < 0 ? src.length : end;
      blank(i, stop);
      i = stop;
    } else if (src.startsWith("/*", i)) {
      let depth = 0;
      const start = i;
      while (i < src.length) {
        if (src.startsWith("/*", i)) {
          depth++;
          i += 2;
        } else if (src.startsWith("*/", i)) {
          depth--;
          i += 2;
          if (depth === 0) break;
        } else i++;
      }
      blank(start, i);
    } else if (src[i] === '"') {
      const close = src.startsWith('"""', i) ? '"""' : '"';
      const start = i + close.length;
      i = start;
      while (i < src.length && !src.startsWith(close, i)) {
        if (src[i] === "\\") i++;
        else if (close === '"' && src[i] === "\n") break;
        i++;
      }
      blank(start, i);
      i += close.length;
    } else i++;
  }
  return out.join("");
}

function moduleOf(root: string, path: string): string {
  const parts = relative(root, path).split(/[\\/]/);
  const at = parts.findIndex((p) => p.toLowerCase() === "tests");
  return at >= 0 && parts.length > at + 2 ? parts[at + 1] : "Tests";
}

export function parseTests(text: string, path: string, module: string): TestCase[] {
  const code = mask(text);
  const lineStarts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === "\n") lineStarts.push(i + 1);
  const lineOf = (index: number) => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lineStarts[mid] <= index) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
  const token =
    /\b(?:class|struct|enum|actor|extension)\s+([A-Za-z_][\w.]*)([^{};]*)\{|@Test\b([^{}]*?)\bfunc\s+([A-Za-z_]\w*)\s*\(|\bfunc\s+(test\w*)\s*\(\s*\)|[{}]/g;
  const xctestTypes = new Set<string>();
  const scopes: { name: string; depth: number; xctest: boolean }[] = [];
  const out: TestCase[] = [];
  let depth = 0;
  for (let m = token.exec(code); m; m = token.exec(code)) {
    if (m[1]) {
      const name = m[1].split(".").pop()!;
      const xctest = /:\s*[^{]*\bXCTestCase\b/.test(m[2]) || xctestTypes.has(name);
      if (xctest) xctestTypes.add(name);
      scopes.push({ name, depth, xctest });
      depth++;
      continue;
    }
    if (m[0] === "{") {
      depth++;
      continue;
    }
    if (m[0] === "}") {
      depth--;
      while (scopes.length && scopes[scopes.length - 1].depth >= depth) scopes.pop();
      continue;
    }
    const scope = scopes[scopes.length - 1];
    const suite = scope && scope.depth === depth - 1 ? scopes.map((s) => s.name).join(".") : null;
    if (m[4]) {
      const raw = text.slice(m.index, m.index + m[0].length);
      const display = /@Test\s*\(\s*"((?:[^"\\]|\\.)*)"/.exec(raw)?.[1];
      const name = m[4];
      out.push({ id: `${module}.${suite ? `${suite}/` : ""}${name}()`, name, label: display ?? name, suite, module, path, line: lineOf(m.index), kind: "testing" });
    } else if (m[5] && scope?.xctest && suite) {
      out.push({ id: `${module}.${suite}/${m[5]}`, name: m[5], label: m[5], suite, module, path, line: lineOf(m.index), kind: "xctest" });
    }
  }
  return out;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export type TestScope = { kind: "all" } | { kind: "module"; module: string } | { kind: "suite"; module: string; suite: string } | { kind: "test"; test: TestCase };

function filterFor(scope: TestScope): string | undefined {
  switch (scope.kind) {
    case "all":
      return undefined;
    case "module":
      return `^${esc(scope.module)}\\.`;
    case "suite":
      return `^${esc(scope.module)}\\.${esc(scope.suite)}/`;
    case "test": {
      const c = scope.test;
      const head = `^${esc(c.module)}\\.${c.suite ? `${esc(c.suite)}/` : ""}${esc(c.name)}`;
      return c.kind === "xctest" ? `${head}$` : `${head}\\(`;
    }
  }
}

function inScope(c: TestCase, scope: TestScope): boolean {
  switch (scope.kind) {
    case "all":
      return true;
    case "module":
      return c.module === scope.module;
    case "suite":
      return c.module === scope.module && (c.suite === scope.suite || !!c.suite?.startsWith(`${scope.suite}.`));
    case "test":
      return c.id === scope.test.id;
  }
}

export async function runTests(scope: TestScope) {
  const store = useStore.getState();
  if (!store.project || get().running || store.task?.status === "running") return;
  const cases = get().cases ?? [];
  const results = { ...get().results };
  for (const c of cases) if (inScope(c, scope)) results[c.id] = { state: "running" };
  set({ results, running: true });
  await store.build("test", filterFor(scope));
  if (useStore.getState().task?.status !== "running") finish();
}

function finish() {
  const results = { ...get().results };
  for (const [id, r] of Object.entries(results)) if (r.state === "running") results[id] = { state: "idle" };
  set({ results, running: false });
}

function mark(match: (c: TestCase) => boolean, result: Partial<TestResult> & { state?: TestState }) {
  const cases = get().cases;
  if (!cases) return;
  let changed = false;
  const results = { ...get().results };
  for (const c of cases) {
    if (!match(c)) continue;
    const prev = results[c.id] ?? { state: "idle" };
    results[c.id] = { ...prev, ...result, message: result.message ?? (result.state === "running" ? undefined : prev.message) };
    changed = true;
  }
  if (changed) set({ results });
}

const XCTEST = /Test Case '(?:-\[)?(?:\w+\.)?(\w+)[. ](\w+)\]?' (started|passed|failed|skipped)(?: \((\d+(?:\.\d+)?) seconds\))?/;
const XCTEST_ERROR = /: error: (?:-\[)?(?:\w+\.)?(\w+)[. ](\w+)\]? : (.*)$/;
const TESTING = /\bTest (?:"((?:[^"\\]|\\.)*)"|(\w+)\([^)]*\)) (started|passed|failed|skipped)(?: after (\d+(?:\.\d+)?) seconds)?/;
const TESTING_ISSUE = /\bTest (?:"((?:[^"\\]|\\.)*)"|(\w+)\([^)]*\)) recorded an issue(?: at [^:]+:\d+(?::\d+)?)?: (.*)$/;

const lastSuite = (c: TestCase) => c.suite?.split(".").pop();

export function parseTestLine(line: string) {
  let m = XCTEST.exec(line);
  if (m) {
    const [, suite, name, state, secs] = m;
    mark((c) => c.kind === "xctest" && c.name === name && lastSuite(c) === suite, { state: state as TestState, ...(secs ? { seconds: +secs } : {}) });
    return;
  }
  m = XCTEST_ERROR.exec(line);
  if (m) {
    const [, suite, name, raw] = m;
    const message = raw.replace(/\s+-\s*$/, "").trim();
    mark((c) => c.kind === "xctest" && c.name === name && lastSuite(c) === suite && !get().results[c.id]?.message, { message });
    return;
  }
  m = TESTING_ISSUE.exec(line);
  if (m) {
    const [, display, name, message] = m;
    mark((c) => c.kind === "testing" && (display ? c.label === display : c.name === name) && !get().results[c.id]?.message, { message });
    return;
  }
  m = TESTING.exec(line);
  if (m) {
    const [, display, name, state, secs] = m;
    mark((c) => c.kind === "testing" && (display ? c.label === display : c.name === name), { state: state as TestState, ...(secs ? { seconds: +secs } : {}) });
  }
}

on<{ taskId: number; lines: string[] }>("task://output", (e) => {
  if (!get().running) return;
  for (const line of e.lines) parseTestLine(line);
});

on<{ taskId: number }>("task://exit", () => {
  if (get().running) window.setTimeout(finish, 50);
});

let scanSeq = 0;

export async function scanTests() {
  const project = useStore.getState().project;
  const seq = ++scanSeq;
  if (!project) return set({ cases: null, results: {} });
  try {
    const files = (await api.listFiles(project.root)).filter((f) => /\.swift$/i.test(f) && /(^|[\\/])Tests[\\/]/i.test(relative(project.root, f))).slice(0, MAX_FILES);
    const found: TestCase[] = [];
    for (const path of files) {
      const doc = getDoc(path);
      const text = doc && !doc.model.isDisposed() ? doc.model.getValue() : await api.readTextFile(path).catch(() => "");
      if (/\bXCTestCase\b|@Test\b/.test(text)) found.push(...parseTests(text, path, moduleOf(project.root, path)));
    }
    if (seq !== scanSeq) return;
    const ids = new Set(found.map((c) => c.id));
    const results = Object.fromEntries(Object.entries(get().results).filter(([id]) => ids.has(id)));
    set({ cases: found, results });
  } catch {
    if (seq === scanSeq) set({ cases: [] });
  }
}
