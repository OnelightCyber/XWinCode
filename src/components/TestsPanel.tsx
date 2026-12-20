import { useEffect, useMemo, useState } from "react";
import { ChevronRight, CircleCheck, CircleMinus, CircleX, Diamond, FlaskConical, LoaderCircle, Play, RefreshCw } from "lucide-react";
import { t, tn } from "../i18n";
import { relative } from "../lib/paths";
import { useStore } from "../lib/store";
import { runTests, scanTests, useTests, type TestCase, type TestResult, type TestScope, type TestState } from "../lib/tests";

function StateIcon({ state }: { state: TestState }) {
  switch (state) {
    case "running":
      return <LoaderCircle size={13} className="spin test-icon" />;
    case "passed":
      return <CircleCheck size={13} className="test-icon pass" />;
    case "failed":
      return <CircleX size={13} className="test-icon fail" />;
    case "skipped":
      return <CircleMinus size={13} className="test-icon faint" />;
    default:
      return <Diamond size={12} className="test-icon faint" />;
  }
}

function rollup(cases: TestCase[], results: Record<string, TestResult>): TestState {
  const states = cases.map((c) => results[c.id]?.state ?? "idle");
  if (states.includes("running")) return "running";
  if (states.includes("failed")) return "failed";
  if (states.length && states.every((s) => s === "passed" || s === "skipped") && states.includes("passed")) return "passed";
  return "idle";
}

interface Group {
  key: string;
  label: string;
  scope: TestScope;
  cases: TestCase[];
  depth: number;
}

function groupsOf(cases: TestCase[]): { module: Group; suites: Group[]; loose: TestCase[] }[] {
  const modules = new Map<string, TestCase[]>();
  for (const c of cases) modules.set(c.module, [...(modules.get(c.module) ?? []), c]);
  return [...modules.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([module, list]) => {
      const suites = new Map<string, TestCase[]>();
      const loose: TestCase[] = [];
      for (const c of list) {
        if (c.suite) suites.set(c.suite, [...(suites.get(c.suite) ?? []), c]);
        else loose.push(c);
      }
      return {
        module: { key: module, label: module, scope: { kind: "module", module }, cases: list, depth: 0 },
        suites: [...suites.entries()].map(([suite, items]) => ({ key: `${module}/${suite}`, label: suite, scope: { kind: "suite", module, suite } as TestScope, cases: items, depth: 1 })),
        loose,
      };
    });
}

export function TestsPanel() {
  const project = useStore((s) => s.project)!;
  const dirtyTick = useStore((s) => s.dirtyTick);
  const busy = useStore((s) => s.task?.status === "running");
  const cases = useTests((s) => s.cases);
  const results = useTests((s) => s.results);
  const running = useTests((s) => s.running);
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const ios = project.kind === "iosApp";

  useEffect(() => {
    const timer = window.setTimeout(() => void scanTests(), 300);
    return () => window.clearTimeout(timer);
  }, [project.root, dirtyTick]);

  const tree = useMemo(() => groupsOf(cases ?? []), [cases]);
  const counts = useMemo(() => {
    const all = cases ?? [];
    return { passed: all.filter((c) => results[c.id]?.state === "passed").length, failed: all.filter((c) => results[c.id]?.state === "failed").length };
  }, [cases, results]);

  const canRun = !ios && !busy && !running;
  const open = (c: TestCase) => void useStore.getState().openFile(c.path, { line: c.line, column: 1 });
  const toggle = (key: string) => setClosed((s) => ({ ...s, [key]: !s[key] }));

  const runButton = (scope: TestScope, title: string) => (
    <button
      className="icon-btn test-run"
      disabled={!canRun}
      title={title}
      onClick={(e) => {
        e.stopPropagation();
        void runTests(scope);
      }}
    >
      <Play size={11} fill="currentColor" />
    </button>
  );

  const caseRow = (c: TestCase, depth: number) => {
    const r = results[c.id];
    return (
      <div key={c.id}>
        <div className={`tree-row test-row${r?.state === "failed" ? " failed" : ""}`} style={{ paddingLeft: 10 + depth * 14 }} onClick={() => open(c)} title={`${relative(project.root, c.path)}:${c.line}`}>
          <StateIcon state={r?.state ?? "idle"} />
          <span className="name ellipsis">{c.label}</span>
          {r?.seconds !== undefined && r.state !== "running" && <span className="test-time">{r.seconds < 1 ? `${Math.round(r.seconds * 1000)} ms` : `${r.seconds.toFixed(2)} s`}</span>}
          {runButton({ kind: "test", test: c }, t("tests.runOne", { name: c.label }))}
        </div>
        {r?.state === "failed" && r.message && (
          <div className="test-message" style={{ paddingLeft: 33 + depth * 14 }} title={r.message} onClick={() => open(c)}>
            {r.message}
          </div>
        )}
      </div>
    );
  };

  const groupRow = (g: Group) => (
    <div key={g.key} className="tree-row test-row group" style={{ paddingLeft: 4 + g.depth * 14 }} onClick={() => toggle(g.key)}>
      <span className={`twist${closed[g.key] ? "" : " open"}`}>
        <ChevronRight size={12} />
      </span>
      <StateIcon state={rollup(g.cases, results)} />
      <span className="name ellipsis">{g.label}</span>
      <span className="test-count">{g.cases.length}</span>
      {runButton(g.scope, t("tests.runGroup", { name: g.label }))}
    </div>
  );

  return (
    <div className="tests-panel">
      <div className="tests-bar">
        <button className="btn small" disabled={!canRun || !cases?.length} onClick={() => void runTests({ kind: "all" })}>
          <Play size={11} fill="currentColor" />
          {t("tests.runAll")}
        </button>
        <span className="grow" />
        {(counts.passed > 0 || counts.failed > 0) && (
          <span className="tests-summary">
            {counts.passed > 0 && (
              <span className="pass">
                <CircleCheck size={11} /> {counts.passed}
              </span>
            )}
            {counts.failed > 0 && (
              <span className="fail">
                <CircleX size={11} /> {counts.failed}
              </span>
            )}
          </span>
        )}
        <button className="icon-btn" title={t("tests.rescan")} onClick={() => void scanTests()}>
          <RefreshCw size={12} />
        </button>
      </div>
      {ios && <div className="tests-note">{t("tests.iosNote")}</div>}
      {cases === null ? (
        <div className="empty-hint">{t("ps.loading")}</div>
      ) : !cases.length ? (
        <div className="empty-hint">
          <FlaskConical size={22} className="faint" style={{ display: "block", margin: "0 auto 8px" }} />
          {t("tests.none")}
        </div>
      ) : (
        <>
          <div className="tests-total faint">{tn("tests.count", cases.length)}</div>
          {tree.map(({ module, suites, loose }) => (
            <div key={module.key}>
              {groupRow(module)}
              {!closed[module.key] && (
                <>
                  {suites.map((s) => (
                    <div key={s.key}>
                      {groupRow(s)}
                      {!closed[s.key] && s.cases.map((c) => caseRow(c, 2))}
                    </div>
                  ))}
                  {loose.map((c) => caseRow(c, 1))}
                </>
              )}
            </div>
          ))}
        </>
      )}
    </div>
  );
}
