import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, X } from "lucide-react";
import { t } from "../../i18n";
import type { StateEntry } from "../../lib/preview/runtime";
import type { Mod, ViewNode } from "../../lib/preview/types";
import { Dbl, describe, isNum, isT, num, type V } from "../../lib/preview/values";
import { useNetwork } from "../../lib/network";
import { Seg, Select, Switch } from "../Controls";
import { NetworkView } from "./NetworkView";

export type DockTab = "tree" | "state" | "network";

interface Row {
  node: ViewNode;
  depth: number;
  kids: boolean;
}

function detail(n: ViewNode): string {
  const p = n.props;
  const pick = (v: unknown) => (typeof v === "string" && v ? v : "");
  if (n.type === "Text") return pick(p.text) ? `“${pick(p.text)}”` : "";
  if (n.type === "Image") return pick(p.system) || pick(p.name);
  return pick(p.title) || pick(p.placeholder);
}

const MOD_NAMES: Record<string, string> = { foreground: "foregroundStyle", navTitle: "navigationTitle", fill: "fill", glass: "glassEffect", onTap: "onTapGesture", align: "multilineTextAlignment", rowBg: "listRowBackground", rowSep: "listRowSeparator", rowInsets: "listRowInsets", scrollBg: "scrollContentBackground", effect: "effect", inset: "safeAreaInset", accessory: "tabViewBottomAccessory", aspect: "aspectRatio", scale: "scaleEffect", rotation: "rotationEffect", textCase: "textCase", lineStyle: "lineStyle", gridSpan: "gridCellColumns", menu: "contextMenu", swipe: "swipeActions", move: "onMove", refresh: "refreshable", search: "searchable", select: "selection", sheetStyle: "presentationDetents" };

const PRESENT_NAMES: Record<string, string> = { sheet: "sheet", cover: "fullScreenCover", popover: "popover", alert: "alert", dialog: "confirmationDialog" };

const GESTURE_NAMES: Record<string, string> = { drag: "DragGesture", longPress: "onLongPressGesture", tap: "TapGesture", magnify: "MagnifyGesture", rotate: "RotateGesture" };

function modName(m: Mod): string {
  if (m.m === "effect") return m.kind;
  if (m.m === "present") return PRESENT_NAMES[m.kind];
  if (m.m === "gesture") return GESTURE_NAMES[m.kind];
  return MOD_NAMES[m.m] ?? m.m;
}

function modsOf(n: ViewNode): string {
  const names = (n.mods ?? []).map(modName);
  if (!names.length) return "";
  const shown = names.slice(0, 3).map((x) => `.${x}`).join(" ");
  return names.length > 3 ? `${shown} +${names.length - 3}` : shown;
}

function flatten(tree: ViewNode | null, closed: Set<string>): Row[] {
  const rows: Row[] = [];
  const walk = (n: ViewNode, depth: number) => {
    if (rows.length >= 1500) return;
    const kids = [...(n.label ?? []), ...(n.children ?? [])];
    rows.push({ node: n, depth, kids: kids.length > 0 });
    if (closed.has(n.id)) return;
    for (const k of kids) walk(k, depth + 1);
  };
  if (tree) walk(tree, 0);
  return rows;
}

function TreeView({ tree, picked, onPick, stage }: { tree: ViewNode | null; picked: string | null; onPick: (id: string) => void; stage: HTMLElement | null }) {
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const rows = useMemo(() => flatten(tree, closed), [tree, closed]);
  const list = useRef<HTMLDivElement>(null);
  const lit = useRef<Element | null>(null);

  const light = (id: string | null) => {
    lit.current?.classList.remove("pv-hl");
    lit.current = id ? (stage?.querySelector(`[data-pv="${CSS.escape(id)}"]`) ?? null) : null;
    lit.current?.classList.add("pv-hl");
  };
  useEffect(() => () => light(null), []);

  useEffect(() => {
    if (!picked) return;
    list.current?.querySelector(`[data-row="${CSS.escape(picked)}"]`)?.scrollIntoView({ block: "nearest" });
  }, [picked]);

  if (!rows.length) return <div className="dock-empty">{t("canvas.dock.noTree")}</div>;
  return (
    <div className="dock-list" ref={list} onMouseLeave={() => light(null)}>
      {rows.map(({ node, depth, kids }) => {
        const info = detail(node);
        const mods = modsOf(node);
        return (
          <div
            key={node.id}
            data-row={node.id}
            className={`dock-row${picked === node.id ? " on" : ""}${node.src?.length ? "" : " muted"}`}
            style={{ paddingLeft: 6 + depth * 12 }}
            onMouseEnter={() => light(node.id)}
            onClick={() => onPick(node.id)}
            title={node.src?.length ? t("canvas.dock.reveal") : undefined}
          >
            <button
              className={`dock-twisty${kids ? "" : " none"}${closed.has(node.id) ? "" : " open"}`}
              tabIndex={-1}
              onClick={(e) => {
                e.stopPropagation();
                if (!kids) return;
                setClosed((s) => {
                  const next = new Set(s);
                  if (!next.delete(node.id)) next.add(node.id);
                  return next;
                });
              }}
            >
              <ChevronRight size={11} />
            </button>
            <span className="dock-type">{node.type}</span>
            {info && <span className="dock-info">{info}</span>}
            {mods && <span className="dock-mods">{mods}</span>}
          </div>
        );
      })}
    </div>
  );
}

function NumberInput({ value, onCommit }: { value: number; onCommit: (n: number) => void }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commit = () => {
    const n = Number(draft.replace(",", "."));
    if (Number.isFinite(n) && n !== value) onCommit(n);
    else setDraft(String(value));
  };
  return (
    <input
      className="dock-input num"
      value={draft}
      inputMode="decimal"
      spellCheck={false}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          setDraft(String(value));
          e.currentTarget.blur();
        }
      }}
    />
  );
}

function TextInput({ value, onCommit }: { value: string; onCommit: (s: string) => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <input
      className="dock-input"
      value={draft}
      spellCheck={false}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== value && onCommit(draft)}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          setDraft(value);
          e.currentTarget.blur();
        }
      }}
    />
  );
}

function Editor({ entry, onSet }: { entry: StateEntry; onSet: (key: string, v: V) => void }) {
  const v = entry.value;
  if (typeof v === "boolean") return <Switch on={v} onChange={(x) => onSet(entry.key, x)} />;
  if (isNum(v)) return <NumberInput value={num(v)} onCommit={(n) => onSet(entry.key, v instanceof Dbl ? new Dbl(n) : Math.trunc(n) === n ? n : new Dbl(n))} />;
  if (typeof v === "string") return <TextInput value={v} onCommit={(s) => onSet(entry.key, s)} />;
  if (isT(v, "sym") && entry.cases) {
    const type = v.type;
    return <Select width={130} value={v.name} options={entry.cases.map((c) => ({ value: c, label: `.${c}` }))} onChange={(c) => onSet(entry.key, { t: "sym", name: c, type })} />;
  }
  const text = describe(v);
  return (
    <span className="dock-value" title={text}>
      {text}
    </span>
  );
}

function StateView({ entries, onSet }: { entries: StateEntry[]; onSet: (key: string, v: V) => void }) {
  const groups = useMemo(() => {
    const map = new Map<string, StateEntry[]>();
    for (const e of entries) {
      const list = map.get(e.owner) ?? [];
      list.push(e);
      map.set(e.owner, list);
    }
    return [...map];
  }, [entries]);
  if (!entries.length) return <div className="dock-empty">{t("canvas.dock.noState")}</div>;
  return (
    <div className="dock-list">
      {groups.map(([owner, list]) => (
        <div key={owner} className="dock-group">
          <div className="dock-owner">{owner}</div>
          {list.map((e) => (
            <div key={e.key} className="dock-state">
              <span className="dock-attr">@{e.attr}</span>
              <span className="dock-name" title={e.type ? `${e.name}: ${e.type}` : e.name}>
                {e.name}
              </span>
              <Editor entry={e} onSet={onSet} />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

export function CanvasDock({
  tab,
  onTab,
  onClose,
  tree,
  picked,
  onPick,
  stage,
  entries,
  onSet,
  onReload,
}: {
  tab: DockTab;
  onTab: (tab: DockTab) => void;
  onClose: () => void;
  tree: ViewNode | null;
  picked: string | null;
  onPick: (id: string) => void;
  stage: HTMLElement | null;
  entries: StateEntry[];
  onSet: (key: string, v: V) => void;
  onReload: () => void;
}) {
  const calls = useNetwork((s) => s.calls.length);
  const network = t("canvas.dock.network");
  return (
    <div className={`canvas-dock${tab === "network" ? " tall" : ""}`}>
      <div className="dock-head">
        <Seg
          value={tab}
          options={[
            { value: "tree", label: t("canvas.dock.tree") },
            { value: "state", label: entries.length ? `${t("canvas.dock.state")} · ${entries.length}` : t("canvas.dock.state") },
            { value: "network", label: calls ? `${network} · ${calls}` : network },
          ]}
          onChange={onTab}
        />
        <span className="grow" />
        <button className="icon-btn" title={t("canvas.dock.close")} onClick={onClose}>
          <X size={13} />
        </button>
      </div>
      {tab === "tree" ? <TreeView tree={tree} picked={picked} onPick={onPick} stage={stage} /> : tab === "state" ? <StateView entries={entries} onSet={onSet} /> : <NetworkView onReload={onReload} />}
    </div>
  );
}
