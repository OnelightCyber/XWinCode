import { waitForEye } from "./canvasEye";
import { api, errorMessage } from "./ipc";
import { relative } from "./paths";
import { useStore } from "./store";
import { scanTests, runTests, useTests } from "./tests";
import type { BuildAction, Diagnostic, TaskState } from "./types";

export interface Answer {
  text: string;
  failed?: boolean;
  image?: string | null;
}

const MAX_ISSUES = 40;
const LOG_LINES = 60;
const OPEN_WAIT = 20000;

const st = () => useStore.getState();
const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

function where(d: Diagnostic): string {
  const root = st().project?.root;
  return d.file ? `${root ? relative(root, d.file) : d.file}:${d.line}:${d.column}: ` : "";
}

function issues(): string[] {
  const all = st().diagnostics.filter((d) => d.severity === "error" || d.severity === "warning");
  const sorted = [...all.filter((d) => d.severity === "error"), ...all.filter((d) => d.severity === "warning")];
  const lines = sorted.slice(0, MAX_ISSUES).map((d) => `${where(d)}${d.severity}: ${d.message}`);
  if (sorted.length > MAX_ISSUES) lines.push(`... and ${sorted.length - MAX_ISSUES} more`);
  return lines;
}

function tail(from: number): string {
  return st()
    .log.filter((l) => l.id > from)
    .slice(-LOG_LINES)
    .map((l) => l.text)
    .join("\n");
}

function finished(limit?: number): Promise<TaskState | null> {
  return new Promise((done) => {
    let timer = 0;
    const settle = (task: TaskState | null) => {
      stop();
      window.clearTimeout(timer);
      done(task);
    };
    const stop = useStore.subscribe((s) => {
      if (!s.task || s.task.status !== "running") settle(s.task);
    });
    if (limit) timer = window.setTimeout(() => settle(st().task), limit);
    const now = st().task;
    if (!now || now.status !== "running") settle(now);
  });
}

async function run(action: BuildAction, filter?: string): Promise<{ task: TaskState | null; from: number }> {
  const log = st().log;
  const from = log[log.length - 1]?.id ?? 0;
  await st().build(action, filter);
  const long = action === "run" && st().project?.kind !== "iosApp";
  return { task: await finished(long ? OPEN_WAIT : undefined), from };
}

const busy: Answer = { text: "Another task is running in XWinCode. Wait for the user to stop it, or go on without this step.", failed: true };

async function build(): Promise<Answer> {
  const { task, from } = await run("build");
  if (task?.status === "succeeded") return { text: ["The build succeeded.", ...issues()].join("\n") };
  if (task?.status === "cancelled") return { text: "The user stopped the build.", failed: true };
  const found = issues();
  return { text: ["The build failed.", ...found, ...(found.some((l) => l.includes("error:")) ? [] : ["End of the output:", tail(from)])].join("\n") };
}

async function tests(filter?: string): Promise<Answer> {
  if (st().project?.kind === "iosApp") return { text: "Tests of iPhone app projects cannot run on this PC. Check your work with build_app and see_preview.", failed: true };
  await scanTests();
  const log = st().log;
  const from = log[log.length - 1]?.id ?? 0;
  if (filter) await st().build("test", filter);
  else await runTests({ kind: "all" });
  const task = await finished();
  if (task?.status === "cancelled") return { text: "The user stopped the tests.", failed: true };
  await sleep(150);
  const { cases, results } = useTests.getState();
  const known = Object.entries(results).filter(([, r]) => r.state === "passed" || r.state === "failed");
  const passed = known.filter(([, r]) => r.state === "passed").length;
  const failed = known.filter(([, r]) => r.state === "failed");
  const lines = failed.slice(0, MAX_ISSUES).map(([id, r]) => {
    const c = cases?.find((x) => x.id === id);
    return `${c ? `${c.suite ? `${c.suite}.` : ""}${c.name}` : id}: ${r.message ?? "failed"}`;
  });
  const head = task?.status === "succeeded" ? "All tests passed." : "The tests failed.";
  return { text: [head, ...(known.length ? [`Passed: ${passed}. Failed: ${failed.length}.`] : []), ...lines, ...issues(), "End of the output:", tail(from)].join("\n") };
}

async function launch(): Promise<Answer> {
  const { project, destination } = st();
  if (project?.kind === "library") return { text: "A library has nothing to run. Use run_tests.", failed: true };
  if (project?.kind === "iosApp" && destination.kind !== "device") {
    await st().refreshDevices();
    if (st().destination.kind !== "device") return { text: "No iPhone is connected, so the app cannot be installed. The user can see it in the Canvas, and run it later by plugging in an iPhone.", failed: true };
  }
  const { task, from } = await run("run");
  if (task?.status === "running") return { text: `The program is still running. Output so far:\n${tail(from)}` };
  if (task?.status === "succeeded") return { text: `${project?.kind === "iosApp" ? "The app is installed and open on the iPhone." : "The program ended."}\n${project?.kind === "iosApp" ? "" : tail(from)}`.trim() };
  if (task?.status === "cancelled") return { text: "The user stopped the app.", failed: true };
  return { text: ["The app could not run.", ...issues(), "End of the output:", tail(from)].join("\n") };
}

async function look(input: { file?: string | null; view?: string | null; dark?: boolean | null; language?: string | null }): Promise<Answer> {
  if (input.file) await st().openFile(input.file);
  const target = st().active;
  if (!target?.toLowerCase().endsWith(".swift")) return { text: "Open a Swift file, or pass file.", failed: true };
  if (!st().canvas) st().toggleCanvas(true);
  const eye = await waitForEye(target);
  if (!eye) return { text: "The Canvas did not open.", failed: true };
  const seen = await eye({ view: input.view ?? undefined, dark: input.dark ?? undefined, language: input.language ?? undefined });
  try {
    const { area } = seen;
    const image = await api.canvasShot({ x: area.left, y: area.top, width: area.width, height: area.height, scale: Math.min(2, Math.max(0.5, 0.9 / seen.zoom)) });
    const lines = [
      `Shown: ${seen.shown} on ${seen.device}, ${seen.dark ? "dark" : "light"} mode.`,
      ...(seen.views.length > 1 ? [`Views you can show in this file: ${seen.views.join(", ")}.`] : []),
      ...(seen.languages.length ? [`Languages with translations: ${seen.languages.join(", ")}.`] : []),
      ...(seen.problems.length ? ["The Canvas reported:", ...seen.problems.map((p) => `- ${p}`), "Placeholders in the picture come from the Canvas and not from the code, when the view is valid SwiftUI."] : []),
    ];
    return { text: lines.join("\n"), image };
  } finally {
    seen.restore();
  }
}

export async function perform(name: string, input: Record<string, unknown>): Promise<Answer> {
  try {
    if (name === "see_preview") return await look(input);
    if (st().task?.status === "running") return busy;
    if (name === "build_app") return await build();
    if (name === "run_tests") return await tests(typeof input.filter === "string" ? input.filter : undefined);
    if (name === "run_app") return await launch();
    return { text: `Unknown tool: ${name}`, failed: true };
  } catch (e) {
    return { text: errorMessage(e), failed: true };
  }
}
