import { create } from "zustand";
import { t } from "../i18n";
import { api, errorMessage, on } from "./ipc";
import { useStore } from "./store";
import type { TaskStatus } from "./types";

export type DebugStatus = "off" | "building" | "starting" | "running" | "paused";

export interface DebugFrame {
  id: number;
  name: string;
  path: string | null;
  line: number;
  column: number;
}

export interface DebugVar {
  name: string;
  value: string;
  type?: string;
  ref: number;
}

export interface DebugScope {
  name: string;
  ref: number;
}

export interface BpOptions {
  condition?: string;
  hitCondition?: string;
  logMessage?: string;
  disabled?: boolean;
}

export interface WatchValue {
  value: string;
  type?: string;
  ref: number;
  error?: boolean;
}

interface DebugState {
  status: DebugStatus;
  breakpoints: Record<string, number[]>;
  bpOptions: Record<string, BpOptions>;
  watches: string[];
  watchValues: Record<string, WatchValue>;
  frames: DebugFrame[];
  frame: number;
  scopes: DebugScope[];
  vars: Record<number, DebugVar[]>;
  open: Record<number, boolean>;
  reason: string | null;
  threadId: number | null;
  program: string | null;
}

export const useDebug = create<DebugState>(() => ({
  status: "off",
  breakpoints: {},
  bpOptions: {},
  watches: [],
  watchValues: {},
  frames: [],
  frame: 0,
  scopes: [],
  vars: {},
  open: {},
  reason: null,
  threadId: null,
  program: null,
}));

const set = useDebug.setState;
const get = useDebug.getState;

let session = 0;
let seq = 0;
let pending = new Map<number, { resolve: (body: any) => void; reject: (e: Error) => void }>();
let initialized: (() => void) | null = null;
let outputTail = { stdout: "", stderr: "" };

const storageKey = (root: string) => `xwc.breakpoints:${root.toLowerCase()}`;
const optionsKey = (root: string) => `xwc.bpoptions:${root.toLowerCase()}`;
const watchesKey = (root: string) => `xwc.watches:${root.toLowerCase()}`;
const sameFile = (a: string, b: string) => a.replace(/\//g, "\\").toLowerCase() === b.replace(/\//g, "\\").toLowerCase();
const optKey = (path: string, line: number) => `${path.replace(/\//g, "\\").toLowerCase()}:${line}`;

function readJson<T>(key: string, fallback: T, valid: (v: unknown) => boolean): T {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? "null");
    return valid(value) ? (value as T) : fallback;
  } catch {
    return fallback;
  }
}

function loadBreakpoints(root: string | null) {
  const isObject = (v: unknown) => !!v && typeof v === "object" && !Array.isArray(v);
  set({
    breakpoints: root ? readJson(storageKey(root), {}, isObject) : {},
    bpOptions: root ? readJson(optionsKey(root), {}, isObject) : {},
    watches: root ? readJson<string[]>(watchesKey(root), [], (v) => Array.isArray(v) && v.every((x) => typeof x === "string")) : [],
    watchValues: {},
  });
}

function saveBreakpoints() {
  const root = useStore.getState().project?.root;
  if (!root) return;
  try {
    localStorage.setItem(storageKey(root), JSON.stringify(get().breakpoints));
    localStorage.setItem(optionsKey(root), JSON.stringify(get().bpOptions));
    localStorage.setItem(watchesKey(root), JSON.stringify(get().watches));
  } catch {}
}

const live = () => get().status === "running" || get().status === "paused";

export function bpOptionsFor(path: string, line: number): BpOptions {
  return get().bpOptions[optKey(path, line)] ?? {};
}

export function setBpOptions(path: string, line: number, options: BpOptions) {
  const clean: BpOptions = {};
  if (options.condition?.trim()) clean.condition = options.condition.trim();
  if (options.hitCondition?.trim()) clean.hitCondition = options.hitCondition.trim();
  if (options.logMessage?.trim()) clean.logMessage = options.logMessage.trim();
  if (options.disabled) clean.disabled = true;
  const next = { ...get().bpOptions };
  if (Object.keys(clean).length) next[optKey(path, line)] = clean;
  else delete next[optKey(path, line)];
  set({ bpOptions: next });
  saveBreakpoints();
  if (live()) void sendBreakpoints(path).catch(() => undefined);
}

export function addWatch(expression: string) {
  const e = expression.trim().replace(/\s+/g, " ");
  if (!e || get().watches.includes(e)) return;
  set({ watches: [...get().watches, e] });
  saveBreakpoints();
  void evaluateWatches();
}

export function removeWatch(expression: string) {
  const { [expression]: _gone, ...rest } = get().watchValues;
  set({ watches: get().watches.filter((w) => w !== expression), watchValues: rest });
  saveBreakpoints();
}

async function evaluateWatches() {
  const s = get();
  const frame = s.frames[s.frame];
  if (s.status !== "paused" || !frame || !s.watches.length) return;
  const out: Record<string, WatchValue> = {};
  await Promise.all(
    s.watches.map(async (expression) => {
      try {
        const body = await send<{ result: string; type?: string; variablesReference?: number }>("evaluate", { expression, frameId: frame.id, context: "watch" });
        out[expression] = { value: body.result, type: body.type, ref: body.variablesReference ?? 0 };
      } catch (e) {
        out[expression] = { value: errorMessage(e).replace(/^error:\s*/i, ""), ref: 0, error: true };
      }
    }),
  );
  if (get().frames[get().frame]?.id === frame.id) set({ watchValues: out });
}

let lastRoot: string | null = null;
useStore.subscribe((s) => {
  const root = s.project?.root ?? null;
  if (root === lastRoot) return;
  lastRoot = root;
  loadBreakpoints(root);
  if (get().status !== "off") void stopDebugging();
});

export function breakpointsFor(path: string): number[] {
  const bp = get().breakpoints;
  const key = Object.keys(bp).find((k) => sameFile(k, path));
  return key ? bp[key] : [];
}

export function hasBreakpoints(): boolean {
  return Object.values(get().breakpoints).some((lines) => lines.length > 0);
}

export function setBreakpointsFor(path: string, lines: number[]) {
  const old = breakpointsFor(path);
  const bp = { ...get().breakpoints };
  for (const k of Object.keys(bp)) if (sameFile(k, path)) delete bp[k];
  const unique = [...new Set(lines)].filter((l) => l > 0).sort((a, b) => a - b);
  if (unique.length) bp[path] = unique;
  const opts = { ...get().bpOptions };
  const carried = old.map((l) => opts[optKey(path, l)]);
  for (const l of old) delete opts[optKey(path, l)];
  if (old.length === unique.length) unique.forEach((l, i) => carried[i] && (opts[optKey(path, l)] = carried[i]));
  else old.forEach((l, i) => unique.includes(l) && carried[i] && (opts[optKey(path, l)] = carried[i]));
  set({ breakpoints: bp, bpOptions: opts });
  saveBreakpoints();
  if (live()) void sendBreakpoints(path).catch(() => undefined);
}

export function clearBreakpoints() {
  const paths = Object.keys(get().breakpoints);
  set({ breakpoints: {}, bpOptions: {} });
  saveBreakpoints();
  if (get().status === "running" || get().status === "paused") for (const p of paths) void sendBreakpoints(p).catch(() => undefined);
}

export function toggleBreakpoint(path: string, line: number) {
  const lines = breakpointsFor(path);
  setBreakpointsFor(path, lines.includes(line) ? lines.filter((l) => l !== line) : [...lines, line]);
}

function send<T = any>(command: string, args?: object): Promise<T> {
  const s = ++seq;
  const message = JSON.stringify({ seq: s, type: "request", command, arguments: args ?? {} });
  return new Promise<T>((resolve, reject) => {
    pending.set(s, { resolve, reject });
    api.dapSend(message).catch((e) => {
      pending.delete(s);
      reject(new Error(errorMessage(e)));
    });
  });
}

async function sendBreakpoints(path: string) {
  const breakpoints = breakpointsFor(path)
    .map((line) => ({ line, ...bpOptionsFor(path, line) }))
    .filter((b) => !b.disabled)
    .map(({ line, condition, hitCondition, logMessage }) => ({ line, ...(condition ? { condition } : {}), ...(hitCondition ? { hitCondition } : {}), ...(logMessage ? { logMessage } : {}) }));
  await send("setBreakpoints", { source: { path }, breakpoints, sourceModified: false });
}

function log(stream: "stdout" | "stderr" | "system", text: string, severity?: "error") {
  useStore.getState().pushLog([{ stream, text, ...(severity ? { severity } : {}) }]);
}

function output(category: string, text: string) {
  if (category === "stdout" || category === "stderr") {
    const all = outputTail[category] + text;
    const parts = all.split(/\r?\n/);
    outputTail[category] = parts.pop() ?? "";
    for (const line of parts) log(category, line);
    return;
  }
  if (category === "important") log("system", text.trim(), "error");
}

function flushOutput() {
  for (const k of ["stdout", "stderr"] as const) {
    if (outputTail[k]) log(k, outputTail[k]);
    outputTail[k] = "";
  }
}

const userSource = (path: string | null): path is string => !!path && /\.swift$/i.test(path);

async function loadVars(ref: number) {
  if (!ref) return;
  try {
    const body = await send<{ variables: { name: string; value: string; type?: string; variablesReference: number }[] }>("variables", { variablesReference: ref });
    set((s) => ({ vars: { ...s.vars, [ref]: body.variables.map((v) => ({ name: v.name, value: v.value, type: v.type, ref: v.variablesReference })) } }));
  } catch {}
}

export async function selectFrame(index: number) {
  const frame = get().frames[index];
  if (!frame) return;
  set({ frame: index, scopes: [], vars: {}, open: {}, watchValues: {} });
  if (userSource(frame.path)) void useStore.getState().openFile(frame.path, { line: frame.line, column: 1 });
  try {
    const body = await send<{ scopes: { name: string; variablesReference: number }[] }>("scopes", { frameId: frame.id });
    const scopes = body.scopes.map((s) => ({ name: s.name, ref: s.variablesReference }));
    set({ scopes, open: Object.fromEntries(scopes.slice(0, 1).map((s) => [s.ref, true])) });
    await Promise.all([...scopes.slice(0, 2).map((s) => loadVars(s.ref)), evaluateWatches()]);
  } catch {}
}

export const loadChildren = (ref: number) => loadVars(ref);

export function toggleVar(ref: number) {
  const open = !get().open[ref];
  set((s) => ({ open: { ...s.open, [ref]: open } }));
  if (open && !get().vars[ref]) void loadVars(ref);
}

async function onStopped(body: { reason?: string; threadId?: number; description?: string }) {
  const threadId = body.threadId ?? get().threadId ?? 1;
  set({ status: "paused", threadId, reason: body.description ?? body.reason ?? null, frames: [], scopes: [], vars: {} });
  try {
    const st = await send<{ stackFrames: { id: number; name: string; line: number; column: number; source?: { path?: string } }[] }>("stackTrace", { threadId, levels: 64 });
    const frames = st.stackFrames.map((f) => ({ id: f.id, name: f.name, path: f.source?.path ?? null, line: f.line, column: f.column }));
    set({ frames });
    const first = frames.findIndex((f) => userSource(f.path));
    await selectFrame(first >= 0 ? first : 0);
  } catch {}
}

function end() {
  flushOutput();
  for (const p of pending.values()) p.reject(new Error(t("err.debuggerOff")));
  pending = new Map();
  initialized = null;
  session = 0;
  set({ status: "off", frames: [], scopes: [], vars: {}, open: {}, reason: null, threadId: null, program: null });
}

function handle(raw: string) {
  let msg: any;
  try {
    msg = JSON.parse(raw);
  } catch {
    return;
  }
  if (msg.type === "response") {
    const p = pending.get(msg.request_seq);
    if (!p) return;
    pending.delete(msg.request_seq);
    if (msg.success) p.resolve(msg.body ?? {});
    else p.reject(new Error(msg.message ?? msg.command));
    return;
  }
  if (msg.type !== "event") return;
  const body = msg.body ?? {};
  switch (msg.event) {
    case "initialized":
      initialized?.();
      initialized = null;
      break;
    case "stopped":
      void onStopped(body);
      break;
    case "continued":
      set({ status: "running", frames: [], scopes: [], vars: {}, watchValues: {}, reason: null });
      break;
    case "output":
      output(body.category ?? "console", String(body.output ?? ""));
      break;
    case "exited":
      flushOutput();
      log("system", t("debug.exited", { code: body.exitCode ?? "?" }));
      break;
    case "terminated":
      void api.dapStop().catch(() => undefined);
      end();
      break;
  }
}

on<{ session: number; message: string }>("dap://message", (e) => {
  if (e.session === session) handle(e.message);
});
on<{ session: number }>("dap://closed", (e) => {
  if (e.session === session) end();
});

function waitTask(): Promise<TaskStatus> {
  return new Promise((resolve) => {
    const check = () => {
      const status = useStore.getState().task?.status;
      if (status && status !== "running") {
        unsub();
        resolve(status);
      }
    };
    const unsub = useStore.subscribe(check);
    check();
  });
}

function phone(): string | null {
  const { project, destination } = useStore.getState();
  return project?.kind === "iosApp" && destination.kind === "device" ? destination.udid : null;
}

export function canDebug(): boolean {
  const kind = useStore.getState().project?.kind;
  return !!kind && kind !== "library" && (kind !== "iosApp" || !!phone());
}

export async function startDebugging() {
  const store = useStore.getState();
  const project = store.project;
  if (!project || get().status !== "off") return;
  if (!canDebug()) {
    if (project.kind === "iosApp") store.toast("info", t("err.runNeedsDevice"));
    return;
  }
  const udid = phone();
  set({ status: "building" });
  await store.build(udid ? "run" : "build");
  const result = useStore.getState().task?.status === "running" ? await waitTask() : useStore.getState().task?.status;
  if (result !== "succeeded") {
    set({ status: "off" });
    return;
  }
  set({ status: "starting" });
  try {
    const started = udid ? await api.dapStartPhone(project.root, udid) : { ...(await api.dapStart(project.root)), commands: null };
    session = started.session;
    seq = 0;
    pending = new Map();
    outputTail = { stdout: "", stderr: "" };
    set({ program: started.program });
    const ready = new Promise<void>((resolve) => (initialized = resolve));
    await send("initialize", { clientID: "xwincode", clientName: "XWinCode", adapterID: "lldb-dap", linesStartAt1: true, columnsStartAt1: true, pathFormat: "path", supportsVariableType: true });
    log("system", `▸ ${new Date().toLocaleTimeString()} — ${t("debug.started", { name: project.name })}`);
    const launched = send("launch", started.commands ? { launchCommands: started.commands, stopOnEntry: false, timeout: 60 } : { program: started.program, cwd: project.root, args: [], stopOnEntry: false });
    await ready;
    for (const path of Object.keys(get().breakpoints)) await sendBreakpoints(path).catch(() => undefined);
    await send("configurationDone");
    if (get().status === "starting") set({ status: "running" });
    await launched;
  } catch (e) {
    if (session || get().status !== "off") {
      log("system", errorMessage(e), "error");
      useStore.getState().toast("error", errorMessage(e));
      await stopDebugging();
    }
  }
}

export async function runOrDebug() {
  if (canDebug() && !phone() && hasBreakpoints()) return startDebugging();
  return useStore.getState().build("run");
}

export async function stopDebugging() {
  const status = get().status;
  if (status === "off") return;
  if (status === "building") {
    await useStore.getState().stop();
    set({ status: "off" });
    return;
  }
  await Promise.race([send("disconnect", { terminateDebuggee: true }).catch(() => undefined), new Promise((r) => setTimeout(r, 1500))]);
  await api.dapStop().catch(() => undefined);
  end();
}

const threadArgs = () => ({ threadId: get().threadId ?? 1 });

export function debugContinue() {
  if (get().status !== "paused") return;
  set({ status: "running", frames: [], scopes: [], vars: {} });
  void send("continue", threadArgs()).catch(() => undefined);
}

export function debugPause() {
  if (get().status !== "running") return;
  void send("pause", threadArgs()).catch(() => undefined);
}

function step(command: "next" | "stepIn" | "stepOut") {
  if (get().status !== "paused") return;
  set({ status: "running" });
  void send(command, threadArgs()).catch(() => undefined);
}

export const debugStepOver = () => step("next");
export const debugStepIn = () => step("stepIn");
export const debugStepOut = () => step("stepOut");

export function currentLocation(): { path: string; line: number } | null {
  const s = get();
  if (s.status !== "paused") return null;
  const f = s.frames[s.frame];
  return f && userSource(f.path) ? { path: f.path, line: f.line } : null;
}
