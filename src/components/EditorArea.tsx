import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, CircleX, Columns2, FileDiff, History, Smartphone, TriangleAlert, X } from "lucide-react";
import { keys, locale, t } from "../i18n";
import { blameFor, isUncommitted } from "../lib/blame";
import { editorFontFamily } from "../lib/fonts";
import { originalText, touchGitMarks } from "../lib/git";
import { openExternal } from "../lib/links";
import { lspStatus, onLspStatus, startLsp, type LspStatus } from "../lib/lsp";
import { monaco } from "../lib/monacoSetup";
import { askAboutSelection } from "../lib/ai";
import { setMainEditor } from "../lib/editorRef";
import { allDocs, getDoc, isDirty, setModelOptions } from "../lib/models";
import { basename, dirname, isCatalogPath, isVisualPath, relative, samePath } from "../lib/paths";
import { historyTime, relativeTime } from "../lib/format";
import { useStore, type CompareSource } from "../lib/store";
import { addWatch, bpOptionsFor, breakpointsFor, currentLocation, setBpOptions, setBreakpointsFor, toggleBreakpoint, useDebug, type BpOptions } from "../lib/debugger";
import { markDecorations, scanMarks } from "../lib/marks";
import { KIND_BADGE, symbolAt, symbolsFor, type Sym } from "../lib/symbols";
import type { Diagnostic } from "../lib/types";
import { AppGlyph } from "./AppGlyph";
import { FileIcon } from "./FileIcon";
import { AssetView } from "./AssetView";
import { ImageView } from "./ImageView";
import { useMenu, type MenuEntry } from "./Menu";
import { Resizer, usePanelSize } from "./Resizer";

const Canvas = lazy(() => import("./canvas/Canvas"));

const decorationIds = new WeakMap<monaco.editor.ITextModel, string[]>();

type EditorOptions = monaco.editor.IEditorOptions & monaco.editor.IGlobalEditorOptions;

const BASE_OPTIONS: monaco.editor.IStandaloneEditorConstructionOptions = {
  model: null,
  automaticLayout: true,
  scrollBeyondLastLine: true,
  smoothScrolling: true,
  cursorBlinking: "smooth",
  renderLineHighlight: "all",
  roundedSelection: true,
  padding: { top: 10, bottom: 10 },
  bracketPairColorization: { enabled: false },
  scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, useShadows: false },
  overviewRulerLanes: 2,
  fixedOverflowWidgets: true,
};

monaco.editor.registerLinkOpener({
  open(resource) {
    if (resource.scheme === "http" || resource.scheme === "https" || resource.scheme === "mailto") {
      void openExternal(resource.toString(true));
      return true;
    }
    return resource.scheme !== "file" || !!resource.authority;
  },
});

monaco.editor.registerEditorOpener({
  openCodeEditor(_source, resource, selectionOrPosition) {
    if (resource.scheme !== "file" || resource.authority) return false;
    let at = { line: 1, column: 1 };
    if (selectionOrPosition && "startLineNumber" in selectionOrPosition)
      at = { line: selectionOrPosition.startLineNumber, column: selectionOrPosition.startColumn };
    else if (selectionOrPosition) at = { line: selectionOrPosition.lineNumber, column: selectionOrPosition.column };
    void useStore.getState().openFile(resource.fsPath, at);
    return true;
  },
});

function applyDiagnostics(diagnostics: Diagnostic[]) {
  for (const doc of allDocs()) {
    const mine = diagnostics.filter((d) => d.file && samePath(d.file, doc.path) && d.line > 0);
    const lines = doc.model.getLineCount();
    monaco.editor.setModelMarkers(
      doc.model,
      "swiftc",
      mine.map((d) => {
        const line = Math.min(d.line, lines);
        const col = Math.max(1, d.column);
        const end = doc.model.getWordAtPosition({ lineNumber: line, column: col })?.endColumn ?? doc.model.getLineMaxColumn(line);
        return {
          severity:
            d.severity === "error" ? monaco.MarkerSeverity.Error : d.severity === "warning" ? monaco.MarkerSeverity.Warning : monaco.MarkerSeverity.Info,
          message: d.message,
          startLineNumber: line,
          startColumn: col,
          endLineNumber: line,
          endColumn: Math.max(end, col + 1),
          source: "swiftc",
        };
      }),
    );
    const perLine = new Map<number, Diagnostic>();
    for (const d of mine) {
      const prev = perLine.get(d.line);
      if (!prev || (prev.severity !== "error" && d.severity === "error")) perLine.set(d.line, d);
    }
    const decos: monaco.editor.IModelDeltaDecoration[] = [...perLine.values()]
      .filter((d) => d.severity !== "note")
      .map((d) => {
        const line = Math.min(d.line, lines);
        return {
          range: new monaco.Range(line, 1, line, doc.model.getLineMaxColumn(line)),
          options: {
            isWholeLine: true,
            className: d.severity === "error" ? "line-error" : "line-warning",
            glyphMarginClassName: d.severity === "error" ? "glyph-error" : "glyph-warning",
            glyphMarginHoverMessage: { value: d.message },
            after: { content: d.message, inlineClassName: `inline-issue ${d.severity}` },
          },
        };
      });
    decorationIds.set(doc.model, doc.model.deltaDecorations(decorationIds.get(doc.model) ?? [], decos));
  }
}

function TabBar() {
  const tabs = useStore((s) => s.tabs);
  const active = useStore((s) => s.active);
  useStore((s) => s.dirtyTick);
  const { setActive, closeTab } = useStore.getState();
  return (
    <div className="tabbar">
      {tabs.map((p) => {
        const dirty = isDirty(p);
        const on = !!active && samePath(active, p);
        return (
          <div
            key={p}
            className={`tab${on ? " active" : ""}${dirty ? " dirty" : ""}`}
            title={p}
            onMouseDown={(e) => {
              if (e.button === 1) {
                e.preventDefault();
                void closeTab(p);
              } else setActive(p);
            }}
          >
            <FileIcon path={p} size={13} />
            <span className="label">{basename(p)}</span>
            <button
              className="x"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                void closeTab(p);
              }}
              title={`${t("common.close")} (${keys("Ctrl+W")})`}
            >
              <span className="dirty-dot" />
              <X size={12} className="close-icon" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

function LspChip() {
  const [st, setSt] = useState<LspStatus>(lspStatus());
  const trusted = useStore((s) => s.trusted);
  useEffect(() => {
    const off = onLspStatus(setSt);
    return () => void off();
  }, []);
  if (!trusted)
    return (
      <button className="chip restricted" title={t("trust.chipHint")} style={{ marginLeft: 10 }} onClick={() => void useStore.getState().ensureTrusted()}>
        <span className="d" />
        {t("trust.restricted")}
      </button>
    );
  if (st.state === "off") return null;
  const label =
    st.state === "ready"
      ? `${t("lsp.ready")}${st.mode === "wsl" ? " · WSL" : ""}`
      : st.state === "starting"
        ? st.detail
          ? `${t("lsp.ready")} · ${st.detail}`
          : t("lsp.starting")
        : t("lsp.unavailable");
  const retry = () => {
    const project = useStore.getState().project;
    if (project) void startLsp(project);
  };
  return (
    <button
      className={`chip ${st.state}`}
      title={st.state === "error" ? `${st.message}\n${t("lsp.retryHint")}` : t("lsp.liveHint")}
      style={{ marginLeft: 10 }}
      disabled={st.state !== "error"}
      onClick={retry}
    >
      <span className="d" />
      {label}
    </button>
  );
}

function useSymbols(active: string | null) {
  const dirtyTick = useStore((s) => s.dirtyTick);
  const [symbols, setSymbols] = useState<Sym[]>([]);
  useEffect(() => {
    const doc = active ? getDoc(active) : undefined;
    if (!doc) {
      setSymbols([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void symbolsFor(doc.model).then((list) => {
        if (!cancelled) setSymbols(list);
      });
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [active, dirtyTick]);
  return symbols;
}

function SymbolBadge({ sym }: { sym: Sym }) {
  return <span className={`sym-badge k-${sym.kind}`}>{KIND_BADGE[sym.kind]}</span>;
}

function SymbolCrumb({ active }: { active: string }) {
  const symbols = useSymbols(active);
  const line = useStore((s) => s.cursor.line);
  const menu = useMenu();
  const current = symbolAt(symbols, line);
  const open = (e: React.MouseEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const doc = getDoc(active);
    const marks = doc ? scanMarks(doc.model) : [];
    const go = (line: number, column: number) => void useStore.getState().openFile(active, { line, column });
    const rows: { line: number; entries: MenuEntry[] }[] = [
      ...symbols.map((s) => ({
        line: s.line,
        entries: [
          {
            type: "item",
            label: s.name,
            checked: s === current,
            icon: (
              <span style={{ marginLeft: s.depth * 12 }}>
                <SymbolBadge sym={s} />
              </span>
            ),
            onSelect: () => go(s.line, s.column),
          } as MenuEntry,
        ],
      })),
      ...marks.map((m) => ({
        line: m.line + (/^\s*(\/\/|\/\*|\*)/.test(doc!.model.getLineContent(m.line)) ? -0.5 : 0.5),
        entries: [
          ...(m.separator ? [{ type: "separator" } as MenuEntry] : []),
          ...(m.text || m.kind !== "mark"
            ? [
                {
                  type: "item",
                  label: m.kind === "mark" ? m.text : `${m.kind.toUpperCase()}${m.text ? `: ${m.text}` : ""}`,
                  icon: <span className={`sym-badge k-${m.kind}`}>{m.kind === "mark" ? "§" : "!"}</span>,
                  onSelect: () => go(m.line, m.column),
                } as MenuEntry,
              ]
            : []),
        ],
      })),
    ].sort((a, b) => a.line - b.line);
    const merged = rows.flatMap((r) => r.entries);
    const entries: MenuEntry[] = merged.length ? merged : [{ type: "item", label: t("jump.noSymbols"), disabled: true, onSelect: () => {} }];
    menu.toggle({ x: r.left, y: r.bottom + 4, entries, minWidth: Math.max(240, r.width) });
  };
  return (
    <span className="row" style={{ gap: 2 }}>
      <ChevronRight size={12} className="faint" />
      <span className="crumb symbol" onClick={open}>
        {current ? (
          <>
            <SymbolBadge sym={current} />
            {current.name}
          </>
        ) : (
          <span className="faint">{t("jump.noSelection")}</span>
        )}
        <ChevronDown size={11} className="faint" />
      </span>
      {menu.node}
    </span>
  );
}

function JumpBar() {
  const project = useStore((s) => s.project)!;
  const active = useStore((s) => s.active);
  const diagnostics = useStore((s) => s.diagnostics);
  const toggleDir = useStore((s) => s.toggleDir);
  if (!active) return null;
  const parts = relative(project.root, active).split("\\");
  const mine = diagnostics.filter((d) => d.file && samePath(d.file, active));
  const e = mine.filter((d) => d.severity === "error").length;
  const w = mine.filter((d) => d.severity === "warning").length;
  return (
    <div className="jumpbar">
      <span className="crumb">
        <AppGlyph kind={project.kind} size={14} />
        {project.name}
      </span>
      {parts.map((part, i) => {
        const path = [project.root, ...parts.slice(0, i + 1)].join("\\");
        const last = i === parts.length - 1;
        return (
          <span key={path} className="row" style={{ gap: 2 }}>
            <ChevronRight size={12} className="faint" />
            <span className="crumb" onClick={() => !last && toggleDir(path, true)}>
              <FileIcon path={path} isDir={!last} size={13} />
              {part}
            </span>
          </span>
        );
      })}
      {!isVisualPath(active) && <SymbolCrumb active={active} />}
      <span className="grow" />
      {e > 0 && (
        <span className="badge err">
          <CircleX size={12} />
          {e}
        </span>
      )}
      {w > 0 && (
        <span className="badge warn" style={{ marginLeft: 8 }}>
          <TriangleAlert size={12} />
          {w}
        </span>
      )}
      <LspChip />
      <CompareToggle active={active} />
      <SplitToggle />
      {project.kind === "iosApp" && active.toLowerCase().endsWith(".swift") && <CanvasToggle />}
    </div>
  );
}

function CanvasToggle() {
  const open = useStore((s) => s.canvas);
  return (
    <button className={`icon-btn canvas-toggle${open ? " on" : ""}`} title={`${t("cmd.canvas")} (${keys("Ctrl+Alt+Enter")})`} onClick={() => useStore.getState().toggleCanvas()}>
      <Smartphone size={14} />
    </button>
  );
}

interface BpTarget {
  path: string;
  line: number;
  x: number;
  y: number;
}

function bpHover(o: BpOptions): string {
  const code = (s: string) => "`" + s.replace(/`/g, "'") + "`";
  const parts = [o.disabled ? t("debug.bpDisabled") : o.logMessage ? t("debug.logpoint") : t("debug.breakpoint")];
  if (o.condition) parts.push(t("debug.bpWhen", { condition: code(o.condition) }));
  if (o.hitCondition) parts.push(t("debug.bpHit", { count: o.hitCondition }));
  if (o.logMessage) parts.push(t("debug.bpLogs", { message: code(o.logMessage) }));
  return parts.join("  \n");
}

function BreakpointMenu() {
  const menu = useMenu();
  const toggleMenu = menu.toggle;
  const [editing, setEditing] = useState<(BpTarget & { focus: "condition" | "log" }) | null>(null);
  useEffect(() => {
    const onOpen = (e: Event) => {
      const target = (e as CustomEvent<BpTarget>).detail;
      const exists = breakpointsFor(target.path).includes(target.line);
      const o = bpOptionsFor(target.path, target.line);
      const edit = (focus: "condition" | "log") => setEditing({ ...target, focus });
      const entries: MenuEntry[] = exists
        ? [
            { type: "item", label: t("debug.bpEdit"), onSelect: () => edit(o.logMessage ? "log" : "condition") },
            { type: "item", label: o.disabled ? t("debug.bpEnable") : t("debug.bpDisable"), onSelect: () => setBpOptions(target.path, target.line, { ...o, disabled: !o.disabled }) },
            { type: "separator" },
            { type: "item", label: t("debug.bpRemove"), danger: true, onSelect: () => toggleBreakpoint(target.path, target.line) },
          ]
        : [
            { type: "item", label: t("debug.bpAdd"), onSelect: () => toggleBreakpoint(target.path, target.line) },
            { type: "item", label: t("debug.bpAddCondition"), onSelect: () => edit("condition") },
            { type: "item", label: t("debug.bpAddLog"), onSelect: () => edit("log") },
          ];
      toggleMenu({ x: target.x, y: target.y, entries, minWidth: 220 });
    };
    window.addEventListener("xwc:bp-menu", onOpen);
    return () => window.removeEventListener("xwc:bp-menu", onOpen);
  }, [toggleMenu]);
  return (
    <>
      {menu.node}
      {editing && <BreakpointEditor target={editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function BreakpointEditor({ target, onClose }: { target: BpTarget & { focus: "condition" | "log" }; onClose: () => void }) {
  const initial = bpOptionsFor(target.path, target.line);
  const exists = breakpointsFor(target.path).includes(target.line);
  const [condition, setCondition] = useState(initial.condition ?? "");
  const [hit, setHit] = useState(initial.hitCondition ?? "");
  const [log, setLog] = useState(initial.logMessage ?? "");
  const save = () => {
    if (!exists) setBreakpointsFor(target.path, [...breakpointsFor(target.path), target.line]);
    setBpOptions(target.path, target.line, { condition, hitCondition: hit.replace(/[^\d]/g, ""), logMessage: log, disabled: initial.disabled });
    onClose();
  };
  const remove = () => {
    if (exists) toggleBreakpoint(target.path, target.line);
    onClose();
  };
  const keys = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === "Enter") save();
    if (e.key === "Escape") onClose();
  };
  const left = Math.min(target.x, window.innerWidth - 360);
  const top = Math.min(target.y + 8, window.innerHeight - 260);
  return (
    <>
      <div className="bp-scrim" onMouseDown={onClose} />
      <div className="bp-editor glass" style={{ left, top }} onKeyDown={keys}>
        <div className="bp-title">
          {t("debug.bpTitle", { file: basename(target.path), line: target.line })}
        </div>
        <label>
          <span>{t("debug.bpCondition")}</span>
          <input className="input mono" autoFocus={target.focus === "condition"} spellCheck={false} placeholder="taps > 3" value={condition} onChange={(e) => setCondition(e.target.value)} />
        </label>
        <label>
          <span>{t("debug.bpHitLabel")}</span>
          <input className="input" inputMode="numeric" placeholder="1" value={hit} onChange={(e) => setHit(e.target.value)} />
        </label>
        <label>
          <span>{t("debug.bpLogLabel")}</span>
          <input className="input mono" autoFocus={target.focus === "log"} spellCheck={false} placeholder="taps = {taps}" value={log} onChange={(e) => setLog(e.target.value)} />
        </label>
        <p className="bp-hint">{t("debug.bpLogHint")}</p>
        <div className="row bp-actions">
          {exists && (
            <button className="btn small ghost danger" onClick={remove}>
              {t("debug.bpRemove")}
            </button>
          )}
          <span className="grow" />
          <button className="btn small" onClick={onClose}>
            {t("common.cancel")}
          </button>
          <button className="btn small primary" onClick={save}>
            {t("common.done")}
          </button>
        </div>
      </div>
    </>
  );
}

function HistoryBar({ path, source }: { path: string; source: CompareSource }) {
  const restore = () => {
    const doc = getDoc(path);
    if (!doc) return;
    doc.model.pushEditOperations([], [{ range: doc.model.getFullModelRange(), text: source.text }], () => null);
    const { setCompare, toast } = useStore.getState();
    setCompare(null);
    toast("success", t("history.restored", { when: historyTime(source.time) }));
  };
  return (
    <div className="history-bar glass">
      <History size={13} />
      <span>{t("history.comparing", { when: historyTime(source.time) })}</span>
      <button className="btn small primary" onClick={restore}>
        {t("history.restore")}
      </button>
      <button className="icon-btn" title={t("common.close")} onClick={() => useStore.getState().setCompare(null)}>
        <X size={13} />
      </button>
    </div>
  );
}

function CompareToggle({ active }: { active: string }) {
  const tracked = useStore((s) => !!s.git?.head && s.git.files.some((f) => samePath(f.path, active) && (f.status === "modified" || f.status === "renamed" || f.status === "conflict")));
  const on = useStore((s) => !!s.compare && samePath(s.compare, active));
  if (!tracked && !on) return null;
  return (
    <button className={`icon-btn compare-toggle${on ? " on" : ""}`} title={on ? t("git.hideDiff") : t("git.showDiff")} onClick={() => useStore.getState().setCompare(on ? null : active)}>
      <FileDiff size={14} />
    </button>
  );
}

function SplitToggle() {
  const on = useStore((s) => !!s.side);
  return (
    <button
      className={`icon-btn split-toggle${on ? " on" : ""}`}
      title={`${on ? t("editor.closeSplit") : t("cmd.splitEditor")} (${keys("Ctrl+\\")})`}
      onClick={() => (on ? useStore.getState().closeBeside() : void useStore.getState().openBeside())}
    >
      <Columns2 size={14} />
    </button>
  );
}

function Visual({ path }: { path: string }) {
  return isCatalogPath(path) ? <AssetView path={path} /> : <ImageView path={path} />;
}

function SidePane({ path, options, share }: { path: string; options: EditorOptions; share: number }) {
  const project = useStore((s) => s.project);
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const shown = useRef(path);
  shown.current = path;
  const image = isVisualPath(path);
  useStore((s) => s.dirtyTick);

  useEffect(() => {
    if (!host.current) return;
    const ed = monaco.editor.create(host.current, { ...BASE_OPTIONS, glyphMargin: false, ...options });
    editor.current = ed;
    let dirtyTimer = 0;
    let saveTimer = 0;
    const onEdit = ed.onDidChangeModelContent(() => {
      const target = shown.current;
      window.clearTimeout(dirtyTimer);
      dirtyTimer = window.setTimeout(() => useStore.getState().touchDirty(), 60);
      touchGitMarks(target);
      const st = useStore.getState();
      if (st.settings?.autoSave) {
        window.clearTimeout(saveTimer);
        saveTimer = window.setTimeout(() => void st.save(target), 1200);
      }
    });
    const onFocus = ed.onDidFocusEditorText(() => useStore.getState().setSideFocus(true));
    const onBlur = ed.onDidBlurEditorText(() => useStore.getState().setSideFocus(false));
    return () => {
      window.clearTimeout(dirtyTimer);
      onEdit.dispose();
      onFocus.dispose();
      onBlur.dispose();
      ed.dispose();
      editor.current = null;
      useStore.getState().setSideFocus(false);
    };
  }, []);

  useEffect(() => {
    editor.current?.updateOptions(options);
  }, [options]);

  useEffect(() => {
    editor.current?.setModel(image ? null : (getDoc(path)?.model ?? null));
  }, [path, image]);

  const dir = project ? dirname(relative(project.root, path)) : "";
  return (
    <div className="split-pane" style={{ flex: `${share} 1 0` }}>
      <div className="split-head">
        <FileIcon path={path} size={13} />
        <span className="ellipsis">{basename(path)}</span>
        {isDirty(path) && <span className="dirty-dot" />}
        {dir && dir !== "." && <span className="faint ellipsis split-dir">{dir}</span>}
        <span className="grow" />
        <button className="icon-btn" title={`${t("editor.closeSplit")} (${keys("Ctrl+\\")})`} onClick={() => useStore.getState().closeBeside()}>
          <X size={13} />
        </button>
      </div>
      <div className="split-host">
        <div ref={host} style={{ position: "absolute", inset: 0, visibility: image ? "hidden" : "visible" }} />
        {image && <Visual path={path} />}
      </div>
    </div>
  );
}

function Shortcut({ value }: { value: string }) {
  return (
    <span>
      {keys(value)
        .split("+")
        .map((k, i) => (
          <kbd key={i}>{k}</kbd>
        ))
        .reduce<React.ReactNode[]>((acc, el, i) => (i ? [...acc, " ", el] : [el]), [])}
    </span>
  );
}

function EmptyEditor() {
  const project = useStore((s) => s.project);
  const rows: [string, string][] = [
    [t("editor.hint.quickOpen"), "Ctrl+P"],
    [t("editor.hint.build"), "Ctrl+B"],
    [t("editor.hint.run"), "Ctrl+R"],
    [t("editor.hint.find"), "Ctrl+Shift+F"],
    [t("editor.hint.library"), "Ctrl+Shift+L"],
    [t("editor.hint.devices"), "Ctrl+Shift+2"],
  ];
  return (
    <div className="editor-empty">
      <div>
        <div className="big">{project ? t("editor.noEditor") : t("editor.noProject")}</div>
        <div className="kbd-list">
          {rows.map(([label, shortcut]) => (
            <span key={label} style={{ display: "contents" }}>
              <span>{label}</span>
              <Shortcut value={shortcut} />
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

export function EditorArea() {
  const host = useRef<HTMLDivElement>(null);
  const diffHost = useRef<HTMLDivElement>(null);
  const editor = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const diff = useRef<monaco.editor.IStandaloneDiffEditor | null>(null);
  const current = useRef<string | null>(null);
  const active = useStore((s) => s.active);
  const compare = useStore((s) => s.compare);
  const head = useStore((s) => s.git?.head ?? null);
  const comparing = !!compare && !!active && samePath(compare, active);
  const compareSource = useStore((s) => s.compareSource);
  const image = !!active && isVisualPath(active);
  const reveal = useStore((s) => s.reveal);
  const diagnostics = useStore((s) => s.diagnostics);
  const settings = useStore((s) => s.settings);
  const hasTabs = useStore((s) => s.tabs.length > 0);
  const canvasOpen = useStore((s) => s.canvas);
  const iosProject = useStore((s) => s.project?.kind === "iosApp");
  const showCanvas = canvasOpen && iosProject && !!active && active.toLowerCase().endsWith(".swift");
  const canvasSize = usePanelSize("canvas", 460, 320, 960);
  const side = useStore((s) => s.side);
  const [share, setShare] = useState(() => {
    try {
      const saved = Number(localStorage.getItem("xwc.split.share"));
      return saved >= 0.2 && saved <= 0.8 ? saved : 0.5;
    } catch {
      return 0.5;
    }
  });
  const shareBase = useRef<number | null>(null);
  const resizeSplit = (delta: number) => {
    const main = host.current?.parentElement;
    const beside = main?.parentElement?.querySelector<HTMLElement>(".split-pane");
    if (!main || !beside) return;
    shareBase.current ??= share;
    const total = main.clientWidth + beside.clientWidth;
    if (total > 0) setShare(Math.max(0.2, Math.min(0.8, shareBase.current - delta / total)));
  };
  const endSplit = () => {
    shareBase.current = null;
    try {
      localStorage.setItem("xwc.split.share", String(share));
    } catch {}
  };

  const fontSize = settings?.editorFontSize ?? 13;
  const options = useMemo<EditorOptions>(
    () => ({
      fontFamily: editorFontFamily(settings?.editorFont),
      fontSize,
      lineHeight: Math.round(fontSize * (settings?.editorLineHeight ?? 1.6)),
      fontLigatures: settings?.fontLigatures ?? true,
      minimap: { enabled: settings?.minimap ?? false, renderCharacters: false, scale: 2, showSlider: "mouseover" },
      wordWrap: settings?.wordWrap ? "on" : "off",
      lineNumbers: settings?.lineNumbers === false ? "off" : "on",
      guides: { indentation: settings?.indentGuides ?? true, bracketPairs: false },
      stickyScroll: { enabled: settings?.stickyScroll ?? true },
      cursorSmoothCaretAnimation: settings?.smoothCaret === false ? "off" : "on",
      cursorStyle: settings?.cursorStyle === "block" ? "block" : settings?.cursorStyle === "underline" ? "underline" : "line",
      tabSize: settings?.tabSize ?? 4,
      insertSpaces: settings?.insertSpaces ?? true,
    }),
    [settings, fontSize],
  );

  useEffect(() => {
    if (!host.current) return;
    const ed = monaco.editor.create(host.current, { ...BASE_OPTIONS, glyphMargin: true, ...options });
    editor.current = ed;
    setMainEditor(ed);
    const watchAction = ed.addAction({
      id: "xwincode.addWatch",
      label: t("debug.watchSelection"),
      contextMenuGroupId: "navigation",
      contextMenuOrder: 1,
      precondition: "editorHasSelection",
      run: (e) => {
        const model = e.getModel();
        const sel = e.getSelection();
        if (model && sel) addWatch(model.getValueInRange(sel));
      },
    });
    const askAction = ed.addAction({
      id: "xwincode.askAssistant",
      label: t("cmd.askAssistant"),
      contextMenuGroupId: "navigation",
      contextMenuOrder: 0,
      precondition: "editorHasSelection",
      run: () => askAboutSelection(),
    });
    void document.fonts.ready.then(() => monaco.editor.remeasureFonts());

    let dirtyTimer = 0;
    let saveTimer = 0;
    const sub1 = ed.onDidChangeModelContent(() => {
      window.clearTimeout(dirtyTimer);
      dirtyTimer = window.setTimeout(() => useStore.getState().touchDirty(), 60);
      if (current.current) touchGitMarks(current.current);
      const st = useStore.getState();
      if (st.settings?.autoSave) {
        window.clearTimeout(saveTimer);
        const path = current.current;
        saveTimer = window.setTimeout(() => path && void st.save(path), 1200);
      }
    });
    const sub2 = ed.onDidChangeCursorSelection((e) => {
      const model = ed.getModel();
      const sel = model ? model.getValueInRange(e.selection).length : 0;
      useStore.getState().setCursor({ line: e.selection.positionLineNumber, column: e.selection.positionColumn, selection: sel });
    });
    const onInsert = (e: Event) => {
      const text = (e as CustomEvent<string>).detail;
      if (!ed.getModel() || !text) return;
      ed.focus();
      const snippets = ed.getContribution("snippetController2") as unknown as { insert(template: string): void } | null;
      if (snippets) snippets.insert(text);
      else ed.trigger("library", "type", { text });
    };
    window.addEventListener("xwc:insert-snippet", onInsert);
    return () => {
      window.removeEventListener("xwc:insert-snippet", onInsert);
      sub1.dispose();
      sub2.dispose();
      askAction.dispose();
      watchAction.dispose();
      setMainEditor(null);
      ed.dispose();
      editor.current = null;
      diff.current?.dispose();
      diff.current = null;
    };
  }, []);

  useEffect(() => {
    if (!comparing || !active || !diffHost.current) return;
    const doc = getDoc(active);
    if (!doc) return;
    let cancelled = false;
    let original: monaco.editor.ITextModel | null = null;
    void (compareSource ? Promise.resolve(compareSource.text) : originalText(active)).then((text) => {
      if (cancelled || !diffHost.current || doc.model.isDisposed()) return;
      original = monaco.editor.createModel(text ?? "", doc.model.getLanguageId());
      diff.current ??= monaco.editor.createDiffEditor(diffHost.current, {
        automaticLayout: true,
        originalEditable: false,
        renderSideBySide: true,
        useInlineViewWhenSpaceIsLimited: true,
        renderSideBySideInlineBreakpoint: 760,
        renderMarginRevertIcon: true,
        ignoreTrimWhitespace: false,
        scrollBeyondLastLine: false,
        smoothScrolling: true,
        padding: { top: 10, bottom: 10 },
        scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, useShadows: false },
        fixedOverflowWidgets: true,
        ...options,
        minimap: { enabled: false },
        stickyScroll: { enabled: false },
      });
      diff.current.setModel({ original, modified: doc.model });
      diff.current.getModifiedEditor().focus();
    });
    return () => {
      cancelled = true;
      diff.current?.setModel(null);
      original?.dispose();
    };
  }, [comparing, active, head, compareSource]);

  useEffect(() => {
    editor.current?.updateOptions(options);
    diff.current?.updateOptions({ ...options, minimap: { enabled: false }, stickyScroll: { enabled: false } });
    setModelOptions({ tabSize: options.tabSize, insertSpaces: options.insertSpaces });
    void document.fonts.load(`${options.fontSize}px ${options.fontFamily}`).then(() => monaco.editor.remeasureFonts());
  }, [options]);

  useEffect(() => {
    const ed = editor.current;
    if (!ed) return;
    const prev = current.current ? getDoc(current.current) : undefined;
    if (prev) prev.viewState = ed.saveViewState();
    const next = active ? getDoc(active) : undefined;
    ed.setModel(next?.model ?? null);
    if (next?.viewState) ed.restoreViewState(next.viewState);
    current.current = active;
    if (next) ed.focus();
  }, [active]);

  useEffect(() => {
    const ed = editor.current;
    if (!ed || !reveal || !active || !samePath(reveal.path, active)) return;
    const pos = { lineNumber: reveal.line, column: reveal.column };
    if (reveal.endLine !== undefined) {
      ed.setSelection(new monaco.Selection(reveal.endLine, reveal.endColumn ?? 1, reveal.line, reveal.column));
      ed.revealPositionInCenterIfOutsideViewport(pos, monaco.editor.ScrollType.Smooth);
    } else {
      ed.setPosition(pos);
      ed.revealPositionInCenterIfOutsideViewport(pos, monaco.editor.ScrollType.Smooth);
    }
    ed.focus();
  }, [reveal, active]);

  useEffect(() => {
    applyDiagnostics(diagnostics);
  }, [diagnostics, active]);

  useEffect(() => {
    const ed = editor.current;
    if (!ed) return;
    const marks = ed.createDecorationsCollection();
    let timer = 0;
    const render = () => {
      const model = ed.getModel();
      marks.set(model ? markDecorations(scanMarks(model)) : []);
    };
    const later = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(render, 250);
    };
    render();
    const onModel = ed.onDidChangeModel(render);
    const onEdit = ed.onDidChangeModelContent(later);
    return () => {
      window.clearTimeout(timer);
      onModel.dispose();
      onEdit.dispose();
      marks.clear();
    };
  }, []);

  useEffect(() => {
    const ed = editor.current;
    if (!ed) return;
    const blame = ed.createDecorationsCollection();
    let timer = 0;
    let seq = 0;
    const md = (s: string) => s.replace(/[\\`*_{}[\]()#+\-.!|<>]/g, "\\$&");
    const update = () => {
      window.clearTimeout(timer);
      const mine = ++seq;
      blame.clear();
      timer = window.setTimeout(async () => {
        const model = ed.getModel();
        const pos = ed.getPosition();
        if (!model || !pos || !useStore.getState().settings?.inlineBlame) return;
        const path = allDocs().find((d) => d.model === model)?.path;
        if (!path) return;
        const info = await blameFor(path);
        if (mine !== seq || ed.getModel() !== model || !info || model.isDisposed()) return;
        const line = Math.min(pos.lineNumber, model.getLineCount());
        const c = info.commits[info.lines[line - 1]];
        if (!c) return;
        const fresh = isUncommitted(c.hash);
        const when = new Date(c.time * 1000);
        const text = fresh ? t("blame.uncommitted") : `${c.author}, ${relativeTime(when.toISOString())} · ${c.summary}`;
        const end = model.getLineMaxColumn(line);
        blame.set([
          {
            range: new monaco.Range(line, end, line, end),
            options: {
              showIfCollapsed: true,
              after: { content: `\u2003${text}`, inlineClassName: "blame-inline", cursorStops: monaco.editor.InjectedTextCursorStops.None },
              hoverMessage: fresh ? undefined : { value: `**${md(c.summary)}**\n\n${md(c.author)} · ${md(when.toLocaleString(locale()))} · \`${c.hash.slice(0, 8)}\`` },
            },
          },
        ]);
      }, 300);
    };
    update();
    const onCursor = ed.onDidChangeCursorPosition(update);
    const onModel = ed.onDidChangeModel(update);
    const unsub = useStore.subscribe((s, prev) => {
      if (s.settings?.inlineBlame !== prev.settings?.inlineBlame || s.git?.head !== prev.git?.head) update();
    });
    return () => {
      window.clearTimeout(timer);
      seq++;
      onCursor.dispose();
      onModel.dispose();
      unsub();
      blame.clear();
    };
  }, []);

  useEffect(() => {
    const ed = editor.current;
    if (!ed) return;
    const points = ed.createDecorationsCollection();
    const here = ed.createDecorationsCollection();
    const hint = ed.createDecorationsCollection();
    const swift = () => {
      const model = ed.getModel();
      const path = model ? allDocs().find((d) => d.model === model)?.path : undefined;
      return path && /\.swift$/i.test(path) ? path : null;
    };
    const render = () => {
      const path = swift();
      const model = ed.getModel();
      if (!path || !model) {
        points.clear();
        here.clear();
        return;
      }
      const lines = breakpointsFor(path).filter((l) => l <= model.getLineCount());
      const loc = currentLocation();
      const at = loc && samePath(loc.path, path) ? loc.line : null;
      points.set(
        lines.map((line) => {
          const o = bpOptionsFor(path, line);
          const kind = o.disabled ? " off" : o.logMessage ? " log" : o.condition || o.hitCondition ? " cond" : "";
          return {
            range: new monaco.Range(line, 1, line, 1),
            options: {
              glyphMarginClassName: `xwc-bp${kind}`,
              glyphMarginHoverMessage: { value: bpHover(o) },
              stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
            },
          };
        }),
      );
      here.set(at ? [{ range: new monaco.Range(at, 1, at, 1), options: { isWholeLine: true, className: "xwc-debug-line", glyphMarginClassName: lines.includes(at) ? "xwc-bp xwc-bp-hit" : "xwc-debug-arrow" } }] : []);
      if (at) ed.revealLineInCenterIfOutsideViewport(at, monaco.editor.ScrollType.Smooth);
    };
    render();
    const unsub = useDebug.subscribe(render);
    const onModel = ed.onDidChangeModel(render);
    const onEdit = ed.onDidChangeModelContent(() => {
      const path = swift();
      if (!path) return;
      const moved = points.getRanges().map((r) => r.startLineNumber);
      const saved = breakpointsFor(path);
      if (moved.length !== saved.length || moved.some((l, i) => l !== saved[i])) setBreakpointsFor(path, moved);
    });
    const onDown = ed.onMouseDown((e) => {
      if (e.target.type !== monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN || !e.event.leftButton) return;
      const path = swift();
      const line = e.target.position?.lineNumber;
      if (path && line) toggleBreakpoint(path, line);
    });
    const onMove = ed.onMouseMove((e) => {
      const line = e.target.type === monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN && swift() ? e.target.position?.lineNumber : undefined;
      hint.set(line ? [{ range: new monaco.Range(line, 1, line, 1), options: { glyphMarginClassName: "xwc-bp-hint" } }] : []);
    });
    const onLeave = ed.onMouseLeave(() => hint.clear());
    const onMenu = ed.onContextMenu((e) => {
      if (e.target.type !== monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN) return;
      const path = swift();
      const line = e.target.position?.lineNumber;
      if (path && line) window.dispatchEvent(new CustomEvent<BpTarget>("xwc:bp-menu", { detail: { path, line, x: e.event.posx, y: e.event.posy } }));
    });
    return () => {
      unsub();
      onModel.dispose();
      onEdit.dispose();
      onDown.dispose();
      onMove.dispose();
      onLeave.dispose();
      onMenu.dispose();
      points.clear();
      here.clear();
      hint.clear();
    };
  }, []);

  return (
    <>
      {hasTabs && <TabBar />}
      {hasTabs && <JumpBar />}
      <BreakpointMenu />
      <div className="editor-split">
        <div className="editor-host" style={side ? { flex: `${1 - share} 1 0` } : undefined}>
          <div ref={host} style={{ position: "absolute", inset: 0, visibility: active && !comparing && !image ? "visible" : "hidden", opacity: comparing || image ? 0 : 1 }} />
          <div ref={diffHost} className="diff-host" style={{ display: comparing ? "block" : "none" }} />
          {comparing && compareSource && active && <HistoryBar path={active} source={compareSource} />}
          {image && active && <Visual path={active} />}
          {!active && <EmptyEditor />}
        </div>
        {side && (
          <>
            <Resizer axis="x" onDrag={resizeSplit} onEnd={endSplit} />
            <SidePane path={side} options={options} share={share} />
          </>
        )}
        {showCanvas && active && (
          <>
            <Resizer axis="x" onDrag={(d) => canvasSize.drag(-d)} onEnd={canvasSize.end} />
            <div className="canvas-pane" style={{ width: canvasSize.size }}>
              <Suspense fallback={<div className="canvas-empty">{t("canvas.loading")}</div>}>
                <Canvas path={active} onClose={() => useStore.getState().toggleCanvas(false)} />
              </Suspense>
            </div>
          </>
        )}
      </div>
    </>
  );
}

export function focusEditor() {
  (document.querySelector(".editor-host textarea") as HTMLTextAreaElement | null)?.focus();
}
