import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { LoadReply, LoadRequest } from "./preview/tasks";
import type {
  AiKeyStatus,
  AiProvider,
  AiRequest,
  AssetCatalog,
  BuildAction,
  CloneSource,
  Configuration,
  Destination,
  Device,
  DeviceApp,
  Diagnostic,
  Entry,
  FoundProjects,
  GitBlame,
  GitBranch,
  GitCommit,
  GitStash,
  GitStatus,
  HistoryEntry,
  InstallRecord,
  NewPicture,
  PackageInfo,
  PackageRule,
  ProjectConfig,
  ProjectInfo,
  ProjectSymbol,
  SearchHit,
  SearchOptions,
  Settings,
  Shade,
  ToolComponent,
  XcodeSummary,
} from "./types";
import { mockInvoke, mockOn } from "./mock";

export const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  return isTauri ? invoke<T>(cmd, args) : mockInvoke<T>(cmd, args);
}

export type WebInput = { kind: "tap"; x: number; y: number } | { kind: "scroll"; x: number; y: number; dx: number; dy: number } | { kind: "key"; key: string; code: string; vk: number; text: string | null };

export const api = {
  readDir: (path: string) => call<Entry[]>("read_dir", { path }),
  readTextFile: (path: string) => call<string>("read_text_file", { path }),
  writeTextFile: (path: string, contents: string) => call<void>("write_text_file", { path, contents }),
  historyList: (path: string) => call<HistoryEntry[]>("history_list", { path }),
  historyRead: (path: string, id: string) => call<string>("history_read", { path, id }),
  createFile: (path: string) => call<void>("create_file", { path }),
  createDir: (path: string) => call<void>("create_dir", { path }),
  renamePath: (from: string, to: string) => call<void>("rename_path", { from, to }),
  deletePath: (path: string) => call<void>("delete_path", { path }),
  duplicatePath: (path: string) => call<string>("duplicate_path", { path }),
  importPaths: (sources: string[], dir: string) => call<string[]>("import_paths", { sources, dir }),
  movePath: (from: string, dir: string) => call<string>("move_path", { from, dir }),
  pathExists: (path: string) => call<boolean>("path_exists", { path }),
  searchProject: (root: string, query: string, options: SearchOptions) => call<SearchHit[]>("search_project", { root, query, options }),
  listFiles: (root: string) => call<string[]>("list_files", { root }),
  projectSymbols: (root: string) => call<ProjectSymbol[]>("project_symbols", { root }),
  listSources: (root: string) => call<{ path: string; stamp: string }[]>("list_sources", { root }),
  replaceInFile: (path: string, query: string, replacement: string, options: SearchOptions) =>
    call<number>("replace_in_file", { path, query, replacement, options }),
  setLanguage: (language: string) => call<void>("set_language", { language }),

  gitStatus: (root: string) => call<GitStatus>("git_status", { root }),
  gitOriginal: (root: string, path: string) => call<string | null>("git_original", { root, path }),
  gitStage: (root: string, paths: string[], stage: boolean) => call<void>("git_stage", { root, paths, stage }),
  gitDiscard: (root: string, paths: string[]) => call<void>("git_discard", { root, paths }),
  gitCommit: (root: string, message: string, everything: boolean) => call<string>("git_commit", { root, message, everything }),
  gitInit: (root: string) => call<void>("git_init", { root }),
  gitBranches: (root: string) => call<GitBranch[]>("git_branches", { root }),
  gitSwitch: (root: string, name: string, create: boolean) => call<void>("git_switch", { root, name, create }),
  gitSync: (root: string, op: "fetch" | "pull" | "push") => call<string>("git_sync", { root, op }),
  gitLog: (root: string, limit: number) => call<GitCommit[]>("git_log", { root, limit }),
  gitBlame: (root: string, path: string, contents: string | null) => call<GitBlame | null>("git_blame", { root, path, contents }),
  packageInfo: (root: string) => call<PackageInfo>("package_info", { root }),
  packageAdd: (root: string, request: { url: string; rule: PackageRule; value: string; product: string; target: string }) => call<void>("package_add", { root, request }),
  packageRemove: (root: string, identity: string) => call<void>("package_remove", { root, identity }),
  packageSuggest: (url: string) => call<string>("package_suggest", { url }),
  gitStashes: (root: string) => call<GitStash[]>("git_stashes", { root }),
  gitStash: (root: string, op: "push" | "apply" | "pop" | "drop", index: number | null, message: string) => call<void>("git_stash", { root, op, index, message }),

  createProject: (options: { template: string; name: string; organizationId: string; location: string }) =>
    call<ProjectInfo>("create_project", { options }),
  openProject: (path: string) => call<ProjectInfo>("open_project", { path }),
  findProjects: (path: string) => call<FoundProjects>("find_projects", { path }),
  xcodeInspect: (path: string, target: string | null) => call<XcodeSummary>("xcode_inspect", { path, target }),
  xcodeImport: (path: string, target: string | null) => call<ProjectInfo>("xcode_import", { path, target }),
  widgetAdd: (root: string, request: { name: string; design: string; families: string[] }) => call<{ file: string }>("widget_add", { root, request }),
  cloneRead: (text: string) => call<CloneSource | null>("clone_read", { text }),
  cloneStart: (text: string, location: string) => call<string>("clone_start", { text, location }),
  cloneCancel: () => call<void>("clone_cancel"),
  projectTrusted: (root: string) => call<boolean>("project_trusted", { root }),
  trustProject: (root: string) => call<void>("trust_project", { root }),
  defaultProjectsDir: () => call<string>("default_projects_dir"),
  readProjectConfig: (root: string) => call<ProjectConfig>("read_project_config", { root }),
  writeProjectConfig: (root: string, config: ProjectConfig) => call<void>("write_project_config", { root, config }),
  setProjectIcon: (root: string, pngBase64: string) => call<string>("set_project_icon", { root, pngBase64 }),
  assetCatalogs: (root: string) => call<AssetCatalog[]>("asset_catalogs", { root }),
  assetCreate: (root: string) => call<string>("asset_create", { root }),
  assetColor: (root: string, set: string, light: Shade, dark: Shade | null, fresh: boolean) => call<void>("asset_color", { root, set, light, dark, fresh }),
  assetImage: (root: string, set: string, template: boolean, pictures: NewPicture[], fresh: boolean) => call<void>("asset_image", { root, set, template, pictures, fresh }),
  readImageDataUrl: (path: string) => call<string>("read_image_data_url", { path }),
  canvasFetch: (root: string, request: LoadRequest) => call<LoadReply>("canvas_fetch", { root, request }),
  canvasResource: (root: string, name: string) => call<string | null>("canvas_resource", { root, name }),
  canvasMedia: (root: string, url: string) => call<string | null>("canvas_media", { root, url }),
  canvasWebOpen: (root: string, request: { url: string | null; html: string | null; width: number; height: number; dark: boolean }) => call<number>("canvas_web_open", { root, request }),
  canvasWebLoad: (id: number, url: string | null, html: string | null) => call<void>("canvas_web_load", { id, url, html }),
  canvasWebSize: (id: number, width: number, height: number) => call<void>("canvas_web_size", { id, width, height }),
  canvasWebInput: (id: number, input: WebInput) => call<void>("canvas_web_input", { id, input }),
  canvasWebClose: (id: number) => call<void>("canvas_web_close", { id }),
  canvasTile: (z: number, x: number, y: number) => call<ArrayBuffer>("canvas_tile", { z, x, y }),
  previewPrepare: () => call<{ root: string; bundleId: string }>("preview_prepare"),
  previewConnect: (udid: string) => call<{ session: number; hello: string }>("preview_connect", { udid }),
  previewSend: (message: string) => call<void>("preview_send", { message }),
  previewDisconnect: () => call<void>("preview_disconnect"),
  iphoneScreenshot: (udid: string, name: string, os: string | null) => call<string>("iphone_screenshot", { udid, name, os }),
  mirrorStart: (udid: string, os: string | null) => call<number>("mirror_start", { udid, os }),
  mirrorStop: (id: number) => call<void>("mirror_stop", { id }),
  dapStart: (root: string) => call<{ session: number; program: string }>("dap_start", { root }),
  dapStartPhone: (root: string, udid: string) => call<{ session: number; program: string; commands: string[] }>("dap_start_phone", { root, udid }),
  dapSend: (message: string) => call<void>("dap_send", { message }),
  dapStop: () => call<void>("dap_stop"),

  getSettings: () => call<Settings>("get_settings"),
  saveSettings: (settings: Settings) => call<void>("save_settings", { settings }),
  removeRecent: (path: string) => call<void>("remove_recent", { path }),

  checkToolchain: () => call<ToolComponent[]>("check_toolchain"),
  runFixAction: (id: string) => call<void>("run_fix_action", { id }),
  runSetupTask: (id: string) => call<number>("run_setup_task", { id }),
  installSdk: (path: string) => call<number>("install_sdk", { path }),
  listWslDistros: () => call<string[]>("list_wsl_distros"),
  wslWarmup: () => call<number>("wsl_warmup"),

  listDevices: () => call<Device[]>("list_devices"),
  wslDeviceCheck: () => call<string>("wsl_device_check"),
  deviceLogStart: (udid: string, process: string | null) => call<number>("device_log_start", { udid, process }),
  deviceLogStop: () => call<void>("device_log_stop"),
  deviceApps: (udid: string) => call<DeviceApp[]>("device_apps", { udid }),
  deviceAppAction: (udid: string, bundleId: string, action: "launch" | "uninstall") =>
    call<string>("device_app_action", { udid, bundleId, action }),
  listInstalls: () => call<InstallRecord[]>("list_installs"),
  recordInstall: (udid: string, deviceName: string, projectRoot: string | null, appPath: string | null) =>
    call<InstallRecord>("record_install", { udid, deviceName, projectRoot, appPath }),
  forgetInstall: (udid: string, bundleId: string) => call<void>("forget_install", { udid, bundleId }),

  startBuild: (request: { root: string; action: BuildAction; configuration: Configuration; destination: Destination; filter?: string }) =>
    call<number>("start_build", { request }),
  installApp: (udid: string, path: string) => call<number>("install_app", { udid, path }),
  lspStart: (root: string) => call<{ mode: string; server: string }>("lsp_start", { root }),
  lspSend: (message: string) => call<void>("lsp_send", { message }),
  lspStop: () => call<void>("lsp_stop"),
  ptyOpen: (shell: string, cwd: string | null, cols: number, rows: number) =>
    call<{ id: number; title: string }>("pty_open", { shell, cwd, cols, rows }),
  ptyWrite: (id: number, data: string) => call<void>("pty_write", { id, data }),
  ptyResize: (id: number, cols: number, rows: number) => call<void>("pty_resize", { id, cols, rows }),
  ptyKill: (id: number) => call<void>("pty_kill", { id }),
  quitApp: () => call<void>("quit_app"),
  vibrancySupported: () => call<boolean>("vibrancy_supported"),
  setWindowMaterial: (material: string) => call<boolean>("set_window_material", { material }),
  setUiScale: (percent: number) => call<void>("set_ui_scale", { percent }),
  systemTheme: () => call<"dark" | "light">("system_theme"),
  stopTask: () => call<boolean>("stop_task"),
  aiKeys: () => call<AiKeyStatus>("ai_keys"),
  aiSetKey: (provider: AiProvider, key: string) => call<void>("ai_set_key", { provider, key }),
  aiModels: (provider: AiProvider, url: string | null) => call<string[]>("ai_models", { provider, url }),
  aiSend: (request: AiRequest) => call<void>("ai_send", { request }),
  aiCancel: (chat: string) => call<void>("ai_cancel", { chat }),
  aiAnswer: (id: number, answer: { text: string; failed?: boolean; image?: string | null; changed?: string[] }) => call<void>("ai_answer", { id, answer }),
  canvasShot: (area: { x: number; y: number; width: number; height: number; scale: number }) => call<string>("canvas_shot", area),
  aiReset: (chat: string) => call<void>("ai_reset", { chat }),
  sendTaskInput: (text: string) => call<void>("send_task_input", { text }),
};

export interface TaskStartEvent {
  taskId: number;
  label: string;
  command: string;
}
export interface TaskOutputEvent {
  taskId: number;
  stream: "stdout" | "stderr";
  lines: string[];
}
export type TaskDiagnosticEvent = Diagnostic & { taskId: number };
export interface TaskExitEvent {
  taskId: number;
  code: number | null;
  success: boolean;
  cancelled: boolean;
  durationMs: number;
}

export async function on<T>(event: string, handler: (payload: T) => void): Promise<UnlistenFn> {
  if (isTauri) return listen<T>(event, (e) => handler(e.payload));
  return mockOn(event, handler as (payload: unknown) => void);
}

export function errorMessage(e: unknown): string {
  if (typeof e === "string") return e;
  if (e instanceof Error) return e.message;
  return JSON.stringify(e);
}
