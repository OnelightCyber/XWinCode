import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import {
  ArrowUp,
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  FileCode2,
  FilePlus2,
  Eye,
  FlaskConical,
  FolderTree,
  Hammer,
  KeyRound,
  Paperclip,
  Play,
  Search,
  Settings2,
  Sparkles,
  Square,
  SquarePen,
  Undo2,
  X,
  Zap,
} from "lucide-react";
import { t, type TKey } from "../i18n";
import { modelLabel, needsSetup, type AiItem, type ToolState, useAi } from "../lib/ai";
import { diffRows } from "../lib/diff";
import { api } from "../lib/ipc";
import { basename, relative } from "../lib/paths";
import { useStore } from "../lib/store";
import type { AiKeyStatus } from "../lib/types";
import "./assistant.css";

function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(`[^`\n]+`|\*\*[^*\n]+\*\*)/g;
  let last = 0;
  let n = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const token = m[0];
    out.push(token.startsWith("`") ? <code key={`${key}-${n++}`}>{token.slice(1, -1)}</code> : <strong key={`${key}-${n++}`}>{token.slice(2, -2)}</strong>);
    last = m.index + token.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function CodeBlock({ code, lang }: { code: string; lang: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard.writeText(code).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    });
  };
  return (
    <div className="ai-code">
      <div className="ai-code-head">
        <span>{lang || "code"}</span>
        <button className="icon-btn" title={t("common.copy")} onClick={copy}>
          {copied ? <Check size={13} /> : <Copy size={13} />}
        </button>
      </div>
      <pre>
        <code>{code}</code>
      </pre>
    </div>
  );
}

function Prose({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let k = 0;
  const flush = (chunk: string) => {
    const paragraphs = chunk.split(/\n{2,}/);
    for (const para of paragraphs) {
      if (!para.trim()) continue;
      const lines = para.split("\n");
      if (lines.every((l) => /^\s*([-*]|\d+\.)\s+/.test(l) || !l.trim())) {
        const ordered = /^\s*\d+\./.test(lines[0]);
        const items = lines.filter((l) => l.trim()).map((l, j) => <li key={j}>{inline(l.replace(/^\s*([-*]|\d+\.)\s+/, ""), `${k}-${j}`)}</li>);
        blocks.push(ordered ? <ol key={k++}>{items}</ol> : <ul key={k++}>{items}</ul>);
        continue;
      }
      const heading = /^#{1,6}\s+(.*)$/.exec(lines[0]);
      if (heading && lines.length === 1) {
        blocks.push(
          <p key={k++} className="ai-h">
            {inline(heading[1], String(k))}
          </p>,
        );
        continue;
      }
      blocks.push(
        <p key={k++}>
          {lines.map((l, j) => (
            <span key={j}>
              {j > 0 && <br />}
              {inline(l, `${k}-${j}`)}
            </span>
          ))}
        </p>,
      );
    }
  };
  let prose: string[] = [];
  let code: string[] | null = null;
  let fence = "";
  let lang = "";
  for (const line of text.split("\n")) {
    if (code === null) {
      const open = /^(`{3,})\s*([^`\s]*)\s*$/.exec(line);
      if (open) {
        flush(prose.join("\n"));
        prose = [];
        code = [];
        fence = open[1];
        lang = open[2];
      } else prose.push(line);
    } else if (line.trim().startsWith(fence) && /^`+$/.test(line.trim())) {
      blocks.push(<CodeBlock key={k++} code={code.join("\n")} lang={lang} />);
      code = null;
    } else code.push(line);
  }
  if (code !== null) blocks.push(<CodeBlock key={k++} code={code.join("\n")} lang={lang} />);
  else flush(prose.join("\n"));
  return <div className="ai-prose">{blocks}</div>;
}

const TOOL_ICON: Record<string, ReactNode> = {
  read: <FileCode2 size={12} />,
  list: <FolderTree size={12} />,
  search: <Search size={12} />,
  build: <Hammer size={12} />,
  test: <FlaskConical size={12} />,
  look: <Eye size={12} />,
  run: <Play size={12} />,
};

function ToolRow({ name, detail, state, image }: { name: string; detail: string; state?: ToolState; image?: string }) {
  const [large, setLarge] = useState(false);
  const key = (TOOL_ICON[name] ? `ai.tool.${name}` : "ai.tool.other") as TKey;
  return (
    <>
      <div className={`ai-tool${state ? ` ${state}` : ""}`}>
        {TOOL_ICON[name] ?? <Sparkles size={12} />}
        <span>{t(key, { detail: detail || (state ? "" : "."), name }).trim()}</span>
        {state === "running" && <i className="ai-spin" />}
        {state === "done" && <Check size={12} />}
        {state === "failed" && <X size={12} />}
      </div>
      {image && (
        <button className={`ai-shot${large ? " large" : ""}`} title={t("ai.tool.zoom")} onClick={() => setLarge(!large)}>
          <img src={`data:image/jpeg;base64,${image}`} alt="" />
        </button>
      )}
    </>
  );
}

function EditCard({ item }: { item: Extract<AiItem, { kind: "edit" }> }) {
  const project = useStore((s) => s.project);
  const openFile = useStore((s) => s.openFile);
  const busy = useAi((s) => s.busy);
  const { apply, reject, revert } = useAi.getState();
  const [open, setOpen] = useState(item.state !== "applied" && !useAi.getState().auto);
  const rows = useMemo(() => diffRows(item.original ?? "", item.proposed), [item.original, item.proposed]);
  const added = rows.filter((r) => r.kind === "add").length;
  const removed = rows.filter((r) => r.kind === "del").length;
  const shown = rows.slice(0, 400);
  const rel = project ? relative(project.root, item.path) : item.path;
  return (
    <div className={`ai-edit ${item.state}`}>
      <div className="ai-edit-head">
        <button className="ai-edit-toggle" onClick={() => setOpen(!open)}>
          {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          {item.original === null ? <FilePlus2 size={13} /> : <FileCode2 size={13} />}
          <span className="ai-edit-name" title={rel}>
            {basename(item.path)}
          </span>
          {item.original === null && <span className="ai-badge">{t("ai.edit.new")}</span>}
          <span className="ai-stat">
            <span className="add">+{added}</span> <span className="del">−{removed}</span>
          </span>
        </button>
        <div className="ai-edit-actions">
          {item.state === "pending" && (
            <>
              <button className="btn small ghost" onClick={() => reject(item.id)}>
                {t("ai.edit.reject")}
              </button>
              <button className="btn small primary" onClick={() => void apply(item.id)}>
                {t("ai.edit.apply")}
              </button>
            </>
          )}
          {item.state === "applied" && (
            <>
              <span className="ai-state ok" title={t("ai.edit.applied")}>
                <Check size={12} />
              </span>
              <button className="btn small ghost" onClick={() => void openFile(item.path)}>
                {t("common.open")}
              </button>
              <button className="icon-btn" title={t("ai.edit.undo")} disabled={busy} onClick={() => void revert(item.id)}>
                <Undo2 size={13} />
              </button>
            </>
          )}
          {item.state === "rejected" && <span className="ai-state">{t("ai.edit.rejected")}</span>}
          {item.state === "undone" && <span className="ai-state">{t("ai.edit.undone")}</span>}
          {item.state === "stale" && <span className="ai-state warn">{t("ai.edit.stale")}</span>}
        </div>
      </div>
      {open && (
        <div className="ai-diff">
          {shown.map((r, i) =>
            r.kind === "gap" ? (
              <div key={i} className="ai-diff-gap">
                {t("ai.edit.hidden", { count: Number(r.text) })}
              </div>
            ) : (
              <div key={i} className={`ai-diff-row ${r.kind}`}>
                <span className="ln">{r.kind === "del" ? "" : r.line}</span>
                <span className="sign">{r.kind === "add" ? "+" : r.kind === "del" ? "−" : " "}</span>
                <span className="tx">{r.text || " "}</span>
              </div>
            ),
          )}
          {rows.length > shown.length && <div className="ai-diff-gap">{t("ai.edit.hidden", { count: rows.length - shown.length })}</div>}
        </div>
      )}
    </div>
  );
}

function Reply({ item, live }: { item: Extract<AiItem, { kind: "reply" }>; live: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="ai-reply">
      {item.thinking && (
        <div className={`ai-think${open ? " open" : ""}`}>
          <button onClick={() => setOpen(!open)}>
            <Brain size={12} />
            {live && !item.text ? t("ai.thinking") : t("ai.thoughts")}
            {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </button>
          {open && <div className="ai-think-body">{item.thinking}</div>}
        </div>
      )}
      {item.text && <Prose text={item.text} />}
    </div>
  );
}

function Empty({ keys, onPick }: { keys: AiKeyStatus | null; onPick: (text: string) => void }) {
  const settings = useStore((s) => s.settings);
  const openSheet = useStore((s) => s.openSheet);
  const missing = !!settings && needsSetup(settings, keys);
  const suggestions: TKey[] = ["ai.suggest.explain", "ai.suggest.bugs", "ai.suggest.preview", "ai.suggest.tests"];
  return (
    <div className="ai-empty">
      <div className="ai-empty-icon">
        <Sparkles size={22} />
      </div>
      <h3>{t("ai.empty.title")}</h3>
      <p>{t("ai.empty.hint")}</p>
      {missing ? (
        <button className="btn small primary" onClick={() => openSheet("settings", "ai")}>
          <KeyRound size={13} /> {t("ai.setup")}
        </button>
      ) : (
        <div className="ai-suggest">
          {suggestions.map((s) => (
            <button key={s} onClick={() => onPick(t(s))}>
              {t(s)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function fmt(n: number): string {
  return n >= 10000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
}

export function Assistant({ width }: { width: number }) {
  const items = useAi((s) => s.items);
  const busy = useAi((s) => s.busy);
  const usage = useAi((s) => s.usage);
  const attachment = useAi((s) => s.attachment);
  const includeFile = useAi((s) => s.includeFile);
  const focusTick = useAi((s) => s.focusTick);
  const auto = useAi((s) => s.auto);
  const turnStart = useAi((s) => s.turnStart);
  const settings = useStore((s) => s.settings);
  const active = useStore((s) => s.active);
  const selection = useStore((s) => s.cursor.selection);
  const sheet = useStore((s) => s.sheet);
  const { send, stop, reset, attach, setIncludeFile, applyAll, revertAll, setAuto } = useAi.getState();
  const { toggle, openSheet } = useStore.getState();
  const [draft, setDraft] = useState("");
  const [keys, setKeys] = useState<AiKeyStatus | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const stick = useRef(true);

  useEffect(() => {
    if (sheet) return;
    void api
      .aiKeys()
      .then(setKeys)
      .catch(() => setKeys(null));
  }, [sheet]);

  useEffect(() => {
    input.current?.focus();
  }, [focusTick]);

  useEffect(() => {
    const el = list.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [items, busy]);

  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [draft]);

  const submit = (text = draft) => {
    if (!text.trim() || busy) return;
    stick.current = true;
    setDraft("");
    void send(text);
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    } else if (e.key === "Escape" && busy) {
      e.preventDefault();
      stop();
    }
  };

  const pending = items.filter((i) => i.kind === "edit" && i.state === "pending").length;
  const written = items.slice(turnStart).filter((i) => i.kind === "edit" && i.state === "applied").length;
  const lastKind = items[items.length - 1]?.kind;
  const fileChip = active ? (selection > 0 ? t("ai.chip.selection", { file: basename(active) }) : basename(active)) : null;

  return (
    <aside className="assistant glass" style={{ width }}>
      <header className="ai-head">
        <Sparkles size={14} className="ai-logo" />
        <span className="ai-title">{t("ai.title")}</span>
        <button className="ai-model" title={t("ai.changeModel")} onClick={() => openSheet("settings", "ai")}>
          {settings ? modelLabel(settings) || t("ai.noModel") : ""}
          <Settings2 size={11} />
        </button>
        <span className="spacer" />
        <button className="icon-btn" title={t("ai.newChat")} onClick={() => reset()} disabled={!items.length}>
          <SquarePen size={14} />
        </button>
        <button className="icon-btn" title={t("common.close")} onClick={() => toggle("assistant")}>
          <X size={14} />
        </button>
      </header>
      <div
        className="ai-list"
        ref={list}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
      >
        {!items.length && <Empty keys={keys} onPick={(text) => submit(text)} />}
        {items.map((item, n) => {
          switch (item.kind) {
            case "user":
              return (
                <div key={item.id} className="ai-user">
                  {item.chips.length > 0 && (
                    <div className="ai-user-chips">
                      {item.chips.map((c, j) => (
                        <span key={j}>
                          <Paperclip size={10} /> {c}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="ai-user-text">{item.text}</div>
                </div>
              );
            case "reply":
              return <Reply key={item.id} item={item} live={busy && n === items.length - 1} />;
            case "tool":
              return <ToolRow key={item.id} name={item.name} detail={item.detail} state={item.state} image={item.image} />;
            case "edit":
              return <EditCard key={item.id} item={item} />;
            case "note":
              return (
                <div key={item.id} className={`ai-note ${item.tone}`}>
                  {item.text}
                </div>
              );
          }
        })}
        {busy && lastKind !== "reply" && (
          <div className="ai-typing">
            <span />
            <span />
            <span />
          </div>
        )}
      </div>
      {pending > 1 && !busy && (
        <div className="ai-bulk">
          <span>{t("ai.edit.pending", { count: pending })}</span>
          <button className="btn small primary" onClick={() => void applyAll()}>
            {t("ai.edit.applyAll")}
          </button>
        </div>
      )}
      {pending < 2 && written > 1 && !busy && (
        <div className="ai-bulk">
          <span>{t("ai.edit.written", { count: written })}</span>
          <button className="btn small" onClick={() => void revertAll()}>
            <Undo2 size={12} /> {t("ai.edit.undoAll")}
          </button>
        </div>
      )}
      <div className="ai-compose">
        <div className="ai-chips">
          <button className={`ai-chip ai-auto${auto ? " on" : ""}`} aria-pressed={auto} disabled={busy} title={t("ai.auto.hint")} onClick={() => setAuto(!auto)}>
            <Zap size={11} />
            {t("ai.auto")}
          </button>
          {fileChip && (
            <button className={`ai-chip${includeFile ? " on" : ""}`} title={t("ai.chip.fileHint")} onClick={() => setIncludeFile(!includeFile)}>
              <FileCode2 size={11} />
              {fileChip}
            </button>
          )}
          {attachment && (
            <span className="ai-chip on">
              <Paperclip size={11} />
              {attachment.label}
              <button title={t("common.clear")} onClick={() => attach(null)}>
                <X size={10} />
              </button>
            </span>
          )}
          {usage && (
            <span
              className="ai-usage"
              title={t("ai.usage", { input: usage.input, output: usage.output, cached: usage.cacheRead, written: usage.cacheWrite, model: usage.model })}
            >
              {fmt(usage.input + usage.cacheRead + usage.cacheWrite)} → {fmt(usage.output)}
            </span>
          )}
        </div>
        <div className="ai-box">
          <textarea
            ref={input}
            rows={1}
            value={draft}
            placeholder={t("ai.placeholder")}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onKey}
          />
          {busy ? (
            <button className="ai-send stop" title={t("ai.stop")} onClick={() => stop()}>
              <Square size={11} fill="currentColor" />
            </button>
          ) : (
            <button className="ai-send" title={t("ai.send")} disabled={!draft.trim()} onClick={() => submit()}>
              <ArrowUp size={14} />
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}
