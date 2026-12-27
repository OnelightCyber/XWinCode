import { useEffect } from "react";
import { create } from "zustand";
import { t } from "../i18n";
import { perform } from "./autopilot";
import { mainSelection } from "./editorRef";
import { api, errorMessage, on } from "./ipc";
import { getDoc } from "./models";
import { basename, dirname, relative } from "./paths";
import { useStore } from "./store";
import type { AiEffort, AiEvent, AiKeyStatus, AiProvider, AiUsage, Diagnostic, Settings } from "./types";

export const CLAUDE_MODELS = [
  { id: "claude-opus-5-6", label: "Claude Opus 5.6" },
  { id: "claude-opus-5-5", label: "Claude Opus 5.5" },
  { id: "claude-sonnet-5-6", label: "Claude Sonnet 5.6" },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5" },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5" },
  { id: "claude-fable-5-2", label: "Claude Fable 5.2" },
];

export interface ProviderInfo {
  id: AiProvider;
  name: string;
  key: "required" | "optional" | "none";
  keyUrl?: string;
  keyHint?: string;
  placeholder: string;
}

export const AI_PROVIDERS: ProviderInfo[] = [
  { id: "claude", name: "Claude", key: "required", keyUrl: "https://platform.claude.com/settings/keys", keyHint: "sk-ant-…", placeholder: "claude-opus-5-5" },
  { id: "openai", name: "OpenAI", key: "required", keyUrl: "https://platform.openai.com/api-keys", keyHint: "sk-…", placeholder: "gpt-5.1" },
  { id: "gemini", name: "Google Gemini", key: "required", keyUrl: "https://aistudio.google.com/apikey", keyHint: "AIza…", placeholder: "gemini-2.5-pro" },
  { id: "mistral", name: "Mistral", key: "required", keyUrl: "https://console.mistral.ai/api-keys", placeholder: "devstral-medium-latest" },
  { id: "deepseek", name: "DeepSeek", key: "required", keyUrl: "https://platform.deepseek.com/api_keys", keyHint: "sk-…", placeholder: "deepseek-chat" },
  { id: "xai", name: "xAI Grok", key: "required", keyUrl: "https://console.x.ai", keyHint: "xai-…", placeholder: "grok-code-fast-1" },
  { id: "groq", name: "Groq", key: "required", keyUrl: "https://console.groq.com/keys", keyHint: "gsk_…", placeholder: "openai/gpt-oss-120b" },
  { id: "openrouter", name: "OpenRouter", key: "required", keyUrl: "https://openrouter.ai/keys", keyHint: "sk-or-…", placeholder: "qwen/qwen3-coder" },
  { id: "local", name: "", key: "none", placeholder: "qwen3-coder:30b" },
  { id: "custom", name: "", key: "optional", placeholder: "model-id" },
];

export const providerInfo = (id: AiProvider): ProviderInfo => AI_PROVIDERS.find((p) => p.id === id) ?? AI_PROVIDERS[0];

export function providerName(id: AiProvider): string {
  if (id === "local") return t("set.ai.local");
  if (id === "custom") return t("set.ai.custom");
  return providerInfo(id).name;
}

export function providerUrl(s: Settings): string | null {
  if (s.aiProvider === "local") return s.aiLocalUrl;
  if (s.aiProvider === "custom") return s.aiCustomUrl;
  return null;
}

export function needsSetup(s: Settings, keys: AiKeyStatus | null): boolean {
  if (!modelOf(s)) return true;
  if (s.aiProvider === "custom" && !s.aiCustomUrl.trim()) return true;
  if (!keys) return false;
  if (s.aiProvider === "claude") return !keys.keys.includes("claude") && !keys.claudeEnv;
  return providerInfo(s.aiProvider).key === "required" && !keys.keys.includes(s.aiProvider);
}

export const EFFORTS: AiEffort[] = ["low", "medium", "high", "xhigh", "max"];

export type EditState = "pending" | "applied" | "rejected" | "stale" | "undone";
export type ToolState = "running" | "done" | "failed";

export type AiItem =
  | { id: number; kind: "user"; text: string; chips: string[] }
  | { id: number; kind: "reply"; text: string; thinking: string }
  | { id: number; kind: "tool"; name: string; detail: string; state?: ToolState; image?: string }
  | { id: number; kind: "edit"; path: string; original: string | null; proposed: string; state: EditState; written?: string }
  | { id: number; kind: "note"; tone: "error" | "info"; text: string };

export interface Attachment {
  label: string;
  text: string;
}

interface AiState {
  chat: string;
  items: AiItem[];
  busy: boolean;
  turnStart: number;
  usage: (AiUsage & { model: string }) | null;
  attachment: Attachment | null;
  includeFile: boolean;
  focusTick: number;
  auto: boolean;
  setAuto(on: boolean): void;
  revert(id: number): Promise<boolean>;
  revertAll(): Promise<void>;
  send(text: string, extra?: Attachment): Promise<void>;
  stop(): void;
  reset(): void;
  attach(attachment: Attachment | null): void;
  setIncludeFile(on: boolean): void;
  apply(id: number): Promise<void>;
  reject(id: number): void;
  applyAll(): Promise<void>;
}

let nextId = 1;
const newChat = () => `chat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const st = () => useStore.getState();
const MAX_SELECTION = 20000;
let queue: Promise<void> = Promise.resolve();
let unwritten: string[] = [];
let ownTask = false;

export function modelOf(s: Settings): string {
  return s.aiModels?.[s.aiProvider] ?? (s.aiProvider === "claude" ? "claude-opus-5-5" : "");
}

export function modelLabel(s: Settings): string {
  const id = modelOf(s);
  return CLAUDE_MODELS.find((m) => m.id === id)?.label ?? id;
}

function fence(text: string): string {
  const ticks = text.includes("```") ? "````" : "```";
  return `${ticks}\n${text}\n${ticks}`;
}

function fileContext(plain: boolean): { label: string; text: string } | null {
  const { project, active, cursor } = st();
  if (!project || !active) return null;
  const rel = relative(project.root, active);
  const selection = plain ? null : mainSelection();
  if (selection && selection.text.trim()) {
    const text = selection.text.length > MAX_SELECTION ? selection.text.slice(0, MAX_SELECTION) : selection.text;
    return {
      label: t("ai.attach.selection", { file: basename(active), start: selection.start, end: selection.end }),
      text: `Open file: ${rel}\nSelected lines ${selection.start}-${selection.end}:\n${fence(text)}`,
    };
  }
  return { label: basename(active), text: `Open file: ${rel} (cursor on line ${cursor.line})` };
}

function note(tone: "error" | "info", text: string): AiItem {
  return { id: nextId++, kind: "note", tone, text };
}

const sameText = (a: string | null, b: string | null) => (a === null || b === null ? a === b : a.replace(/\r\n/g, "\n") === b.replace(/\r\n/g, "\n"));

export const useAi = create<AiState>((set, get) => ({
  chat: newChat(),
  items: [],
  busy: false,
  turnStart: 0,
  usage: null,
  attachment: null,
  includeFile: true,
  focusTick: 0,
  auto: false,

  setAuto(on) {
    set({ auto: on });
  },

  async send(text, extra) {
    const body = text.trim();
    const { settings, project } = st();
    if (!body || !settings || !project || get().busy) return;
    if (!(await st().ensureTrusted())) return;
    const parts: Attachment[] = [];
    const attachment = get().attachment;
    const file = get().includeFile ? fileContext(!!attachment || !!extra) : null;
    if (file) parts.push(file);
    if (attachment) parts.push(attachment);
    if (extra) parts.push(extra);
    const context = parts.map((p) => p.text).join("\n\n") || null;
    const auto = get().auto;
    if (auto && !(await st().saveAll())) return;
    queue = Promise.resolve();
    unwritten = [];
    set((s) => ({
      items: [...s.items, { id: nextId++, kind: "user", text: body, chips: parts.map((p) => p.label) }],
      busy: true,
      turnStart: s.items.length + 1,
      attachment: null,
    }));
    try {
      await api.aiSend({
        chat: get().chat,
        provider: settings.aiProvider,
        model: modelOf(settings),
        effort: settings.aiEffort,
        url: providerUrl(settings),
        root: project.root,
        text: body,
        context,
        auto,
      });
    } catch (e) {
      set((s) => ({ busy: false, items: [...s.items, note("error", errorMessage(e))] }));
    }
  },

  stop() {
    if (!get().busy) return;
    void api.aiCancel(get().chat).catch(() => undefined);
    if (ownTask) void st().stop();
    set((s) => ({ busy: false, items: [...halt(s.items), note("info", t("ai.stopped"))] }));
  },

  reset() {
    if (get().busy && ownTask) void st().stop();
    void api.aiReset(get().chat).catch(() => undefined);
    set({ chat: newChat(), items: [], busy: false, turnStart: 0, usage: null, attachment: null });
  },

  attach(attachment) {
    set((s) => ({ attachment, focusTick: s.focusTick + 1 }));
  },

  setIncludeFile(on) {
    set({ includeFile: on });
  },

  async apply(id) {
    const item = get().items.find((i) => i.id === id);
    if (!item || item.kind !== "edit" || item.state === "applied") return;
    const mark = (state: EditState) =>
      set((s) => ({
        items: s.items.map((i) => {
          if (i.id !== id || i.kind !== "edit") return i;
          if (state !== "applied") return { ...i, state };
          return { ...i, written: item.proposed, state: i.proposed === item.proposed ? state : i.state };
        }),
      }));
    const doc = getDoc(item.path);
    const current = doc ? doc.model.getValue() : await api.readTextFile(item.path).catch(() => null);
    if (!sameText(current, item.written ?? item.original)) {
      mark("stale");
      unwritten.push(item.path);
      st().toast("error", t("ai.edit.staleToast", { file: basename(item.path) }));
      return;
    }
    try {
      if (doc) {
        doc.model.pushStackElement();
        doc.model.pushEditOperations([], [{ range: doc.model.getFullModelRange(), text: item.proposed }], () => null);
        doc.model.pushStackElement();
        st().touchDirty();
        if (!(await st().save(item.path))) return;
      } else {
        const fresh = item.original === null && item.written === undefined;
        if (fresh) await api.createDir(dirname(item.path)).catch(() => undefined);
        await api.writeTextFile(item.path, item.proposed);
        if (fresh) await st().refreshTree();
      }
      mark("applied");
      st().scheduleGit();
    } catch (e) {
      unwritten.push(item.path);
      st().toast("error", errorMessage(e));
    }
  },

  async revert(id) {
    const item = get().items.find((i) => i.id === id);
    if (!item || item.kind !== "edit" || item.written === undefined || get().busy) return false;
    const doc = getDoc(item.path);
    const current = doc ? doc.model.getValue() : await api.readTextFile(item.path).catch(() => null);
    if (!sameText(current, item.written)) {
      st().toast("error", t("ai.edit.undoStale", { file: basename(item.path) }));
      return false;
    }
    try {
      if (item.original === null) {
        await api.deletePath(item.path);
        st().pathDeleted(item.path);
      } else if (doc) {
        const text = item.original;
        doc.model.pushStackElement();
        doc.model.pushEditOperations([], [{ range: doc.model.getFullModelRange(), text }], () => null);
        doc.model.pushStackElement();
        st().touchDirty();
        if (!(await st().save(item.path))) return false;
      } else await api.writeTextFile(item.path, item.original);
      set((s) => ({ items: s.items.map((i) => (i.id === id && i.kind === "edit" ? { ...i, state: "undone", written: undefined } : i)) }));
      st().scheduleGit();
      return true;
    } catch (e) {
      st().toast("error", errorMessage(e));
      return false;
    }
  },

  async revertAll() {
    const { items, turnStart } = get();
    for (const item of items.slice(turnStart).reverse()) {
      if (item.kind === "edit" && item.state === "applied") await get().revert(item.id);
    }
  },

  reject(id) {
    set((s) => ({ items: s.items.map((i) => (i.id === id && i.kind === "edit" && i.state === "pending" ? { ...i, state: "rejected" } : i)) }));
  },

  async applyAll() {
    for (const item of get().items) {
      if (item.kind === "edit" && item.state === "pending") await get().apply(item.id);
    }
  },
}));

const halt = (items: AiItem[]): AiItem[] => items.map((i) => (i.kind === "tool" && i.state === "running" ? { ...i, state: "failed" } : i));

const ASK_NAMES: Record<string, string> = { build_app: "build", run_tests: "test", see_preview: "look", run_app: "run" };

function askDetail(name: string, input: Record<string, unknown>): string {
  if (name !== "see_preview") return typeof input.filter === "string" ? input.filter : "";
  const file = typeof input.file === "string" ? basename(input.file) : "";
  return [typeof input.view === "string" ? input.view : file, input.dark === true ? t("canvas.dark") : "", typeof input.language === "string" ? input.language : ""].filter(Boolean).join(" · ");
}

function answerAsk(e: Extract<AiEvent, { kind: "ask" }>) {
  const id = nextId++;
  const current = () => useAi.getState().chat === e.chat && useAi.getState().busy;
  useAi.setState((s) => ({ items: [...s.items, { id, kind: "tool", name: ASK_NAMES[e.name] ?? e.name, detail: askDetail(e.name, e.input), state: "running" }] }));
  queue = queue.then(async () => {
    if (!current()) return;
    ownTask = e.name !== "see_preview" && st().task?.status !== "running";
    const answer = await perform(e.name, e.input).finally(() => {
      ownTask = false;
    });
    if (!current()) return;
    const changed = [...new Set(unwritten)];
    if (changed.length) {
      const root = st().project?.root;
      answer.text += `\n\nThese files changed on disk while you worked, so your edit was not written. Read them again before you edit them: ${changed.map((p) => (root ? relative(root, p) : p)).join(", ")}`;
      unwritten = [];
    }
    useAi.setState((s) => ({ items: s.items.map((i) => (i.id === id && i.kind === "tool" ? { ...i, state: answer.failed ? "failed" : "done", ...(answer.image ? { image: answer.image } : {}) } : i)) }));
    await api.aiAnswer(e.id, { ...answer, changed }).catch(() => undefined);
  });
}

function handle(e: AiEvent) {
  const { chat, auto } = useAi.getState();
  if (e.chat !== chat) return;
  if (e.kind === "ask") return answerAsk(e);
  if (e.kind === "done" || e.kind === "error") {
    void queue.finally(() => {
      if (useAi.getState().chat === e.chat) record(e);
    });
    return;
  }
  record(e);
  if (e.kind !== "edit" || !auto) return;
  const item = useAi
    .getState()
    .items.filter((i) => i.kind === "edit" && i.path === e.path)
    .pop();
  if (item) queue = queue.then(() => (useAi.getState().chat === e.chat ? useAi.getState().apply(item.id) : undefined));
}

function record(e: Exclude<AiEvent, { kind: "ask" }>) {
  useAi.setState((s) => {
    const items = s.items.slice();
    const last = items[items.length - 1];
    switch (e.kind) {
      case "text":
      case "thinking": {
        const field = e.kind === "text" ? "text" : "thinking";
        if (last?.kind === "reply" && (field === "text" || !last.text)) items[items.length - 1] = { ...last, [field]: last[field] + e.text };
        else items.push({ id: nextId++, kind: "reply", text: field === "text" ? e.text : "", thinking: field === "thinking" ? e.text : "" });
        return { items };
      }
      case "tool":
        items.push({ id: nextId++, kind: "tool", name: e.name, detail: e.detail });
        return { items };
      case "edit": {
        const at = items.findIndex((i, n) => n >= s.turnStart && i.kind === "edit" && i.path === e.path && i.state !== "undone" && i.state !== "stale");
        if (at >= 0) {
          const prev = items[at];
          if (prev.kind === "edit") items[at] = { ...prev, proposed: e.proposed, state: "pending" };
        } else items.push({ id: nextId++, kind: "edit", path: e.path, original: e.original, proposed: e.proposed, state: "pending" });
        return { items };
      }
      case "done": {
        if (e.stop !== "end") items.push(note("info", t(e.stop === "refusal" ? "ai.stop.refusal" : e.stop === "maxTokens" ? "ai.stop.maxTokens" : "ai.stop.steps")));
        return { items, busy: false, usage: { ...e.usage, model: e.model } };
      }
      case "error":
        items.push(note("error", e.message));
        return { items: halt(items), busy: false };
    }
  });
}

export function useAiEvents() {
  useEffect(() => {
    let stop: (() => void) | undefined;
    let dead = false;
    void on<AiEvent>("ai://event", (e) => handle(e)).then((u) => {
      if (dead) u();
      else stop = u;
    });
    const leave = useStore.subscribe((s, old) => {
      if (s.project?.root !== old.project?.root && useAi.getState().items.length) useAi.getState().reset();
    });
    return () => {
      dead = true;
      stop?.();
      leave();
    };
  }, []);
}

export function openAssistant() {
  if (!st().assistant) useStore.setState({ assistant: true });
  useAi.setState((s) => ({ focusTick: s.focusTick + 1 }));
}

async function snippet(d: Diagnostic): Promise<string> {
  if (!d.file) return "";
  const text = getDoc(d.file)?.model.getValue() ?? (await api.readTextFile(d.file).catch(() => ""));
  if (!text) return "";
  const lines = text.split(/\r?\n/);
  const from = Math.max(1, d.line - 6);
  const to = Math.min(lines.length, d.line + 6);
  const numbered = lines.slice(from - 1, to).map((l, i) => `${String(from + i).padStart(4)}  ${l}`);
  return fence(numbered.join("\n"));
}

function where(d: Diagnostic): string {
  const root = st().project?.root;
  return d.file ? `${root ? relative(root, d.file) : d.file}:${d.line}:${d.column}` : "";
}

export async function fixWithAi(list: Diagnostic[]) {
  const errors = list.slice(0, 20);
  if (!errors.length) return;
  openAssistant();
  const blocks = await Promise.all(errors.map(async (d) => `${d.severity} at ${where(d) || "unknown location"}: ${d.message}\n${await snippet(d)}`.trim()));
  const first = errors[0];
  const label =
    errors.length === 1 && first.file ? t("ai.attach.error", { file: basename(first.file), line: first.line }) : t("ai.attach.errors", { count: errors.length });
  await useAi.getState().send(t(errors.length === 1 ? "ai.fixPrompt" : "ai.fixAllPrompt"), { label, text: `Build output:\n\n${blocks.join("\n\n")}` });
}

export async function describeApp(description: string) {
  openAssistant();
  useAi.getState().reset();
  useAi.setState({ auto: true, includeFile: false });
  if (!st().canvas) st().toggleCanvas(true);
  await useAi.getState().send(description, {
    label: t("ai.describe.chip"),
    text: `Task: turn this new, empty iPhone project into the app the user describes. The project comes from the template: replace its sample screen.

Plan the screens and the data first, then write the whole app, with working features and realistic sample content, and no placeholder screens. Split it into files: one per screen, and one for the models. Save what the user enters (SwiftData, or UserDefaults for small settings). Use the system look of iOS: NavigationStack, TabView when there are several sections, SF Symbols, system colours, one accent colour that fits the subject, Dynamic Type, dark mode, empty states. Ask for no permission the app does not need, and add no package unless it is essential.

Then finish the job: see_preview each main screen in light mode and at least one in dark mode, and correct the design; build_app until it succeeds; run_app at the end if an iPhone is connected. End with two or three sentences: what the app does, and one idea for the next step.`,
  });
}

export async function translateApp(languages: { code: string; name: string }[], shown: string) {
  if (!languages.length) return;
  openAssistant();
  useAi.setState({ auto: true, includeFile: false });
  const list = languages.map((l) => `${l.name} (${l.code})`).join(", ");
  await useAi.getState().send(t("ai.translate.prompt", { list: shown }), {
    label: t("ai.translate.chip"),
    text: `Task: translate the texts of this app into: ${list}.

1. Read every Swift file and collect the texts the user sees: Text, Label, Button, navigationTitle, Section, TextField, alerts, accessibility labels. SwiftUI looks up string literals by itself; the key is the literal, with %@ for an interpolated string and %lld for an integer. A String held in a variable or returned by a function is not looked up: change it to String(localized: "...") or LocalizedStringKey. Leave identifiers, symbol names, URLs and text typed by the user alone.
2. Work out the language the texts are written in now. Write one Localizable.strings per language, that language included, in Localization/<code>.lproj/Localizable.strings, as lines like "Save" = "Enregistrer"; with every key in every file. If the project already has .strings files, complete those. xtool does not compile .xcstrings files: if the project has one, move its translations into the .strings files.
3. Add each .lproj folder to resources in xtool.yml, for example "- Localization/fr.lproj", so that it lands at the root of the app.
4. Write what a native speaker would expect in an iPhone app: Apple's usual words for common buttons, the informal or formal tone the app already has, short labels. Keep the placeholders, in an order that suits the language. Use %1$@ and %2$@ when the order changes.
5. Check with see_preview, passing language, that the main screens are translated and that nothing is cut off, starting with the longest language. Then call build_app.

End with a short summary and the texts you were unsure about.`,
  });
}

export function askAboutSelection() {
  const { project, active } = st();
  const selection = mainSelection();
  if (!project || !active) return;
  openAssistant();
  if (!selection || !selection.text.trim()) return;
  const text = selection.text.length > MAX_SELECTION ? selection.text.slice(0, MAX_SELECTION) : selection.text;
  useAi.getState().attach({
    label: t("ai.attach.selection", { file: basename(active), start: selection.start, end: selection.end }),
    text: `Selected lines ${selection.start}-${selection.end} of ${relative(project.root, active)}:\n${fence(text)}`,
  });
}
