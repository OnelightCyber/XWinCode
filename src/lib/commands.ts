import { openProjectDialog } from "../components/Welcome";
import { t, type TKey } from "../i18n";
import { askAboutSelection, fixWithAi } from "./ai";
import { requestClose } from "./appWindow";
import { clearBreakpoints, debugContinue, debugStepIn, debugStepOut, debugStepOver, runOrDebug, startDebugging, stopDebugging, toggleBreakpoint, useDebug } from "./debugger";
import { openAssets } from "./assets";
import { api, errorMessage } from "./ipc";
import { useStore } from "./store";
import type { BuildAction } from "./types";

export interface Command {
  id: string;
  readonly label: string;
  readonly group: string;
  readonly shortcut?: string;
  readonly defaultShortcut?: string;
  needsProject?: boolean;
  run: () => void;
}

const st = () => useStore.getState();
const build = (a: BuildAction) => () => void st().build(a);

async function syncXcode() {
  const root = st().project?.root;
  if (!root) return;
  const found = await api.findProjects(root).catch(() => null);
  if (found?.projects.length) useStore.setState({ found: { projects: found.projects, packages: [] }, sheet: "xcode" });
  else st().toast("info", t("xc.none"));
}

function cmd(
  id: string,
  label: TKey,
  group: TKey,
  run: () => void,
  extra: { shortcut?: string; needsProject?: boolean } = {},
): Command {
  return {
    id,
    get label() {
      return t(label);
    },
    get group() {
      return t(group);
    },
    get shortcut() {
      const own = st().settings?.shortcuts?.[id];
      return own === undefined ? extra.shortcut : own || undefined;
    },
    defaultShortcut: extra.shortcut,
    needsProject: extra.needsProject,
    run,
  };
}

export const commands: Record<string, Command> = {
  newProject: cmd("newProject", "cmd.newProject", "group.file", () => st().openSheet("newProject"), { shortcut: "Ctrl+Shift+N" }),
  newFile: cmd("newFile", "cmd.newFile", "group.file", () => window.dispatchEvent(new Event("xwc:new-file")), { shortcut: "Ctrl+N", needsProject: true }),
  openProject: cmd("openProject", "cmd.openProject", "group.file", () => void openProjectDialog(), { shortcut: "Ctrl+O" }),
  cloneProject: cmd("cloneProject", "cmd.cloneProject", "group.file", () => st().openSheet("clone")),
  syncXcode: cmd("syncXcode", "cmd.syncXcode", "group.file", () => void syncXcode(), { needsProject: true }),
  addWidget: cmd("addWidget", "cmd.addWidget", "group.file", () => st().project?.kind === "iosApp" && st().openSheet("widget"), { needsProject: true }),
  assets: cmd("assets", "cmd.assets", "group.file", () => void openAssets().catch((e) => st().toast("error", errorMessage(e))), { needsProject: true }),
  appIcon: cmd("appIcon", "cmd.appIcon", "group.file", () => st().project?.kind === "iosApp" && st().openSheet("icon"), { needsProject: true }),
  closeProject: cmd("closeProject", "cmd.closeProject", "group.file", () => void st().closeProject(), { needsProject: true }),
  save: cmd("save", "cmd.save", "group.file", () => void st().save(st().sideFocus && st().side ? st().side! : undefined, { format: true }), { shortcut: "Ctrl+S", needsProject: true }),
  saveAll: cmd("saveAll", "cmd.saveAll", "group.file", () => void st().saveAll(), { shortcut: "Ctrl+Alt+S", needsProject: true }),
  closeTab: cmd("closeTab", "cmd.closeTab", "group.file", () => st().active && void st().closeTab(st().active!), { shortcut: "Ctrl+W", needsProject: true }),
  quickOpen: cmd("quickOpen", "cmd.quickOpen", "group.file", () => st().openSheet("quickOpen"), { shortcut: "Ctrl+P", needsProject: true }),
  projectSettings: cmd("projectSettings", "cmd.projectSettings", "group.file", () => st().openSheet("project"), { needsProject: true }),
  quit: cmd("quit", "cmd.quit", "group.file", () => void requestClose(), { shortcut: "Alt+F4" }),

  build: cmd("build", "cmd.build", "group.product", build("build"), { shortcut: "Ctrl+B", needsProject: true }),
  run: cmd("run", "cmd.run", "group.product", () => void runOrDebug(), { shortcut: "Ctrl+R", needsProject: true }),
  test: cmd("test", "cmd.test", "group.product", build("test"), { shortcut: "Ctrl+U", needsProject: true }),
  clean: cmd("clean", "cmd.clean", "group.product", build("clean"), { shortcut: "Ctrl+Shift+K", needsProject: true }),
  archive: cmd("archive", "cmd.archive", "group.product", build("archive"), { shortcut: "Ctrl+Shift+A", needsProject: true }),
  stop: cmd("stop", "cmd.stop", "group.product", () => void (useDebug.getState().status !== "off" ? stopDebugging() : st().stop()), { shortcut: "Ctrl+." }),

  debug: cmd("debug", "cmd.debug", "group.debug", () => void startDebugging(), { needsProject: true }),
  continue: cmd("continue", "cmd.continue", "group.debug", debugContinue, { shortcut: "F5", needsProject: true }),
  stepOver: cmd("stepOver", "cmd.stepOver", "group.debug", debugStepOver, { shortcut: "F10", needsProject: true }),
  stepIn: cmd("stepIn", "cmd.stepIn", "group.debug", debugStepIn, { shortcut: "F11", needsProject: true }),
  stepOut: cmd("stepOut", "cmd.stepOut", "group.debug", debugStepOut, { shortcut: "Shift+F11", needsProject: true }),
  toggleBreakpoint: cmd(
    "toggleBreakpoint",
    "cmd.toggleBreakpoint",
    "group.debug",
    () => {
      const s = st();
      if (s.active && /\.swift$/i.test(s.active)) toggleBreakpoint(s.active, s.cursor.line);
    },
    { shortcut: "F9", needsProject: true },
  ),
  clearBreakpoints: cmd("clearBreakpoints", "cmd.clearBreakpoints", "group.debug", () => clearBreakpoints(), { needsProject: true }),

  toggleNavigator: cmd("toggleNavigator", "cmd.toggleNavigator", "group.view", () => st().toggle("navigator"), { shortcut: "Ctrl+0" }),
  toggleDebug: cmd("toggleDebug", "cmd.toggleDebug", "group.view", () => st().toggle("debugArea"), { shortcut: "Ctrl+Shift+Y" }),
  toggleInspector: cmd("toggleInspector", "cmd.toggleInspector", "group.view", () => st().toggle("inspector"), { shortcut: "Ctrl+Alt+0" }),
  toggleAssistant: cmd("toggleAssistant", "cmd.toggleAssistant", "group.view", () => st().toggle("assistant"), { shortcut: "Ctrl+Shift+I", needsProject: true }),
  askAssistant: cmd("askAssistant", "cmd.askAssistant", "group.view", () => askAboutSelection(), { needsProject: true }),
  describeApp: cmd("describeApp", "cmd.describeApp", "group.file", () => st().openSheet("describe")),
  translateApp: cmd("translateApp", "cmd.translateApp", "group.product", () => st().project?.kind === "iosApp" && st().openSheet("translate"), { needsProject: true }),
  fixWithAi: cmd("fixWithAi", "cmd.fixWithAi", "group.product", () => void fixWithAi(st().diagnostics.filter((d) => d.severity === "error")), { needsProject: true }),
  library: cmd("library", "cmd.library", "group.view", () => st().openSheet("library"), { shortcut: "Ctrl+Shift+L", needsProject: true }),
  canvas: cmd("canvas", "cmd.canvas", "group.view", () => st().toggleCanvas(), { shortcut: "Ctrl+Alt+Enter", needsProject: true }),
  splitEditor: cmd("splitEditor", "cmd.splitEditor", "group.view", () => (st().side ? st().closeBeside() : void st().openBeside()), { shortcut: "Ctrl+\\", needsProject: true }),

  navProject: cmd("navProject", "cmd.navProject", "group.navigate", () => st().setNavTab("project"), { shortcut: "Ctrl+1" }),
  findInProject: cmd(
    "findInProject",
    "cmd.findInProject",
    "group.navigate",
    () => {
      st().setNavTab("search");
      window.dispatchEvent(new Event("xwc:focus-search"));
    },
    { shortcut: "Ctrl+Shift+F", needsProject: true },
  ),
  navGit: cmd("navGit", "cmd.navGit", "group.navigate", () => st().setNavTab("git"), { shortcut: "Ctrl+2", needsProject: true }),
  navIssues: cmd("navIssues", "cmd.navIssues", "group.navigate", () => st().setNavTab("issues"), { shortcut: "Ctrl+5" }),
  navTests: cmd("navTests", "cmd.navTests", "group.navigate", () => st().setNavTab("tests"), { shortcut: "Ctrl+6", needsProject: true }),
  nextTab: cmd("nextTab", "cmd.nextTab", "group.navigate", () => cycleTab(1), { shortcut: "Ctrl+Tab" }),
  prevTab: cmd("prevTab", "cmd.prevTab", "group.navigate", () => cycleTab(-1), { shortcut: "Ctrl+Shift+Tab" }),

  newTerminal: cmd("newTerminal", "cmd.newTerminal", "group.terminal", () => st().addTerminal(), { shortcut: "Ctrl+Shift+T" }),
  deviceConsole: cmd("deviceConsole", "cmd.deviceConsole", "group.window", () => st().setDebugTab("device"), { shortcut: "Ctrl+Shift+C", needsProject: true }),
  devices: cmd("devices", "cmd.devices", "group.window", () => st().openSheet("devices"), { shortcut: "Ctrl+Shift+2" }),
  settings: cmd("settings", "cmd.settings", "group.window", () => st().openSheet("settings"), { shortcut: "Ctrl+," }),
  tools: cmd("tools", "cmd.tools", "group.window", () => st().openSheet("settings", "tools")),

  commandPalette: cmd("commandPalette", "cmd.commandPalette", "group.help", () => st().openSheet("commands"), { shortcut: "Ctrl+Shift+P" }),
  shortcuts: cmd("shortcuts", "cmd.shortcuts", "group.help", () => st().openSheet("settings", "shortcuts")),
  checkUpdates: cmd("checkUpdates", "cmd.checkUpdates", "group.help", () => void st().checkForUpdate(true)),
  about: cmd("about", "cmd.about", "group.help", () => st().openSheet("settings", "about")),
};

function cycleTab(dir: 1 | -1) {
  const { tabs, active, setActive } = st();
  if (!tabs.length) return;
  const i = tabs.findIndex((p) => p === active);
  setActive(tabs[(i + dir + tabs.length) % tabs.length]);
}

const ALIASES: Record<string, string> = { "Ctrl+Shift+O": "quickOpen", "Shift+F5": "stop" };
const MODIFIERS = new Set(["Control", "Shift", "Alt", "Meta", "AltGraph", "CapsLock"]);
let recording = false;

export function setShortcutRecording(on: boolean) {
  recording = on;
}

function keyName(e: KeyboardEvent): string | null {
  if (MODIFIERS.has(e.key)) return null;
  const digit = /^(?:Digit|Numpad)(\d)$/.exec(e.code)?.[1];
  if (digit !== undefined) return digit;
  if (e.key.length === 1 && /[a-z]/i.test(e.key)) return e.key.toUpperCase();
  if (e.code === "Backslash") return "\\";
  if (e.code === "Period" || e.key === ".") return ".";
  if (e.code === "Comma" || e.key === ",") return ",";
  if (e.key === " ") return "Space";
  if (e.key.length === 1) return e.key.toUpperCase();
  return e.key;
}

export function comboOf(e: KeyboardEvent): string | null {
  const key = keyName(e);
  if (!key) return null;
  return [e.ctrlKey || e.metaKey ? "Ctrl" : "", e.altKey ? "Alt" : "", e.shiftKey ? "Shift" : "", key].filter(Boolean).join("+");
}

export const isBindable = (combo: string) => /^(Ctrl|Alt)\+/.test(combo) || /^(Shift\+)?F\d{1,2}$/.test(combo);

function match(e: KeyboardEvent): string | null {
  const combo = comboOf(e);
  if (!combo || !isBindable(combo)) return null;
  const map = new Map<string, string>();
  for (const c of Object.values(commands)) {
    const s = c.shortcut;
    if (s && !map.has(s)) map.set(s, c.id);
  }
  let id: string | undefined = map.get(combo) ?? ALIASES[combo];
  if (!id && e.shiftKey) {
    const loose = combo.replace("Shift+", "");
    if (/[^A-Za-z0-9]$/.test(loose)) id = map.get(loose);
  }
  if (id === "continue" && useDebug.getState().status !== "paused") return "run";
  return id ?? null;
}

export function handleKeydown(e: KeyboardEvent) {
  if (recording) return;
  if (e.key === "Escape") {
    const s = st();
    if (s.sheet && !document.querySelector(".menu")) {
      e.preventDefault();
      e.stopPropagation();
      s.openSheet(null);
    }
    return;
  }
  const id = match(e);
  if (!id) {
    if ((e.ctrlKey && (e.key === "r" || e.key === "R" || e.key === "p" || e.key === "j")) || e.key === "F5" || e.key === "F7" || e.key === "F10" || e.key === "F11") e.preventDefault();
    return;
  }
  if (id === "deviceConsole" && (e.target as Element | null)?.closest?.(".terminal-host")) return;
  const command = commands[id];
  e.preventDefault();
  e.stopPropagation();
  if (command.needsProject && !st().project) return;
  command.run();
}
