import type { Entry, Settings } from "./types";

const ROOT = "C:\\Users\\dev\\XWinCode Projects\\HelloApp";

let mockPages = 0;

function mockPage({ url, width, height, dark }: { url: string | null; width: number; height: number; dark: boolean }): string {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width);
  canvas.height = Math.round(height);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = dark ? "#111" : "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#f05138";
  ctx.fillRect(0, 0, canvas.width, 56);
  ctx.fillStyle = "#fff";
  ctx.font = "600 17px sans-serif";
  ctx.fillText(url ?? "HTML", 16, 34);
  return canvas.toDataURL("image/jpeg", 0.8).split(",")[1];
}

async function mockTile(z: number, x: number, y: number): Promise<ArrayBuffer> {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = (x + y) % 2 ? "#f2efe9" : "#eae6dd";
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = "#aad3df";
  ctx.fillRect(0, 150 + ((x * 37) % 60), 256, 26);
  ctx.fillStyle = "#c8e6b4";
  ctx.fillRect(20 + ((y * 53) % 90), 24, 84, 60);
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 9;
  ctx.strokeRect(-6, -6, 134, 134);
  ctx.fillStyle = "#8a8578";
  ctx.font = "13px sans-serif";
  ctx.fillText(`${z}/${x}/${y}`, 136, 28);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done));
  return blob!.arrayBuffer();
}

function mockCatalogs() {
  const found = new Map<string, { path: string; name: string; colors: { name: string; path: string; light: number[] | null; dark: number[] | null }[]; images: { name: string; path: string; template: boolean; pictures: { path: string; scale: number }[] }[] }>();
  for (const [file, text] of Object.entries(files)) {
    const m = /^(.*\\([^\\]+\.xcassets))\\(?:(.+)\.(colorset|imageset)\\)?Contents\.json$/.exec(file);
    if (!m) continue;
    const catalog = found.get(m[1]) ?? { path: m[1], name: m[2], colors: [], images: [] };
    found.set(m[1], catalog);
    if (!m[3]) continue;
    const doc = JSON.parse(text);
    const path = `${m[1]}\\${m[3]}.${m[4]}`;
    const name = m[3].replace(/\\/g, "/");
    if (m[4] === "colorset") {
      const part = (v: string) => (v.startsWith("0x") ? parseInt(v, 16) / 255 : Number(v));
      const read = (dark: boolean) => {
        const c = doc.colors.find((x: { appearances?: unknown }) => !!x.appearances === dark)?.color.components;
        return c ? [c.red, c.green, c.blue, c.alpha].map(part) : null;
      };
      catalog.colors.push({ name, path, light: read(false), dark: read(true) });
    } else {
      const pictures = (doc.images as { filename?: string; scale?: string }[]).filter((i) => i.filename).map((i) => ({ path: `${path}\\${i.filename}`, scale: Number(i.scale?.[0] ?? 1) }));
      catalog.images.push({ name, path, template: !!doc.properties?.["template-rendering-intent"], pictures });
    }
  }
  return [...found.values()];
}

const files: Record<string, string> = {
  [`${ROOT}\\Package.swift`]: `// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "HelloApp",
    platforms: [
        .iOS(.v17),
        .macOS(.v14),
    ],
    products: [
        .library(name: "HelloApp", targets: ["HelloApp"]),
    ],
    targets: [
        .target(name: "HelloApp"),
    ]
)
`,
  [`${ROOT}\\xtool.yml`]: "version: 1\nbundleID: com.example.HelloApp\n",
  [`${ROOT}\\Sources\\HelloApp\\Localizable.xcstrings`]: `{
  "sourceLanguage": "en",
  "strings": {
    "Built on Windows with XWinCode": {
      "localizations": {
        "fr": {
          "stringUnit": {
            "state": "translated",
            "value": "Créé sous Windows avec XWinCode"
          }
        },
        "de": {
          "stringUnit": {
            "state": "translated",
            "value": "Mit XWinCode unter Windows erstellt"
          }
        },
        "ja": {
          "stringUnit": {
            "state": "translated",
            "value": "Windows 上の XWinCode で作成"
          }
        }
      }
    },
    "Tapped %lld times": {
      "localizations": {
        "fr": {
          "stringUnit": {
            "state": "translated",
            "value": "Touché %lld fois"
          }
        },
        "de": {
          "stringUnit": {
            "state": "translated",
            "value": "%lld-mal getippt"
          }
        },
        "ja": {
          "stringUnit": {
            "state": "translated",
            "value": "%lld 回タップしました"
          }
        }
      }
    }
  },
  "version": "1.0"
}
`,
  [`${ROOT}\\Tests\\HelloAppTests\\CalculatorTests.swift`]: `import XCTest
@testable import HelloApp

final class CalculatorTests: XCTestCase {
    func testAddition() {
        XCTAssertEqual(2 + 2, 4)
    }

    func testDivision() {
        XCTAssertEqual(10 / 3, 3)
    }

    func testRounding() {
        XCTAssertEqual((2.5).rounded(), 2)
    }
}
`,
  [`${ROOT}\\Tests\\HelloAppTests\\TaskStoreTests.swift`]: `import Testing
@testable import HelloApp

@Suite struct TaskStoreTests {
    @Test("Adding a task stores it")
    func addTask() {
        #expect([1, 2].count == 2)
    }

    @Test func completeTask() {
        #expect(true)
    }
}

@Test func appLaunches() {
    #expect(1 + 1 == 2)
}
`,
  [`${ROOT}\\.gitignore`]: "/.build\n/xtool\n",
  [`${ROOT}\\Sources\\HelloApp\\HelloAppApp.swift`]: `import SwiftUI

@main
struct HelloAppApp: App {
    var body: some Scene {
        WindowGroup {
            ContentView()
        }
    }
}
`,
  [`${ROOT}\\Sources\\HelloApp\\ContentView.swift`]: `import SwiftUI

/// Main screen of the app.
struct ContentView: View {
    @State private var taps = 0
    let title: String = "Built on Windows with XWinCode"

    var body: some View {
        VStack(spacing: 24) {
            Image(systemName: "hammer.fill")
                .font(.system(size: 56))
                .foregroundStyle(.tint)

            Text(title)
                .font(.title2.bold())
                .multilineTextAlignment(.center)

            Button {
                taps += 1
            } label: {
                Label("Tapped \\(taps) times", systemImage: "hand.tap")
            }
            .buttonStyle(.borderedProminent)
        }
        .padding()
    }
}

#Preview {
    ContentView()
}
`,
  [`${ROOT}\\Sources\\HelloApp\\AnimDemo.swift`]: `import SwiftUI

struct AnimDemo: View {
    @State private var expanded = false
    @State private var liked = false

    var body: some View {
        VStack(spacing: 28) {
            RoundedRectangle(cornerRadius: expanded ? 40 : 18)
                .fill(Color("Brand"))
                .frame(width: expanded ? 260 : 120, height: expanded ? 170 : 120)
                .animation(.spring(bounce: 0.4), value: expanded)
            Button(expanded ? "Shrink" : "Grow") {
                expanded.toggle()
            }
            .buttonStyle(.borderedProminent)
            Button {
                withAnimation(.bouncy) {
                    liked.toggle()
                }
            } label: {
                Image(systemName: liked ? "heart.fill" : "heart")
                    .font(.system(size: 44))
                    .foregroundStyle(liked ? .red : .secondary)
            }
            if liked {
                Text("Thanks!")
                    .font(.title2.bold())
                    .transition(.scale)
            }
        }
        .padding()
    }
}

#Preview {
    AnimDemo()
}
`,
  [`${ROOT}\\Resources\\Logo.svg`]: `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="160" viewBox="0 0 240 160"><rect width="240" height="160" rx="24" fill="#0a84ff"/><circle cx="120" cy="80" r="42" fill="#ffffff"/></svg>`,
  [`${ROOT}\\Sources\\HelloApp\\Assets.xcassets\\Badge.imageset\\badge.svg`]: `<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80" viewBox="0 0 80 80"><path d="M40 6l9 20 22 2-17 15 5 22-19-11-19 11 5-22L9 28l22-2z" fill="#ff9500"/></svg>`,
  [`${ROOT}\\Sources\\HelloApp\\Assets.xcassets\\Badge.imageset\\Contents.json`]: `{ "images" : [ { "filename" : "badge.svg", "idiom" : "universal" } ], "info" : { "author" : "xcode", "version" : 1 } }`,
  [`${ROOT}\\Sources\\HelloApp\\Assets.xcassets\\Brand.colorset\\Contents.json`]: `{
  "colors" : [
    { "color" : { "color-space" : "srgb", "components" : { "alpha" : "1.000", "blue" : "0.945", "green" : "0.353", "red" : "0.369" } }, "idiom" : "universal" },
    { "appearances" : [ { "appearance" : "luminosity", "value" : "dark" } ], "color" : { "color-space" : "srgb", "components" : { "alpha" : "1.000", "blue" : "0xFF", "green" : "0x8A", "red" : "0x8C" } }, "idiom" : "universal" }
  ],
  "info" : { "author" : "xcode", "version" : 1 }
}
`,
  [`${ROOT}\\Sources\\HelloApp\\TasksView.swift`]: `import SwiftUI

struct Chore: Identifiable {
    let id = UUID()
    var title: String
    var done = false
}

struct TasksView: View {
    @State private var chores = [
        Chore(title: "Plug in the iPhone"),
        Chore(title: "Build with Ctrl+B", done: true),
        Chore(title: "Ship it"),
    ]
    @State private var notifications = true
    @State private var volume = 0.6
    @State private var name = ""

    var body: some View {
        TabView {
            NavigationStack {
                List {
                    Section("Today · \\(chores.filter { !$0.done }.count) left") {
                        ForEach($chores) { $chore in
                            Toggle(chore.title, isOn: $chore.done)
                        }
                    }
                    Section("Settings") {
                        TextField("Your name", text: $name)
                        Toggle("Notifications", isOn: $notifications)
                        Slider(value: $volume, in: 0...1)
                    }
                    Button("Add a task", systemImage: "plus") {
                        chores.append(Chore(title: name.isEmpty ? "New task" : name))
                    }
                }
                .navigationTitle("Tasks")
            }
            .tabItem { Label("Tasks", systemImage: "checklist") }

            ContentView()
                .tabItem { Label("Hello", systemImage: "hand.wave") }
        }
    }
}
`,
  [`${ROOT}\\Sources\\HelloApp\\Models\\Item.swift`]: `import Foundation

struct Item: Identifiable, Codable {
    let id: UUID
    var name: String
    var count: Int = 0
}
`,
};

let settings: Settings = {
  recentProjects: [
    { path: ROOT, name: "HelloApp", kind: "iosApp", openedAt: new Date().toISOString() },
    { path: "C:\\Users\\dev\\XWinCode Projects\\CliTool", name: "CliTool", kind: "executable", openedAt: new Date(Date.now() - 86400000).toISOString() },
    { path: "C:\\Users\\dev\\XWinCode Projects\\MathKit", name: "MathKit", kind: "library", openedAt: new Date(Date.now() - 5 * 86400000).toISOString() },
  ],
  wslDistro: null,
  editorFontSize: 13,
  minimap: false,
  wordWrap: false,
  autoSave: true,
  organizationId: "com.example",
  theme: "system",
  language: "system",
  material: "mica",
  uiScale: 100,
  reduceMotion: false,
  reopenLastProject: false,
  projectsDir: null,
  editorTheme: "mono",
  editorFont: "geist-mono",
  editorLineHeight: 1.6,
  fontLigatures: true,
  tabSize: 4,
  insertSpaces: true,
  lineNumbers: true,
  indentGuides: true,
  stickyScroll: true,
  smoothCaret: true,
  inlineBlame: true,
  cursorStyle: "line",
  formatOnSave: true,
  terminalShell: "auto",
  terminalFontSize: 12,
  terminalCursorBlink: true,
  defaultConfiguration: "debug",
  clearConsoleOnBuild: false,
  showBuildHud: true,
  autoShowDebug: true,
  warmWsl: true,
  iosConnection: "auto",
  autoUpdate: false,
  aiProvider: "claude",
  aiModels: { claude: "claude-opus-5-5" },
  aiLocalUrl: "http://localhost:11434/v1",
  aiCustomUrl: "",
  aiEffort: "high",
  shortcuts: {},
};

const aiKeys = { keys: [] as string[], claudeEnv: false };
const aiRuns = new Map<string, { cancelled: boolean }>();
const mockHistory = new Map<string, { time: number; text: string }[]>();
const mockPackages: { identity: string; name: string; location: string; requirement: string; version: string | null }[] = [
  { identity: "swift-collections", name: "swift-collections", location: "https://github.com/apple/swift-collections", requirement: 'from: "1.1.0"', version: "1.1.4" },
];
const repoName = (url: string) => (url.replace(/[\\/]+$/, "").split(/[\\/:]/).pop() ?? url).replace(/\.git$/, "");
const suggestProduct = (url: string) => {
  const name = repoName(url);
  const base = name.replace(/^swift-/, "");
  if (!/[-_]/.test(base) && !name.startsWith("swift-")) return base;
  return base
    .split(/[-_]/)
    .filter(Boolean)
    .map((p) => p[0].toUpperCase() + p.slice(1))
    .join("");
};

let answerMock: ((answer: { text: string; image?: string | null }) => void) | null = null;

async function simulateAi(request: { chat: string; root: string; text: string; auto?: boolean }) {
  const run = { cancelled: false };
  aiRuns.set(request.chat, run);
  const chat = request.chat;
  const emit = (payload: Record<string, unknown>) => !run.cancelled && mockEmit("ai://event", { chat, ...payload });
  const say = async (text: string) => {
    for (const part of text.match(/.{1,14}/gs) ?? []) {
      if (run.cancelled) return;
      emit({ kind: "text", text: part });
      await delay(18);
    }
  };
  await delay(120);
  for (const part of ["The user wants ", "a counter that ", "can be reset."]) {
    emit({ kind: "thinking", text: part });
    await delay(40);
  }
  emit({ kind: "tool", name: "read", detail: "Sources/HelloApp/ContentView.swift" });
  await delay(120);
  emit({ kind: "tool", name: "search", detail: "taps" });
  await delay(120);
  await say("I read `ContentView.swift`. The counter only goes up, so I added a **Reset** button next to it:\n\n- it sets `taps` back to 0\n- it is disabled while the count is 0\n\n");
  const path = `${ROOT}\\Sources\\HelloApp\\ContentView.swift`;
  const original = files[path] ?? "";
  const proposed = original.replace(
    /(\n\s*)(Button\()/,
    `$1Button("Reset") { taps = 0 }$1    .disabled(taps == 0)$1$2`,
  );
  emit({ kind: "edit", path, original, proposed: proposed === original ? original + "\n// reset\n" : proposed });
  emit({ kind: "edit", path: `${ROOT}\\Sources\\HelloApp\\Counter.swift`, original: null, proposed: "import Observation\n\n@Observable\nfinal class Counter {\n    var value = 0\n\n    func reset() {\n        value = 0\n    }\n}\n" });
  if (request.auto) {
    for (const [id, name] of ["see_preview", "build_app"].entries()) {
      const answer = await new Promise<{ text: string; image?: string | null }>((done) => {
        answerMock = done;
        emit({ kind: "ask", id: id + 1, name, input: name === "see_preview" ? { file: path, dark: true } : {} });
      });
      (window as unknown as { __asks?: unknown[] }).__asks = [...((window as unknown as { __asks?: unknown[] }).__asks ?? []), answer];
    }
  }
  await say(request.auto ? "The counter can be reset, the screen looks right in dark mode and the app **builds**." : "Apply the change, then run the app with `Ctrl+R`:\n\n```swift\nButton(\"Reset\") { taps = 0 }\n```\n");
  if (!run.cancelled) emit({ kind: "done", stop: "end", model: "claude-opus-5-5", usage: { input: 5210, output: 418, cacheRead: 4096, cacheWrite: 1100 } });
  aiRuns.delete(chat);
}

function children(dir: string): Entry[] {
  const seen = new Map<string, Entry>();
  for (const path of Object.keys(files)) {
    if (!path.startsWith(dir + "\\")) continue;
    const rest = path.slice(dir.length + 1);
    const [head, ...tail] = rest.split("\\");
    const full = `${dir}\\${head}`;
    if (!seen.has(head)) seen.set(head, { name: head, path: full, isDir: tail.length > 0 });
  }
  return [...seen.values()].sort((a, b) => Number(b.isDir) - Number(a.isDir) || a.name.localeCompare(b.name));
}

type Handler = (payload: unknown) => void;
const listeners = new Map<string, Set<Handler>>();

let projectConfig: Record<string, unknown> = {
  bundleId: "com.example.HelloApp",
  displayName: "Hello",
  version: "1.0",
  build: "1",
  permissions: { NSCameraUsageDescription: "Used by Hello." },
  icon: null,
  minIos: "17.0",
  devices: null,
  orientations: null,
  appearance: null,
  backgroundModes: [],
  capabilities: ["healthkit"],
  appGroups: [],
  associatedDomains: [],
};

const repo = {
  exists: true,
  head: "4f2a9c1e",
  branch: "main",
  branches: ["main", "feature/widgets"],
  ahead: 1,
  staged: new Set<string>(),
  stashes: [] as { message: string; time: number; files: Record<string, string | undefined> }[],
  committed: { ...files } as Record<string, string>,
  log: [
    { hash: "4f2a9c1e77aa", short: "4f2a9c1", subject: "Add the tasks screen", author: "Dev", time: Math.floor(Date.now() / 1000) - 5400 },
    { hash: "9b0d3e2a11bb", short: "9b0d3e2", subject: "First commit", author: "Dev", time: Math.floor(Date.now() / 1000) - 86400 * 3 },
  ],
};

function mockPattern(query: string, options: { caseSensitive?: boolean; wholeWord?: boolean; regex?: boolean } | undefined, flags: string): RegExp {
  const core = options?.regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  try {
    return new RegExp(options?.wholeWord ? `\\b(?:${core})\\b` : core, flags + (options?.caseSensitive ? "" : "i"));
  } catch (e) {
    throw `This regular expression is not valid: ${e instanceof Error ? e.message : e}`;
  }
}

function repoFiles() {
  const out: { path: string; status: string; staged: boolean; unstaged: boolean; origin: string | null }[] = [];
  for (const path of new Set([...Object.keys(files), ...Object.keys(repo.committed)])) {
    const now = files[path];
    const then = repo.committed[path];
    if (now === then) continue;
    const staged = repo.staged.has(path);
    out.push({ path, status: then === undefined ? (staged ? "added" : "untracked") : now === undefined ? "deleted" : "modified", staged, unstaged: !staged, origin: null });
  }
  return out;
}

export function mockOn(event: string, handler: Handler): () => void {
  const set = listeners.get(event) ?? new Set();
  set.add(handler);
  listeners.set(event, set);
  return () => set.delete(handler);
}

export function mockEmit(event: string, payload: unknown) {
  listeners.get(event)?.forEach((h) => h(payload));
}

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

let taskId = 0;
let logSession = 0;
let previewSession = 0;
let previewTimer: ReturnType<typeof setInterval> | null = null;

const MOCK_TESTS: { id: string; lines: string[] }[] = [
  { id: "HelloAppTests.CalculatorTests/testAddition", lines: ["Test Case 'CalculatorTests.testAddition' started", "Test Case 'CalculatorTests.testAddition' passed (0.002 seconds)"] },
  { id: "HelloAppTests.CalculatorTests/testDivision", lines: ["Test Case 'CalculatorTests.testDivision' started", "Test Case 'CalculatorTests.testDivision' passed (0.001 seconds)"] },
  {
    id: "HelloAppTests.CalculatorTests/testRounding",
    lines: [
      "Test Case 'CalculatorTests.testRounding' started",
      `${ROOT}\\Tests\\HelloAppTests\\CalculatorTests.swift:14: error: CalculatorTests.testRounding : XCTAssertEqual failed: ("3.0") is not equal to ("2.0")`,
      "Test Case 'CalculatorTests.testRounding' failed (0.004 seconds)",
    ],
  },
  { id: "HelloAppTests.TaskStoreTests/addTask()", lines: ['◇ Test "Adding a task stores it" started.', '✔ Test "Adding a task stores it" passed after 0.001 seconds.'] },
  { id: "HelloAppTests.TaskStoreTests/completeTask()", lines: ["◇ Test completeTask() started.", "✔ Test completeTask() passed after 0.001 seconds."] },
  { id: "HelloAppTests.appLaunches()", lines: ["◇ Test appLaunches() started.", "✔ Test appLaunches() passed after 0.002 seconds."] },
];

let mirrorSeq = 0;
let mirrorActive = 0;

async function mockMirror(id: number) {
  let tick = 0;
  await delay(700);
  while (mirrorActive === id) {
    const c = document.createElement("canvas");
    c.width = 390;
    c.height = 844;
    const g = c.getContext("2d")!;
    const bg = g.createLinearGradient(0, 0, 0, 844);
    bg.addColorStop(0, "#1c3d7a");
    bg.addColorStop(1, "#0b1020");
    g.fillStyle = bg;
    g.fillRect(0, 0, 390, 844);
    g.fillStyle = "#fff";
    g.font = "600 17px sans-serif";
    g.textAlign = "center";
    g.fillText("9:41", 70, 34);
    g.font = "700 30px sans-serif";
    g.fillText("HelloApp", 195, 400);
    g.font = "17px sans-serif";
    g.fillText(`Tapped ${tick} times`, 195, 440);
    g.fillRect(128, 830, 134, 5);
    mockEmit("mirror://frame", { id, data: c.toDataURL("image/png").split(",")[1] });
    tick++;
    await delay(1000);
  }
  mockEmit("mirror://end", { id, error: null });
}

async function simulateBuild(action: string, filter?: string) {
  const id = ++taskId;
  const label = action === "run" ? "Running HelloApp on the iPhone" : "Building HelloApp";
  mockEmit("task://start", { taskId: id, label, command: `xtool dev ${action === "run" ? "run" : "build"} -c debug` });
  const lines = [
    "Planning...",
    "[1/1] Planning build",
    "Building for debugging...",
    "[3/7] Compiling HelloApp HelloAppApp.swift",
    "[4/7] Compiling HelloApp ContentView.swift",
    `${ROOT.replace(/\\/g, "/").replace("C:", "/mnt/c")}/Sources/HelloApp/ContentView.swift:6:9: warning: 'title' could be declared private`,
    "[6/7] Emitting module HelloApp",
    "[7/7] Linking HelloApp",
    "Build of product 'HelloApp' complete! (4.12s)",
  ];
  if (action === "run") {
    lines.push("Installing to device: iPhone (udid: 00008110-000A1B2C3D4E5F60)", "[Signing] 100%", "[Installing] 100%", "[Verifying] 100%");
  }
  if (action === "test") {
    const re = filter ? new RegExp(filter) : null;
    for (const test of MOCK_TESTS) if (!re || re.test(test.id)) lines.push(...test.lines);
  }
  for (const line of lines) {
    await delay(220);
    mockEmit("task://output", { taskId: id, stream: "stdout", lines: [line] });
    const m = /^(.+?):(\d+):(\d+): (error|warning|note): (.*)$/.exec(line);
    if (m) {
      mockEmit("task://diagnostic", {
        taskId: id,
        file: m[1].replace("/mnt/c", "C:").replace(/\//g, "\\"),
        line: +m[2],
        column: +m[3],
        severity: m[4],
        message: m[5],
      });
    }
  }
  const failed = lines.some((l) => /\bfailed \(/.test(l));
  mockEmit("task://exit", { taskId: id, code: failed ? 1 : 0, success: !failed, cancelled: false, durationMs: 4120 });
}

async function simulateDeviceLog(session: number) {
  const sample = [
    "Oct  7 14:30:01 iPhone HelloApp(UIKitCore)[812] <Notice>: Scene became active",
    "Oct  7 14:30:01 iPhone HelloApp[812] <Notice>: Loaded 12 items",
    "Oct  7 14:30:02 iPhone HelloApp(CFNetwork)[812] <Error>: Task <1> finished with error -1009",
    "Oct  7 14:30:03 iPhone HelloApp[812] <Notice>: Button tapped 1 times",
  ];
  for (const line of sample) {
    await delay(500);
    mockEmit("devicelog://lines", { session, lines: [line] });
  }
}

export async function mockInvoke<T>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
  await delay(30);
  const a = args as Record<string, any>;
  const r = (v: unknown) => v as T;
  switch (cmd) {
    case "get_settings":
      return r(structuredClone(settings));
    case "ai_keys":
      return r({ keys: [...aiKeys.keys], claudeEnv: aiKeys.claudeEnv });
    case "ai_set_key":
      aiKeys.keys = aiKeys.keys.filter((k) => k !== a.provider).concat(a.key.trim() ? [a.provider] : []);
      return r(undefined);
    case "ai_models":
      return r(
        ({
          local: ["llama3.3:70b", "qwen3-coder:30b"],
          gemini: ["gemini-2.5-flash", "gemini-2.5-pro"],
          mistral: ["codestral-latest", "devstral-medium-latest", "mistral-large-latest"],
          deepseek: ["deepseek-chat", "deepseek-reasoner"],
        } as Record<string, string[]>)[a.provider] ?? ["gpt-5.1", "gpt-5.1-mini"],
      );
    case "ai_send":
      if (aiRuns.has(a.request.chat)) throw "The assistant is still answering.";
      void simulateAi(a.request);
      return r(undefined);
    case "ai_answer":
      answerMock?.(a.answer);
      return r(undefined);
    case "canvas_shot":
      return r((window as unknown as { __shot?: string }).__shot ?? "");
    case "ai_cancel":
    case "ai_reset": {
      const run = aiRuns.get(a.chat);
      if (run) run.cancelled = true;
      aiRuns.delete(a.chat);
      return r(undefined);
    }
    case "save_settings":
      settings = a.settings;
      return r(undefined);
    case "remove_recent":
      settings.recentProjects = settings.recentProjects.filter((p) => p.path !== a.path);
      return r(undefined);
    case "default_projects_dir":
      return r("C:\\Users\\dev\\XWinCode Projects");
    case "preview_prepare":
      return r({ root: "C:\\Users\\dev\\AppData\\Local\\dev.xwincode.app\\XWinCodePreview", bundleId: "dev.xwincode.preview" });
    case "preview_connect": {
      previewSession += 1;
      const session = previewSession;
      if (previewTimer) clearInterval(previewTimer);
      previewTimer = setInterval(() => {
        const stats = { type: "stats", fps: 118 + Math.round(Math.random() * 2), maxFps: 120, memoryMB: 38 + Math.random() * 4, cpu: 3 + Math.random() * 5, thermal: "nominal", lowPower: false, battery: 0.82 };
        mockEmit("preview://message", { session, message: JSON.stringify(stats) });
      }, 1000);
      const hello = { type: "hello", version: 2, name: "iPhone", model: "iPhone", machine: "iPhone16,1", system: "26.0", width: 393, height: 852, scale: 3, maxFps: 120 };
      return r({ session, hello: JSON.stringify(hello) });
    }
    case "dap_start":
      throw "LLDB was not found: install Swift for Windows (Settings → Tools & SDKs).";
    case "dap_send":
    case "dap_stop":
      return r(undefined);
    case "preview_send": {
      const sent = JSON.parse(String(a.message)) as { type?: string; on?: boolean };
      if (sent.type === "record") {
        const session = previewSession;
        if (sent.on) setTimeout(() => mockEmit("preview://message", { session, message: JSON.stringify({ type: "recording", state: "on" }) }), 400);
        else
          for (let i = 0; i < 4; i++)
            setTimeout(() => mockEmit("preview://video", { session, part: i, parts: 4, path: i === 3 ? "C:\\Users\\dev\\Videos\\XWinCode\\iPhone 2026-10-08 at 19.30.00.mp4" : null, error: null }), 350 * (i + 1));
      }
      return r(undefined);
    }
    case "preview_disconnect":
      if (previewTimer) clearInterval(previewTimer);
      previewTimer = null;
      return r(undefined);
    case "project_trusted":
      return r(true);
    case "trust_project":
      return r(undefined);
    case "find_projects":
      return r({ projects: [`${a.path}\\Shop.xcodeproj`], packages: [`${a.path}\\ShopKit`] });
    case "xcode_inspect":
    case "xcode_import":
      if (cmd === "xcode_import") return r({ root: ROOT, name: "HelloApp", kind: "iosApp", bundleId: "com.example.HelloApp" });
      return r({ project: "Shop.xcodeproj", root: ROOT, targets: ["Shop", "Shop Beta"], target: a.target ?? "Shop", bundleId: "com.demo.Shop", minIos: "18.0", swiftFiles: 86, images: 24, colors: 6, languages: ["en", "fr"], packages: ["swift-collections"], modules: ["ShopCore"], extensions: ["ShopWidget"], notes: [{ code: "storyboard", items: ["Main.storyboard"] }, { code: "vector", items: ["logo", "cart", "star", "heart"] }], imported: false });
    case "widget_add":
      return r({ file: `${ROOT}\\Sources\\HelloApp\\ContentView.swift` });
    case "clone_read": {
      const m = /^(?:https:\/\/)?(?:github\.com\/)?([\w-]+)\/([\w.-]+)$/.exec(String(a.text).trim());
      return r(m ? { url: `https://github.com/${m[1]}/${m[2]}.git`, branch: null, name: m[2] } : null);
    }
    case "clone_start":
      return (async () => {
        for (const percent of [10, 40, 80]) {
          mockEmit("clone://progress", { percent, detail: `Receiving objects: ${percent}%` });
          await new Promise((ok) => setTimeout(ok, 350));
        }
        return `${a.location}\\Cloned` as never;
      })();
    case "open_project":
      if (String(a.path).endsWith("Cloned")) throw "No Package.swift in this folder.";
      return r({ root: ROOT, name: "HelloApp", kind: "iosApp", bundleId: "com.example.HelloApp" });
    case "create_project":
      return r({ root: ROOT, name: "HelloApp", kind: "iosApp", bundleId: "com.example.HelloApp" });
    case "read_dir":
      return r(children(a.path));
    case "list_files":
      return r(Object.keys(files));
    case "read_text_file":
      if (!(a.path in files)) throw "File not found";
      return r(files[a.path]);
    case "write_text_file": {
      const list = mockHistory.get(a.path) ?? [];
      if (!list.length && files[a.path] !== undefined && files[a.path] !== a.contents) list.unshift({ time: Date.now() - 3600_000, text: files[a.path] });
      if (list[0]?.text !== a.contents) list.unshift({ time: Math.max(Date.now(), (list[0]?.time ?? 0) + 1), text: a.contents });
      mockHistory.set(a.path, list.slice(0, 50));
      files[a.path] = a.contents;
      return r(undefined);
    }
    case "history_list":
      return r((mockHistory.get(a.path) ?? []).map((e) => ({ id: String(e.time), time: e.time, size: e.text.length })));
    case "history_read": {
      const hit = (mockHistory.get(a.path) ?? []).find((e) => String(e.time) === a.id);
      if (!hit) throw "This version is no longer in the local history.";
      return r(hit.text);
    }
    case "create_file":
      files[a.path] = "";
      return r(undefined);
    case "path_exists":
      return r(a.path in files || Object.keys(files).some((f) => f.startsWith(a.path + "\\")));
    case "create_dir":
      files[`${a.path}\\.keep`] = "";
      return r(undefined);
    case "rename_path":
    case "move_path": {
      const from = String(a.from);
      const to = cmd === "move_path" ? `${a.dir}\\${from.slice(from.lastIndexOf("\\") + 1)}` : String(a.to);
      if (to !== from && (to in files || Object.keys(files).some((f) => f.startsWith(to + "\\")))) throw "A file or folder with this name already exists.";
      if (cmd === "move_path" && (to + "\\").startsWith(from + "\\")) throw "A folder can't be moved or copied into itself.";
      for (const f of Object.keys(files)) {
        if (f !== from && !f.startsWith(from + "\\")) continue;
        files[to + f.slice(from.length)] = files[f];
        delete files[f];
      }
      return r(cmd === "move_path" ? to : undefined);
    }
    case "delete_path":
      for (const f of Object.keys(files)) if (f === a.path || f.startsWith(a.path + "\\")) delete files[f];
      return r(undefined);
    case "duplicate_path": {
      const from = String(a.path);
      const slash = from.lastIndexOf("\\");
      const name = from.slice(slash + 1);
      const isFile = from in files;
      const dot = isFile ? name.lastIndexOf(".") : -1;
      const stem = dot > 0 ? name.slice(0, dot) : name;
      const ext = dot > 0 ? name.slice(dot) : "";
      let n = 2;
      let to = "";
      do to = `${from.slice(0, slash)}\\${stem} ${n++}${ext}`;
      while (to in files || Object.keys(files).some((f) => f.startsWith(to + "\\")));
      for (const f of Object.keys(files)) if (f === from || f.startsWith(from + "\\")) files[to + f.slice(from.length)] = files[f];
      return r(to);
    }
    case "import_paths": {
      const made: string[] = [];
      for (const source of a.sources as string[]) {
        const to = `${a.dir}\\${source.slice(source.lastIndexOf("\\") + 1)}`;
        files[to] = "";
        made.push(to);
      }
      return r(made);
    }
    case "canvas_fetch": {
      await delay(400);
      const { url } = a.request as { url: string };
      const hit = files[`${ROOT}\\.net\\${url}`];
      if (hit === undefined) throw "cannotFindHost";
      return r({ status: 200, url, headers: { "content-type": hit.startsWith("<svg") ? "image/svg+xml" : "application/json" }, body: btoa(unescape(encodeURIComponent(hit))) });
    }
    case "canvas_web_open": {
      const id = ++mockPages;
      const request = a.request as { url: string | null; width: number; height: number; dark: boolean };
      setTimeout(() => mockEmit("canvas://web", { id, data: mockPage(request) }), 500);
      return r(id);
    }
    case "canvas_web_load":
      setTimeout(() => mockEmit("canvas://web", { id: a.id, data: mockPage({ url: a.url as string | null, width: 393, height: 600, dark: false }) }), 300);
      return r(undefined);
    case "canvas_web_size":
    case "canvas_web_input":
    case "canvas_web_close":
      return r(undefined);
    case "canvas_tile":
      return r(await mockTile(Number(a.z), Number(a.x), Number(a.y)));
    case "canvas_media":
      return r((window as { mockMedia?: string }).mockMedia ?? null);
    case "canvas_resource": {
      const key = Object.keys(files).find((f) => f.toLowerCase().endsWith(`\\${String(a.name).toLowerCase()}`));
      return r(key ? btoa(unescape(encodeURIComponent(files[key]))) : null);
    }
    case "asset_catalogs":
      return r(mockCatalogs());
    case "asset_create": {
      const made = `${ROOT}\\Sources\\HelloApp\\Assets.xcassets`;
      files[`${made}\\Contents.json`] ??= "{}";
      return r(made);
    }
    case "asset_color":
      if (a.fresh && `${a.set}\\Contents.json` in files) throw "A file or folder with this name already exists.";
      files[`${a.set}\\Contents.json`] = JSON.stringify({ colors: [a.light, a.dark].flatMap((c, i) => (c ? [{ idiom: "universal", ...(i ? { appearances: [{ appearance: "luminosity", value: "dark" }] } : {}), color: { components: { red: c[0].toFixed(3), green: c[1].toFixed(3), blue: c[2].toFixed(3), alpha: c[3].toFixed(3) } } }] : [])) });
      return r(undefined);
    case "asset_image": {
      const kept = a.fresh ? [] : (mockCatalogs()[0]?.images.find((i) => i.path === a.set)?.pictures ?? []);
      for (const p of a.pictures as { scale: number; data: string | null }[]) {
        const old = kept.findIndex((k) => k.scale === p.scale);
        if (old >= 0) delete files[kept.splice(old, 1)[0].path];
        if (!p.data) continue;
        const path = `${a.set}\\image@${p.scale}x.png`;
        files[path] = p.data;
        kept.push({ path, scale: p.scale });
      }
      files[`${a.set}\\Contents.json`] = JSON.stringify({ images: kept.map((k) => ({ idiom: "universal", scale: `${k.scale}x`, filename: k.path.split("\\").pop() })), properties: a.template ? { "template-rendering-intent": "template" } : {} });
      return r(undefined);
    }
    case "read_image_data_url":
      if (!(a.path in files)) throw "File not found";
      if (files[a.path].startsWith("data:")) return r(files[a.path]);
      return r(`data:image/svg+xml;utf8,${encodeURIComponent(files[a.path])}`);
    case "git_status":
      return r({ available: true, locked: false, repo: repo.exists, head: repo.exists ? repo.head : null, branch: repo.exists ? repo.branch : null, upstream: repo.exists ? `origin/${repo.branch}` : null, ahead: repo.ahead, behind: 0, files: repo.exists ? repoFiles() : [] });
    case "git_original":
      return r(repo.committed[a.path] ?? null);
    case "git_stage":
      for (const p of a.paths as string[]) a.stage ? repo.staged.add(p) : repo.staged.delete(p);
      return r(undefined);
    case "git_discard":
      for (const p of a.paths as string[]) {
        if (repo.committed[p] === undefined) delete files[p];
        else files[p] = repo.committed[p];
        repo.staged.delete(p);
      }
      return r(undefined);
    case "git_commit": {
      if (!String(a.message).trim()) throw "Write a commit message first.";
      for (const f of repoFiles()) {
        if (!a.everything && !f.staged) continue;
        if (files[f.path] === undefined) delete repo.committed[f.path];
        else repo.committed[f.path] = files[f.path];
      }
      repo.staged.clear();
      repo.head = Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, "0");
      repo.ahead++;
      repo.log.unshift({ hash: repo.head + "0000", short: repo.head.slice(0, 7), subject: String(a.message).split("\n")[0], author: "Dev", time: Math.floor(Date.now() / 1000) });
      return r(repo.head.slice(0, 7));
    }
    case "git_init":
      repo.exists = true;
      return r(undefined);
    case "git_branches":
      return r([...repo.branches.map((name) => ({ name, current: name === repo.branch, remote: false })), { name: "origin/main", current: false, remote: true }]);
    case "git_switch":
      if (a.create) repo.branches.push(a.name);
      repo.branch = a.name;
      return r(undefined);
    case "git_sync":
      await delay(500);
      if (a.op === "push") repo.ahead = 0;
      return r("ok");
    case "git_log":
      return r(repo.log.slice(0, a.limit));
    case "git_blame": {
      const before = (repo.committed[a.path] ?? "").split("\n");
      const first = repo.log[repo.log.length - 1];
      const commits = [
        { hash: first.hash.padEnd(40, "0"), author: "Dev", time: first.time, summary: first.subject },
        { hash: "0".repeat(40), author: "Not Committed Yet", time: Math.floor(Date.now() / 1000), summary: "" },
      ];
      return r({ commits, lines: String(a.contents ?? files[a.path] ?? "").split("\n").map((l, i) => (before[i] === l ? 0 : 1)) });
    }
    case "package_info":
      return r({
        manifest: true,
        resolved: mockPackages.some((p) => p.version),
        targets: ["HelloApp"],
        dependencies: [
          ...mockPackages.map((p) => ({ ...p, local: false, direct: true, branch: null, revision: p.version ? "671108c96644956dddcd89dd59c203dcdb36cec7" : null })),
          { identity: "swift-numerics", name: "swift-numerics", location: "https://github.com/apple/swift-numerics", local: false, direct: false, requirement: "", version: "1.0.2", branch: null, revision: "e0ec0f5f3af6f3e4d5e7a35e2cde26b1fe6a1d8b" },
        ],
      });
    case "package_add": {
      const req = a.request as { url: string; rule: string; value: string };
      if (!/^(https?:\/\/|git@|ssh:\/\/)\S+$/.test(req.url.trim())) throw "Enter the package's Git URL, like https://github.com/apple/swift-collections.";
      const identity = repoName(req.url.trim()).toLowerCase();
      if (mockPackages.some((p) => p.identity === identity)) throw "This package is already a dependency.";
      const requirement = req.rule === "minor" ? `.upToNextMinor(from: "${req.value}")` : `${req.rule}: "${req.value}"`;
      mockPackages.push({ identity, name: repoName(req.url.trim()), location: req.url.trim(), requirement, version: null });
      return r(undefined);
    }
    case "package_remove": {
      const i = mockPackages.findIndex((p) => p.identity === a.identity);
      if (i < 0) throw "This package isn't in Package.swift.";
      mockPackages.splice(i, 1);
      return r(undefined);
    }
    case "package_suggest":
      return r(suggestProduct(String(a.url)));
    case "git_stashes":
      return r(repo.stashes.map((s, index) => ({ index, message: s.message, time: s.time })));
    case "git_stash": {
      if (a.op === "push") {
        const changed = repoFiles();
        if (!changed.length) return r(undefined);
        const snapshot: Record<string, string | undefined> = {};
        for (const f of changed) {
          snapshot[f.path] = files[f.path];
          if (repo.committed[f.path] === undefined) delete files[f.path];
          else files[f.path] = repo.committed[f.path];
        }
        repo.staged.clear();
        repo.stashes.unshift({ message: String(a.message || `WIP on ${repo.branch}`), time: Math.floor(Date.now() / 1000), files: snapshot });
        return r(undefined);
      }
      const stash = repo.stashes[a.index];
      if (!stash) throw "That stash no longer exists.";
      if (a.op !== "drop")
        for (const [path, text] of Object.entries(stash.files)) {
          if (text === undefined) delete files[path];
          else files[path] = text;
        }
      if (a.op !== "apply") repo.stashes.splice(a.index, 1);
      return r(undefined);
    }
    case "search_project": {
      const re = mockPattern(String(a.query), a.options, "");
      const hits: { path: string; line: number; column: number; text: string }[] = [];
      for (const [path, text] of Object.entries(files)) {
        text.split("\n").forEach((line, i) => {
          const found = a.query ? re.exec(line) : null;
          if (found) hits.push({ path, line: i + 1, column: found.index + 1, text: line.trim() });
        });
      }
      return r(hits);
    }
    case "replace_in_file": {
      const re = mockPattern(String(a.query), a.options, "g");
      const text = files[a.path] ?? "";
      const count = [...text.matchAll(re)].length;
      files[a.path] = a.options?.regex ? text.replace(re, String(a.replacement)) : text.replace(re, () => String(a.replacement));
      return r(count);
    }
    case "list_sources":
      return r(
        Object.entries(files)
          .filter(([path]) => path.endsWith(".swift"))
          .map(([path, text]) => {
            let sum = 0;
            for (let n = 0; n < text.length; n++) sum = (sum * 31 + text.charCodeAt(n)) | 0;
            return { path, stamp: `${sum}:${text.length}` };
          }),
      );
    case "project_symbols": {
      const out: { name: string; kind: string; path: string; line: number }[] = [];
      for (const [path, text] of Object.entries(files)) {
        if (!path.endsWith(".swift")) continue;
        text.split("\n").forEach((line, i) => {
          const found = /^\s*(?:\w+\s+)*?(struct|class|enum|protocol|actor|extension|func|typealias)\s+(\w+)/.exec(line);
          if (found) out.push({ name: found[2], kind: found[1], path, line: i + 1 });
        });
      }
      return r(out);
    }
    case "check_toolchain":
      await delay(600);
      return r([
        { id: "swift", name: "Swift for Windows", group: "windows", status: "ok", version: "6.2.1", detail: "C:\\Users\\dev\\AppData\\Local\\Programs\\Swift\\Toolchains\\6.2.1+Asserts\\usr\\bin\\swift.exe", actions: [] },
        { id: "msvc", name: "C++ tools & Windows SDK", group: "windows", status: "ok", version: null, detail: "Visual Studio Build Tools 2022", actions: [] },
        { id: "sourcekit", name: "SourceKit-LSP", group: "windows", status: "ok", version: null, detail: "Ships with Swift", actions: [] },
        { id: "appleDevices", name: "Apple Mobile Device", group: "ios", status: "ok", version: null, detail: "Service running on 127.0.0.1:27015", actions: [] },
        { id: "wsl", name: "WSL (Linux)", group: "ios", status: "ok", version: "Ubuntu", detail: "Distributions: Ubuntu", actions: [] },
        { id: "wslSwift", name: "Swift for Linux (WSL)", group: "ios", status: "ok", version: "6.4", detail: "Installed in WSL (with socat for the iPhone bridge)", actions: [] },
        { id: "xtool", name: "xtool", group: "ios", status: "ok", version: null, detail: "Builds, signs and installs iOS apps", actions: [{ id: "install-xtool", label: "Update" }] },
        { id: "imobiledevice", name: "iPhone tools (console, apps)", group: "ios", status: "ok", version: null, detail: "libimobiledevice installed in WSL", actions: [] },
        { id: "darwinSdk", name: "iOS SDK (Darwin)", group: "ios", status: "ok", version: null, detail: "Generated from Xcode.xip", actions: [] },
        { id: "appleId", name: "Apple account (signing)", group: "ios", status: "ok", version: null, detail: "Signed in: automatic signing and provisioning", actions: [{ id: "xtool-login", label: "Sign in" }] },
      ]);
    case "list_devices":
      return r([{ udid: "00008110-000A1B2C3D4E5F60", name: "iPhone", productType: "iPhone16,1", osVersion: "26.0", deviceClass: "iPhone", connection: "USB" }]);
    case "list_wsl_distros":
      return r(["Ubuntu", "Debian"]);
    case "wsl_device_check":
      return r("iPhone [USB]: 00008110-000A1B2C3D4E5F60");
    case "device_log_start":
      logSession += 1;
      void simulateDeviceLog(logSession);
      return r(logSession);
    case "device_apps":
      await delay(400);
      return r([
        { bundleId: "com.example.HelloApp", name: "HelloApp", version: "1.0", build: "1", signer: "Apple Development: dev@example.com" },
        { bundleId: "com.example.Notes", name: "Notes Lab", version: "0.3", build: "7", signer: "Apple Development: dev@example.com" },
      ]);
    case "device_app_action":
      await delay(500);
      return r("ok");
    case "mirror_start": {
      const id = ++mirrorSeq;
      mirrorActive = id;
      void mockMirror(id);
      return r(id);
    }
    case "mirror_stop":
      if (mirrorActive === a.id) mirrorActive = 0;
      return r(null);
    case "iphone_screenshot":
      await delay(900);
      return r(`C:\\Users\\dev\\Pictures\\XWinCode\\${a.name} 2026-10-08 at 18.48.29.png`);
    case "list_installs":
      return r([
        {
          udid: "00008110-000A1B2C3D4E5F60",
          deviceName: "iPhone",
          bundleId: "com.example.HelloApp",
          appName: "HelloApp",
          projectRoot: ROOT,
          installedAt: new Date(Date.now() - 2 * 86400000).toISOString(),
          expiresAt: new Date(Date.now() + 5 * 86400000).toISOString(),
        },
      ]);
    case "read_project_config":
      return r(projectConfig);
    case "write_project_config":
      projectConfig = { ...a.config, icon: projectConfig.icon };
      return r(undefined);
    case "start_build":
      void simulateBuild(a.request.action, a.request.filter);
      return r(taskId);
    case "stop_task":
      return r(true);
    case "vibrancy_supported":
    case "set_window_material":
      return r(false);
    case "system_theme":
      return r(matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    case "wsl_warmup":
      await delay(400);
      return r(400);
    default:
      return r(undefined);
  }
}
