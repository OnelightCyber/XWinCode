export type ProjectKind = "iosApp" | "executable" | "library" | "unknown";

export interface ProjectInfo {
  root: string;
  name: string;
  kind: ProjectKind;
  bundleId: string | null;
}

export interface RecentProject {
  path: string;
  name: string;
  kind: ProjectKind;
  openedAt: string;
}

export type ThemePref = "system" | "dark" | "light";
export type Material = "mica" | "mica-alt" | "acrylic" | "none";
export type EditorTheme = "mono" | "xcode";
export type EditorFont = "geist-mono" | "jetbrains-mono" | "cascadia" | "consolas";
export type CursorStyle = "line" | "block" | "underline";
export type ShellPref = "auto" | "powershell" | "cmd" | "wsl";
export type IosConnection = "auto" | "usb" | "network";

export interface Settings {
  recentProjects: RecentProject[];
  wslDistro: string | null;
  editorFontSize: number;
  minimap: boolean;
  wordWrap: boolean;
  autoSave: boolean;
  organizationId: string;
  theme: ThemePref;
  language: string;
  material: Material;
  uiScale: number;
  reduceMotion: boolean;
  reopenLastProject: boolean;
  projectsDir: string | null;

  editorTheme: EditorTheme;
  editorFont: EditorFont;
  editorLineHeight: number;
  fontLigatures: boolean;
  tabSize: number;
  insertSpaces: boolean;
  lineNumbers: boolean;
  indentGuides: boolean;
  stickyScroll: boolean;
  smoothCaret: boolean;
  inlineBlame: boolean;
  cursorStyle: CursorStyle;
  formatOnSave: boolean;

  terminalShell: ShellPref;
  terminalFontSize: number;
  terminalCursorBlink: boolean;

  defaultConfiguration: Configuration;
  clearConsoleOnBuild: boolean;
  showBuildHud: boolean;
  autoShowDebug: boolean;

  warmWsl: boolean;
  iosConnection: IosConnection;
  autoUpdate: boolean;

  aiProvider: AiProvider;
  aiModels: Record<string, string>;
  aiLocalUrl: string;
  aiCustomUrl: string;
  aiEffort: AiEffort;

  shortcuts: Record<string, string>;
}

export type AiProvider = "claude" | "openai" | "gemini" | "mistral" | "deepseek" | "xai" | "groq" | "openrouter" | "local" | "custom";
export type AiEffort = "low" | "medium" | "high" | "xhigh" | "max";

export interface AiUsage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

export interface AiKeyStatus {
  keys: string[];
  claudeEnv: boolean;
}

export interface AiRequest {
  chat: string;
  provider: AiProvider;
  model: string;
  effort: AiEffort;
  url: string | null;
  root: string;
  text: string;
  context: string | null;
  auto: boolean;
}

export type AiEvent =
  | { kind: "text"; chat: string; text: string }
  | { kind: "thinking"; chat: string; text: string }
  | { kind: "tool"; chat: string; name: string; detail: string }
  | { kind: "edit"; chat: string; path: string; original: string | null; proposed: string }
  | { kind: "ask"; chat: string; id: number; name: string; input: Record<string, unknown> }
  | { kind: "done"; chat: string; stop: "end" | "refusal" | "maxTokens" | "steps"; model: string; usage: AiUsage }
  | { kind: "error"; chat: string; message: string };

export interface Entry {
  name: string;
  path: string;
  isDir: boolean;
}

export interface HistoryEntry {
  id: string;
  time: number;
  size: number;
}

export interface SearchHit {
  path: string;
  line: number;
  column: number;
  text: string;
}

export interface SearchOptions {
  caseSensitive: boolean;
  wholeWord: boolean;
  regex: boolean;
}

export interface ProjectSymbol {
  name: string;
  kind: string;
  path: string;
  line: number;
}

export interface Diagnostic {
  file: string | null;
  line: number;
  column: number;
  severity: "error" | "warning" | "note";
  message: string;
}

export interface Device {
  udid: string;
  name: string;
  productType: string | null;
  osVersion: string | null;
  deviceClass: string | null;
  connection: string;
}

export type Destination =
  | { kind: "local" }
  | { kind: "anyIos" }
  | { kind: "device"; udid: string; name: string };

export type Configuration = "debug" | "release";

export type BuildAction = "build" | "run" | "test" | "clean" | "archive" | "resolve" | "update";

export interface PackageDep {
  identity: string;
  name: string;
  location: string;
  local: boolean;
  direct: boolean;
  requirement: string;
  version: string | null;
  branch: string | null;
  revision: string | null;
}

export interface PackageInfo {
  manifest: boolean;
  resolved: boolean;
  dependencies: PackageDep[];
  targets: string[];
}

export type PackageRule = "from" | "minor" | "exact" | "branch" | "revision";

export interface ToolAction {
  id: string;
  label: string;
}

export interface ToolComponent {
  id: string;
  name: string;
  group: "windows" | "ios";
  status: "ok" | "missing" | "warning";
  version: string | null;
  detail: string;
  actions: ToolAction[];
}

export type TaskStatus = "running" | "succeeded" | "failed" | "cancelled";

export interface TaskTarget {
  root: string;
  ios: boolean;
  udid?: string;
  deviceName?: string;
}

export interface TaskState {
  id: number;
  label: string;
  command: string;
  action: BuildAction | "install" | "setup";
  status: TaskStatus;
  startedAt: number;
  durationMs?: number;
  exitCode?: number | null;
  target?: TaskTarget;
}

export interface DeviceApp {
  bundleId: string;
  name: string;
  version: string | null;
  build: string | null;
  signer: string | null;
}

export interface InstallRecord {
  udid: string;
  deviceName: string;
  bundleId: string;
  appName: string;
  projectRoot: string | null;
  installedAt: string;
  expiresAt: string | null;
}

export type GitFileStatus = "modified" | "added" | "deleted" | "renamed" | "untracked" | "conflict";

export interface GitFile {
  path: string;
  status: GitFileStatus;
  staged: boolean;
  unstaged: boolean;
  origin: string | null;
}

export interface GitStatus {
  available: boolean;
  locked: boolean;
  repo: boolean;
  head: string | null;
  branch: string | null;
  upstream: string | null;
  ahead: number;
  behind: number;
  files: GitFile[];
}

export interface GitBranch {
  name: string;
  current: boolean;
  remote: boolean;
}

export interface GitBlame {
  commits: { hash: string; author: string; time: number; summary: string }[];
  lines: number[];
}

export interface GitStash {
  index: number;
  message: string;
  time: number;
}

export interface GitCommit {
  hash: string;
  short: string;
  subject: string;
  author: string;
  time: number;
}

export interface ProjectConfig {
  bundleId: string;
  displayName: string;
  version: string;
  build: string;
  permissions: Record<string, string>;
  icon?: string | null;
  minIos: string | null;
  devices: "iphone" | "ipad" | "universal" | null;
  orientations: string[] | null;
  appearance: "automatic" | "light" | "dark" | null;
  backgroundModes: string[];
  capabilities: string[];
  appGroups: string[];
  associatedDomains: string[];
}

export interface DeviceLine {
  id: number;
  time: string;
  process: string;
  level: "error" | "warning" | "info" | "debug";
  message: string;
}

export interface LogLine {
  id: number;
  stream: "stdout" | "stderr" | "system";
  text: string;
  severity?: "error" | "warning" | "note";
}

export interface CloneSource {
  url: string;
  branch: string | null;
  name: string;
}

export interface FoundProjects {
  packages: string[];
  projects: string[];
}

export type XcodeNote = "asset" | "color" | "coredata" | "duplicate" | "entitlements" | "minimum" | "objc" | "outside" | "package" | "plural" | "pods" | "script" | "storyboard" | "target" | "vector";

export interface XcodeSummary {
  project: string;
  root: string;
  targets: string[];
  target: string;
  bundleId: string;
  minIos: string;
  swiftFiles: number;
  images: number;
  colors: number;
  languages: string[];
  packages: string[];
  modules: string[];
  extensions: string[];
  notes: { code: XcodeNote; items: string[] }[];
  imported: boolean;
}

export type Shade = [number, number, number, number];

export interface AssetColor {
  name: string;
  path: string;
  light: Shade | null;
  dark: Shade | null;
}

export interface AssetImage {
  name: string;
  path: string;
  template: boolean;
  pictures: { path: string; scale: number }[];
}

export interface AssetCatalog {
  path: string;
  name: string;
  colors: AssetColor[];
  images: AssetImage[];
}

export interface NewPicture {
  scale: number;
  data: string | null;
}
