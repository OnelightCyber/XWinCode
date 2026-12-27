import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type WheelEvent as ReactWheelEvent } from "react";
import { createPortal } from "react-dom";
import { t } from "../../i18n";
import { cssColor } from "../../lib/preview/colors";
import { SfIcon } from "./PreviewSymbol";
import type { Mod, PreviewEvent, ViewNode } from "../../lib/preview/types";

export interface ScreenInfo {
  el: HTMLDivElement | null;
  width: number;
  height: number;
  top: number;
  bottom: number;
  ipad: boolean;
  watch: boolean;
  landscape: boolean;
}

export const ScreenContext = createContext<ScreenInfo>({ el: null, width: 393, height: 852, top: 59, bottom: 34, ipad: false, watch: false, landscape: false });

export interface LayerEnv {
  dark: boolean;
  tint: string;
  dispatch: (ev: PreviewEvent) => void;
}

export type Draw = (nodes: ViewNode[], axis: "x" | "y" | "z", edge?: number) => ReactNode;

type ModOf<K extends Mod["m"]> = Extract<Mod, { m: K }>;

const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();

function Glyph({ name, size = "1em" }: { name: string; size?: string | number }) {
  return <SfIcon name={name} size={size === "1em" ? 1 : typeof size === "number" ? `${size}px` : size} />;
}

function scaleOf(el: HTMLElement): number {
  const w = el.offsetWidth;
  const r = el.getBoundingClientRect();
  return w > 0 && r.width > 0 ? r.width / w : 1;
}

function screenRect(el: Element, layer: HTMLElement): { x: number; y: number; width: number; height: number } {
  const screen = (layer.closest(".pv-screen") ?? layer) as HTMLElement;
  const k = scaleOf(screen);
  const s = screen.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  return { x: (r.left - s.left) / k, y: (r.top - s.top) / k, width: r.width / k, height: r.height / k };
}

const quiet = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

export function useFarewell(layer: HTMLElement | null, name: string, duration: number) {
  const ref = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const parent = el?.parentElement;
    return () => {
      if (!el || !parent || !layer || quiet()) return;
      const ghost = el.cloneNode(true) as HTMLElement;
      ghost.classList.add("pv-ghost", name);
      ghost.inert = true;
      const scrolled = [...el.querySelectorAll<HTMLElement>(".pv-list, .pv-scroll")].map((n) => n.scrollTop);
      queueMicrotask(() => {
        if (!parent.isConnected) return;
        parent.appendChild(ghost);
        ghost.querySelectorAll<HTMLElement>(".pv-list, .pv-scroll").forEach((n, i) => (n.scrollTop = scrolled[i] ?? 0));
        window.setTimeout(() => ghost.remove(), duration);
      });
    };
  }, [layer, name, duration]);
  return ref;
}

export function useDrag(onMove: (dx: number, dy: number) => void, onEnd: (dx: number, dy: number, vx: number, vy: number) => void) {
  const latest = useRef({ onMove, onEnd });
  latest.current = { onMove, onEnd };
  const cleanup = useRef<(() => void) | null>(null);
  useEffect(() => () => cleanup.current?.(), []);
  return useCallback((e: ReactPointerEvent<HTMLElement>, threshold = 4, only?: "x" | "y") => {
    if (e.button !== 0) return;
    const k = scaleOf(e.currentTarget);
    const from = { x: e.clientX, y: e.clientY };
    let last = { x: from.x, y: from.y, at: performance.now() };
    let speed = { x: 0, y: 0 };
    let active = false;
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - from.x) / k;
      const dy = (ev.clientY - from.y) / k;
      if (!active) {
        if (Math.hypot(dx, dy) < threshold) return;
        if ((only === "x" && Math.abs(dy) > Math.abs(dx)) || (only === "y" && Math.abs(dx) > Math.abs(dy))) return done();
        active = true;
      }
      const now = performance.now();
      const dt = Math.max(1, now - last.at) / 1000;
      speed = { x: (ev.clientX - last.x) / k / dt, y: (ev.clientY - last.y) / k / dt };
      last = { x: ev.clientX, y: ev.clientY, at: now };
      ev.preventDefault();
      latest.current.onMove(dx, dy);
    };
    const up = (ev: PointerEvent) => {
      const was = active;
      done();
      if (!was) return;
      swallowClick();
      const still = performance.now() - last.at > 80;
      latest.current.onEnd((ev.clientX - from.x) / k, (ev.clientY - from.y) / k, still ? 0 : speed.x, still ? 0 : speed.y);
    };
    const done = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      cleanup.current = null;
    };
    cleanup.current?.();
    cleanup.current = done;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }, []);
}

function swallowClick() {
  const block = (e: MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
  };
  window.addEventListener("click", block, { capture: true, once: true });
  window.setTimeout(() => window.removeEventListener("click", block, { capture: true }), 0);
}

function sheetStyleOf(nodes: ViewNode[], out: Omit<ModOf<"sheetStyle">, "m"> = {}, depth = 0): Omit<ModOf<"sheetStyle">, "m"> {
  for (const n of nodes) {
    for (const m of n.mods ?? []) {
      if (m.m !== "sheetStyle") continue;
      for (const [k, v] of Object.entries(m)) if (k !== "m" && (out as Record<string, unknown>)[k] === undefined) (out as Record<string, unknown>)[k] = v;
    }
    if (depth < 6) sheetStyleOf(n.children ?? [], out, depth + 1);
  }
  return out;
}

function Portal({ screen, children }: { screen: ScreenInfo; children: ReactNode }) {
  if (!screen.el) return null;
  return createPortal(
    <div className="pv-portal" onClick={stop} onPointerDown={stop} onContextMenu={stop} onDoubleClick={stop} onWheel={stop}>
      {children}
    </div>,
    screen.el,
  );
}

const sheetVars = (top: number, bottom: number): CSSProperties => ({ "--pv-safe-top": `${top}px`, "--pv-safe-bottom": `${bottom}px`, "--pv-safe-left": "0px", "--pv-safe-right": "0px", "--pv-nav-top": "0px", "--pv-nav-bottom": "0px", "--pv-tab-bottom": "0px" }) as CSSProperties;

function surface(env: LayerEnv, background: string): string {
  return env.dark ? "#1c1c1e" : (cssColor({ name: background }, false) ?? "#fff");
}

export function Presentation({ mod, anchor, env, draw, background, wide }: { mod: ModOf<"present">; anchor: string; env: LayerEnv; draw: Draw; background: string; wide: boolean }) {
  const screen = useContext(ScreenContext);
  const style = useMemo(() => sheetStyleOf(mod.view), [mod.view]);
  const close = () => env.dispatch({ id: mod.event, kind: "tap" });
  const text = { color: env.dark ? "#fff" : "#000", colorScheme: env.dark ? "dark" : "light" } as CSSProperties;
  if (!screen.el) return null;
  if (mod.kind === "alert" || mod.kind === "dialog") return <Portal screen={screen}><Question mod={mod} env={env} draw={draw} screen={screen} close={close} text={text} /></Portal>;
  if (mod.kind === "cover" || screen.watch) return <Portal screen={screen}><Cover env={env} screen={screen} close={screen.watch && !style.locked ? close : undefined} text={text} fill={style.color ? cssColor(style.color, env.dark) : env.dark ? "#000" : surface(env, background)}>{draw(mod.view, "y", 3)}</Cover></Portal>;
  if (mod.kind === "popover" && (screen.ipad || style.popover)) return <Portal screen={screen}><Bubble anchor={anchor} env={env} screen={screen} close={style.locked ? undefined : close} text={text}>{draw(mod.view, "y")}</Bubble></Portal>;
  return (
    <Portal screen={screen}>
      <Sheet env={env} screen={screen} spec={style} close={close} text={text} fill={surface(env, background)} wide={wide}>
        {draw(mod.view, "y", 3)}
      </Sheet>
    </Portal>
  );
}

function Cover({ env, screen, close, text, fill, children }: { env: LayerEnv; screen: ScreenInfo; close?: () => void; text: CSSProperties; fill?: string; children: ReactNode }) {
  const ref = useFarewell(screen.el, "pv-cover-out", 340);
  const top = screen.watch ? Math.max(screen.top, 30) : screen.top;
  return (
    <div ref={ref} className="pv-cover" style={{ ...text, background: fill, padding: `${top}px 0 ${screen.bottom}px`, ...sheetVars(top, screen.bottom) }}>
      {close && (
        <button className={`pv-watch-close pv-glass${env.dark ? " dark" : ""}`} onClick={close} aria-label={t("common.close")}>
          <Glyph name="xmark" />
        </button>
      )}
      {children}
    </div>
  );
}

type Detent = NonNullable<ModOf<"sheetStyle">["detents"]>[number];

function Sheet({ env, screen, spec, close, text, fill, wide, children }: { env: LayerEnv; screen: ScreenInfo; spec: Omit<ModOf<"sheetStyle">, "m">; close: () => void; text: CSSProperties; fill: string; wide: boolean; children: ReactNode }) {
  const ref = useFarewell(screen.el, "pv-sheet-out", 320);
  const full = screen.height - Math.max(screen.landscape && !screen.ipad ? 0 : screen.top, 0) - (screen.landscape && !screen.ipad ? 0 : 10);
  const heights = useMemo(() => {
    const px = (d: Detent) => (d === "large" ? full : d === "medium" ? screen.height * 0.5 : typeof d === "number" ? d + screen.bottom : full * d.fraction);
    const list = (spec.detents?.length ? spec.detents : (["large"] as Detent[])).map((d) => Math.max(80, Math.min(full, px(d))));
    return [...new Set(list)].sort((a, b) => a - b);
  }, [spec.detents, full, screen.height, screen.bottom]);
  const [at, setAt] = useState(0);
  const [pull, setPull] = useState<number | null>(null);
  const form = screen.ipad;
  const height = form ? Math.min(screen.height - 60, 660) : heights[Math.min(at, heights.length - 1)];
  const drag = useDrag(
    (_dx, dy) => setPull(dy),
    (_dx, dy, _vx, vy) => {
      setPull(null);
      const goal = height - dy - vy * 0.15;
      if (!spec.locked && goal < heights[0] * 0.62) return close();
      if (form) return;
      let best = 0;
      heights.forEach((h, i) => {
        if (Math.abs(h - goal) < Math.abs(heights[best] - goal)) best = i;
      });
      setAt(best);
    },
  );
  const top = heights[heights.length - 1];
  const moved = pull ?? 0;
  const live = form ? height : Math.min(top, height - Math.min(0, Math.max(moved, height - top)));
  const down = Math.max(0, moved) * (spec.locked ? 0.18 : 1);
  const partial = !form && live < full - 1;
  const inset = partial ? Math.max(0, Math.min(8, ((full - live) / full) * 16)) : 0;
  const radius = spec.radius ?? (form ? 30 : partial ? Math.max(34, Number.parseFloat(getCorner(screen.el)) - inset) : 38);
  const grabber = spec.grabber ?? (heights.length > 1 && !form);
  const bottom = form ? 16 : screen.bottom;
  const glassy = partial && !spec.color;
  const shade = spec.color ? cssColor(spec.color, env.dark) : spec.material || glassy ? `color-mix(in srgb, ${fill} ${spec.material ? 55 : 88}%, transparent)` : fill;
  const box: CSSProperties = form
    ? { left: (screen.width - Math.min(wide ? 704 : 580, screen.width - 60)) / 2, width: Math.min(wide ? 704 : 580, screen.width - 60), top: (screen.height - height) / 2, height, borderRadius: radius }
    : { left: inset, right: inset, bottom: inset, height: live, borderRadius: partial ? radius : `${radius}px ${radius}px 0 0` };
  return (
    <div ref={ref} className={`pv-sheet-root${pull === null ? "" : " dragging"}`} style={text}>
      <div className="pv-dim" onClick={() => !spec.locked && close()} style={pull === null ? undefined : { opacity: Math.max(0.2, 1 - down / height) }} />
      <div className="pv-sheet" style={{ ...box, background: shade, transform: down ? `translateY(${down}px)` : undefined, ...sheetVars(grabber ? 22 : 12, bottom) }}>
        <div className="pv-grab" onPointerDown={(e) => drag(e, 3, "y")}>{grabber && <i />}</div>
        <div className="pv-sheet-body" style={{ padding: `${grabber ? 22 : 12}px 0 ${bottom}px` }}>
          {children}
        </div>
      </div>
    </div>
  );
}

function getCorner(el: HTMLElement | null): string {
  const screen = el?.closest<HTMLElement>(".pv-screen");
  return screen?.style.getPropertyValue("--pv-corner") || "50";
}

export function flatItems(nodes: ViewNode[]): ViewNode[] {
  return nodes.flatMap((n) => (n.type === "Group" || n.type === "ToolbarItem" || (n.type === "Unsupported" && !n.props.name) ? flatItems(n.children ?? []) : [n]));
}

export function plainText(nodes: ViewNode[] | undefined): string {
  return (nodes ?? [])
    .map((n) => String(n.props.text ?? n.props.title ?? "") || plainText([...(n.label ?? []), ...(n.children ?? [])]))
    .filter(Boolean)
    .join(" ");
}

function titleOf(n: ViewNode): string {
  return n.props.title !== undefined ? String(n.props.title) : plainText(n.label);
}

function symbolOf(nodes: ViewNode[] | undefined): string | undefined {
  for (const n of nodes ?? []) {
    if (typeof n.props.system === "string") return n.props.system;
    const inner = symbolOf([...(n.children ?? []), ...(n.label ?? [])]);
    if (inner) return inner;
  }
  return undefined;
}

function Question({ mod, env, draw, screen, close, text }: { mod: ModOf<"present">; env: LayerEnv; draw: Draw; screen: ScreenInfo; close: () => void; text: CSSProperties }) {
  const ref = useFarewell(screen.el, "pv-fade-out", 180);
  const dialog = mod.kind === "dialog";
  const items = flatItems(mod.view);
  const buttons = items.filter((n) => n.type === "Button");
  const others = items.filter((n) => n.type !== "Button");
  const cancel = buttons.filter((b) => b.props.role === "cancel");
  const actions = buttons.filter((b) => b.props.role !== "cancel");
  const red = cssColor({ name: "red" }, env.dark);
  const ordered = dialog ? actions : [...(actions.length === 1 && cancel.length === 1 ? [...cancel, ...actions] : [...actions, ...cancel])];
  const row = !dialog && ordered.length === 2 && ordered.every((b) => titleOf(b).length < 16) && !screen.watch;
  const main = !dialog && actions.length === 1 && actions[0].props.role !== "destructive" ? actions[0] : null;
  const button = (b: ViewNode) => (
    <button key={b.id} className="pv-ask-btn" style={b === main ? { background: env.tint, color: "#fff" } : { color: b.props.role === "destructive" ? red : undefined }} onClick={() => (b.event ? env.dispatch({ id: b.event, kind: "tap" }) : close())}>
      {titleOf(b)}
    </button>
  );
  return (
    <div ref={ref} className={`pv-ask-root ${dialog ? "dialog" : "alert"}${screen.watch ? " watch" : ""}`} style={text}>
      <div className="pv-dim" onClick={() => dialog && close()} />
      <div className={`pv-ask${env.dark ? " dark" : ""}`}>
        {mod.title && <div className="pv-ask-title">{mod.title}</div>}
        {!!mod.message?.length && <div className="pv-ask-message">{draw(mod.message, "y")}</div>}
        {others.length > 0 && <div className="pv-ask-fields">{draw(others, "y")}</div>}
        <div className={`pv-ask-buttons${row ? " row" : ""}`}>
          {ordered.map(button)}
          {dialog && (cancel.length ? cancel.map(button) : <button className="pv-ask-btn" onClick={close}>Cancel</button>)}
          {!dialog && !ordered.length && (
            <button className="pv-ask-btn" style={{ background: env.tint, color: "#fff" }} onClick={close}>
              OK
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function useAnchored(screen: ScreenInfo, find: () => Element | null, deps: unknown[]) {
  const box = useRef<HTMLDivElement | null>(null);
  const [place, setPlace] = useState<{ left: number; top: number; up: boolean; tip: number } | null>(null);
  useLayoutEffect(() => {
    const el = box.current;
    const target = find();
    if (!el || !screen.el || !target) return;
    const r = screenRect(target, screen.el);
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const floor = screen.height - Math.max(screen.bottom, 12);
    const roof = Math.max(screen.top, 12);
    const below = floor - (r.y + r.height + 8);
    const up = below < h && r.y - roof > below;
    const left = Math.max(12, Math.min(screen.width - w - 12, r.width < screen.width * 0.6 && r.x + r.width / 2 > screen.width / 2 ? r.x + r.width - w : r.x));
    const top = up ? Math.max(roof, r.y - 8 - h) : Math.min(r.y + r.height + 8, Math.max(roof, floor - h));
    setPlace({ left, top, up, tip: Math.max(18, Math.min(w - 18, r.x + r.width / 2 - left)) });
  }, deps);
  return { box, place };
}

function Bubble({ anchor, env, screen, close, text, children }: { anchor: string; env: LayerEnv; screen: ScreenInfo; close?: () => void; text: CSSProperties; children: ReactNode }) {
  const ref = useFarewell(screen.el, "pv-fade-out", 180);
  const find = () => screen.el?.closest(".pv-screen")?.querySelector(`[data-pv="${CSS.escape(anchor)}"]`) ?? null;
  const { box, place } = useAnchored(screen, find, [screen, anchor]);
  return (
    <div ref={ref} className="pv-bubble-root" style={text}>
      <div className="pv-catch" onClick={close} />
      <div ref={box} className={`pv-bubble${place?.up ? " up" : ""}`} style={{ left: place?.left ?? 0, top: place?.top ?? 0, visibility: place ? undefined : "hidden", background: env.dark ? "rgba(44,44,48,0.96)" : "rgba(255,255,255,0.97)", ["--pv-tip" as string]: `${place?.tip ?? 24}px`, ...sheetVars(0, 0) } as CSSProperties}>
        {children}
      </div>
    </div>
  );
}

export interface MenuRow {
  key: string;
  title: string;
  icon?: string;
  red?: boolean;
  on?: boolean;
  header?: boolean;
  line?: boolean;
  disabled?: boolean;
  sub?: MenuRow[];
  run?: () => void;
}

export function menuRows(nodes: ViewNode[], env: LayerEnv): MenuRow[] {
  const out: MenuRow[] = [];
  for (const n of flatItems(nodes)) {
    const disabled = n.mods?.some((m) => m.m === "disabled");
    const tap = n.event ? () => env.dispatch({ id: n.event!, kind: "tap" }) : undefined;
    if (n.type === "Divider") out.push({ key: n.id, title: "", line: true });
    else if (n.type === "Section") {
      if (out.length) out.push({ key: `${n.id}-a`, title: "", line: true });
      const title = n.props.header ? String(n.props.header) : plainText(n.label);
      if (title) out.push({ key: `${n.id}-h`, title, header: true });
      out.push(...menuRows(n.children ?? [], env), { key: `${n.id}-z`, title: "", line: true });
    } else if (n.type === "Picker") {
      const options = (n.props.options as { tag: unknown; label: ViewNode[] }[] | undefined) ?? [];
      options.forEach((o, i) => out.push({ key: `${n.id}-${i}`, title: plainText(o.label), icon: symbolOf(o.label), on: o.tag === n.props.selection, run: () => n.event && env.dispatch({ id: n.event, kind: "set", value: o.tag }) }));
    } else if (n.type === "Toggle") out.push({ key: n.id, title: titleOf(n), on: !!n.props.isOn, run: () => n.event && env.dispatch({ id: n.event, kind: "set", value: !n.props.isOn }) });
    else if (n.type === "Button" && n.props.menu) out.push({ key: n.id, title: titleOf(n), icon: symbolOf(n.label), sub: menuRows(n.children ?? [], env), disabled });
    else if (n.type === "Text") out.push({ key: n.id, title: String(n.props.text ?? ""), header: true });
    else out.push({ key: n.id, title: titleOf(n) || plainText([n]), icon: symbolOf(n.label), red: n.props.role === "destructive", run: tap ?? (() => undefined), disabled });
  }
  return out.filter((r, i, all) => !r.line || (i > 0 && i < all.length - 1 && !all[i - 1].line));
}

export function MenuPopup({ rows, anchor, env, onClose, lift, preview }: { rows: MenuRow[]; anchor: () => Element | null; env: LayerEnv; onClose: () => void; lift?: boolean; preview?: ReactNode }) {
  const screen = useContext(ScreenContext);
  const [trail, setTrail] = useState<number[]>([]);
  const ref = useFarewell(screen.el, "pv-fade-out", 180);
  const card = useRef<HTMLDivElement | null>(null);
  const spot = useRef<HTMLDivElement | null>(null);
  const source = useRef<Element | null>(null);
  const [frame, setFrame] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  source.current ??= anchor();
  useLayoutEffect(() => {
    if (!lift || preview || !source.current || !screen.el || !spot.current) return;
    const r = screenRect(source.current, screen.el);
    setFrame(r);
    const copy = source.current.cloneNode(true) as HTMLElement;
    copy.style.width = `${r.width}px`;
    copy.style.height = `${r.height}px`;
    copy.style.margin = "0";
    spot.current.replaceChildren(copy);
  }, [lift, preview, screen]);
  const { box, place } = useAnchored(screen, () => (preview ? card.current : source.current), [screen, trail.length, rows.length, frame]);
  let list = rows;
  let title: string | null = null;
  for (const i of trail) {
    title = list[i]?.title ?? null;
    list = list[i]?.sub ?? [];
  }
  const ticks = list.some((r) => r.on !== undefined);
  const pick = (r: MenuRow, i: number) => {
    if (r.disabled) return;
    if (r.sub) return setTrail([...trail, i]);
    onClose();
    r.run?.();
  };
  return (
    <Portal screen={screen}>
      <div ref={ref} className={`pv-menu-root${lift ? " lift" : ""}`} style={{ color: env.dark ? "#fff" : "#000" }}>
        <div className="pv-catch" onClick={onClose} onContextMenu={(e) => (e.preventDefault(), onClose())} />
        {lift && preview && (
          <div ref={card} className="pv-lift-card" style={{ background: env.dark ? "#1c1c1e" : "#fff" }}>
            {preview}
          </div>
        )}
        {lift && !preview && <div ref={spot} className="pv-lift" style={{ left: frame?.x ?? 0, top: frame?.y ?? 0, width: frame?.width, height: frame?.height, background: env.dark ? "#1c1c1e" : "#fff" }} />}
        <div ref={box} className={`pv-menu${env.dark ? " dark" : ""}`} style={{ left: place?.left ?? 0, top: place?.top ?? 0, visibility: place ? undefined : "hidden", transformOrigin: `${place?.tip ?? 0}px ${place?.up ? "100%" : "0"}` }}>
          {title !== null && (
            <button className="pv-menu-back" onClick={() => setTrail(trail.slice(0, -1))}>
              <Glyph name="chevron.left" />
              <span>{title}</span>
            </button>
          )}
          {list.map((r, i) =>
            r.line ? (
              <hr key={r.key} />
            ) : r.header ? (
              <div key={r.key} className="pv-menu-header">
                {r.title}
              </div>
            ) : (
              <button key={r.key} disabled={r.disabled} style={r.red ? { color: cssColor({ name: "red" }, env.dark) } : undefined} onClick={() => pick(r, i)}>
                {ticks && <span className="pv-check">{r.on ? <Glyph name="checkmark" /> : null}</span>}
                <span className="pv-menu-icon">{r.icon ? <Glyph name={r.icon} /> : null}</span>
                <span className="pv-menu-text">{r.title}</span>
                {r.sub && <Glyph name="chevron.right" />}
              </button>
            ),
          )}
        </div>
      </div>
    </Portal>
  );
}

export function ContextMenu({ mod, env, draw, style, className, children }: { mod: ModOf<"menu">; env: LayerEnv; draw: Draw; style?: CSSProperties; className?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  const timer = useRef(0);
  const cancel = () => window.clearTimeout(timer.current);
  useEffect(() => cancel, []);
  const hold = (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    cancel();
    const from = { x: e.clientX, y: e.clientY };
    const move = (ev: PointerEvent) => Math.hypot(ev.clientX - from.x, ev.clientY - from.y) > 6 && end();
    const end = () => {
      cancel();
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    timer.current = window.setTimeout(() => {
      end();
      window.addEventListener("pointerup", swallowClick, { once: true });
      setOpen(true);
    }, 450);
  };
  const secondary = (e: ReactMouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    cancel();
    setOpen(true);
  };
  return (
    <div ref={ref} className={className} style={style} onPointerDown={hold} onContextMenu={secondary}>
      {children}
      {open && <MenuPopup rows={menuRows(mod.view, env)} anchor={() => ref.current} env={env} onClose={() => setOpen(false)} lift preview={mod.preview?.length ? draw(mod.preview, "y") : undefined} />}
    </div>
  );
}

const claimed = new WeakMap<Event, Set<string>>();

export function GestureBox({ mod, env, style, children }: { mod: ModOf<"gesture">; env: LayerEnv; style: CSSProperties; children: ReactNode }) {
  const latest = useRef({ mod, env });
  latest.current = { mod, env };
  const release = useRef<(() => void) | null>(null);
  const [fingers, setFingers] = useState<{ x: number; y: number; cx: number; cy: number } | null>(null);
  useEffect(() => () => release.current?.(), []);
  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || mod.kind === "tap") return;
    const taken = claimed.get(e.nativeEvent) ?? new Set<string>();
    if (taken.has(mod.kind)) return;
    claimed.set(e.nativeEvent, taken.add(mod.kind));
    const el = e.currentTarget;
    const k = scaleOf(el);
    const r = el.getBoundingClientRect();
    const at = (ev: { clientX: number; clientY: number }) => ({ x: (ev.clientX - r.left) / k, y: (ev.clientY - r.top) / k });
    const start = at(e);
    const center = { x: r.width / k / 2, y: r.height / k / 2 };
    const twin = mod.kind === "magnify" || mod.kind === "rotate";
    const spread = Math.max(12, Math.hypot(start.x - center.x, start.y - center.y));
    const turn = Math.atan2(start.y - center.y, start.x - center.x);
    let last = { ...start, at: performance.now() };
    let speed = { x: 0, y: 0 };
    let active = false;
    let queued = 0;
    let frame: (() => void) | null = null;
    const send = (phase: "began" | "changed" | "ended" | "cancelled", p: { x: number; y: number }) => {
      let angle = ((Math.atan2(p.y - center.y, p.x - center.x) - turn) * 180) / Math.PI;
      if (angle > 180) angle -= 360;
      if (angle < -180) angle += 360;
      const value = { phase, x: p.x, y: p.y, startX: start.x, startY: start.y, vx: speed.x, vy: speed.y, scale: twin ? Math.hypot(p.x - center.x, p.y - center.y) / spread : 1, angle: twin ? angle : 0 };
      const now = latest.current;
      now.env.dispatch({ id: now.mod.event, kind: "set", value });
    };
    const flush = () => {
      cancelAnimationFrame(queued);
      queued = 0;
      frame?.();
      frame = null;
    };
    const begin = (p: { x: number; y: number }) => {
      active = true;
      send("began", p);
    };
    let holding = 0;
    let fired = false;
    if (mod.kind === "longPress") {
      begin(start);
      holding = window.setTimeout(() => {
        fired = true;
        send("changed", start);
      }, mod.duration * 1000);
    } else if (twin ? e.altKey : mod.min === 0) begin(start);
    if (twin && !e.altKey) return;
    const move = (ev: PointerEvent) => {
      const p = at(ev);
      if (twin) setFingers({ x: p.x, y: p.y, cx: center.x, cy: center.y });
      if (mod.kind === "longPress") {
        if (!fired && Math.hypot(p.x - start.x, p.y - start.y) > mod.min) end(ev, true);
        return;
      }
      if (!active) {
        if (Math.hypot(p.x - start.x, p.y - start.y) < mod.min) return;
        begin(p);
      }
      const now = performance.now();
      const dt = Math.max(1, now - last.at) / 1000;
      speed = { x: (p.x - last.x) / dt, y: (p.y - last.y) / dt };
      last = { ...p, at: now };
      ev.preventDefault();
      frame = () => send("changed", p);
      if (!queued) queued = requestAnimationFrame(flush);
    };
    const end = (ev: PointerEvent, cancelled = false) => {
      off();
      window.clearTimeout(holding);
      setFingers(null);
      if (!active) return;
      flush();
      const p = at(ev);
      if (performance.now() - last.at > 80) speed = { x: 0, y: 0 };
      if (Math.hypot(p.x - start.x, p.y - start.y) > 4 || fired) swallowClick();
      send(cancelled || ev.type === "pointercancel" ? "cancelled" : "ended", p);
    };
    const up = (ev: PointerEvent) => end(ev);
    const off = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      cancelAnimationFrame(queued);
      release.current = null;
    };
    release.current?.();
    release.current = () => {
      off();
      window.clearTimeout(holding);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };
  const click = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (mod.kind !== "tap" || e.detail < mod.count) return;
    e.stopPropagation();
    const k = scaleOf(e.currentTarget);
    const r = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - r.left) / k;
    const y = (e.clientY - r.top) / k;
    env.dispatch({ id: mod.event, kind: "set", value: { phase: "ended", x, y, startX: x, startY: y, vx: 0, vy: 0, scale: 1, angle: 0 } });
  };
  const twin = mod.kind === "magnify" || mod.kind === "rotate";
  return (
    <div className="pv-gesture" style={style} onPointerDown={down} onClick={click} title={twin ? t("canvas.pinchHint") : undefined}>
      {children}
      {fingers && <span className="pv-finger" style={{ left: fingers.x, top: fingers.y }} />}
      {fingers && <span className="pv-finger" style={{ left: 2 * fingers.cx - fingers.x, top: 2 * fingers.cy - fingers.y }} />}
    </div>
  );
}

export function RefreshBox({ mod, env, style, children }: { mod: ModOf<"refresh">; env: LayerEnv; style: CSSProperties; children: ReactNode }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [pull, setPull] = useState(0);
  const [busy, setBusy] = useState(false);
  const wound = useRef(0);
  const relax = useRef(0);
  const timer = useRef(0);
  useEffect(
    () => () => {
      window.clearTimeout(relax.current);
      window.clearTimeout(timer.current);
    },
    [],
  );
  const atTop = () => (ref.current?.querySelector<HTMLElement>(".pv-list, .pv-scroll")?.scrollTop ?? 0) <= 0;
  const fire = () => {
    if (busy) return;
    setBusy(true);
    setPull(56);
    env.dispatch({ id: mod.event, kind: "tap" });
    timer.current = window.setTimeout(() => {
      setBusy(false);
      setPull(0);
      wound.current = 0;
    }, 900);
  };
  const wheel = (e: ReactWheelEvent) => {
    if (busy || e.ctrlKey || e.deltaY >= 0 || !atTop()) return;
    wound.current += -e.deltaY * 0.22;
    window.clearTimeout(relax.current);
    if (wound.current >= 70) return fire();
    setPull(wound.current);
    relax.current = window.setTimeout(() => {
      wound.current = 0;
      setPull(0);
    }, 220);
  };
  const drag = useDrag(
    (_dx, dy) => !busy && setPull(Math.max(0, dy * 0.5)),
    (_dx, dy) => (dy * 0.5 >= 56 ? fire() : setPull(0)),
  );
  return (
    <div ref={ref} className={`pv-refresh${pull && !busy ? " live" : ""}`} style={style} onWheel={wheel} onPointerDown={(e) => atTop() && !(e.target as HTMLElement).closest("button, input, .pv-swipe, .pv-gesture") && drag(e, 8, "y")}>
      <div className="pv-refresh-spin" style={{ opacity: Math.min(1, pull / 50), height: pull }}>
        <span className={`pv-spinner${busy ? "" : " still"}`}>
          {Array.from({ length: 8 }, (_v, i) => (
            <i key={i} style={{ transform: `rotate(${i * 45}deg)`, opacity: busy ? 0.25 + i * 0.09 : i < pull / 7 ? 0.8 : 0.1 }} />
          ))}
        </span>
      </div>
      <div className="pv-refresh-body" style={{ transform: pull ? `translateY(${pull}px)` : undefined }}>
        {children}
      </div>
    </div>
  );
}

const ACTION_WIDTH = 76;

export function SwipeRow({ row, env, editing, children, style, className }: { row: ViewNode; env: LayerEnv; editing: boolean; children: ReactNode; style: CSSProperties; className: string }) {
  const swipes = (row.mods ?? []).filter((m): m is ModOf<"swipe"> => m.m === "swipe");
  const move = row.mods?.find((m): m is ModOf<"move"> => m.m === "move");
  const select = row.mods?.find((m): m is ModOf<"select"> => m.m === "select");
  const remove = swipes.find((s) => s.remove);
  const actions = (edge: "leading" | "trailing") => {
    const own = swipes.filter((s) => s.edge === edge && !s.remove);
    return own.length ? own : swipes.filter((s) => s.edge === edge);
  };
  const leading = actions("leading");
  const trailing = actions("trailing");
  const buttons = (list: ModOf<"swipe">[]) => list.flatMap((s) => flatItems(s.view)).filter((n) => n.type === "Button");
  const left = buttons(leading);
  const right = buttons(trailing);
  const [shift, setShift] = useState(0);
  const [moving, setMoving] = useState<number | null>(null);
  const [live, setLive] = useState(false);
  const open = useRef(0);
  const box = useRef<HTMLDivElement | null>(null);
  const rest = (v: number) => {
    open.current = v;
    setShift(v);
  };
  useEffect(() => rest(0), [editing]);
  useEffect(() => {
    if (!shift || live) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && rest(0);
    window.addEventListener("pointerdown", away);
    return () => window.removeEventListener("pointerdown", away);
  }, [shift, live]);
  const run = (n: ViewNode | undefined) => {
    rest(0);
    if (n?.event) env.dispatch({ id: n.event, kind: "tap" });
  };
  const drag = useDrag(
    (dx) => {
      setLive(true);
      const x = open.current + dx;
      setShift(x > 0 && !left.length ? x * 0.15 : x < 0 && !right.length ? x * 0.15 : x);
    },
    (dx, _dy, vx) => {
      setLive(false);
      const width = box.current?.offsetWidth ?? 320;
      const x = open.current + dx;
      if (x < 0 && right.length) {
        if (x < -width * 0.6 && trailing[0]?.full) return run(right[0]);
        return rest(x + vx * 0.1 < (-right.length * ACTION_WIDTH) / 2 ? -right.length * ACTION_WIDTH : 0);
      }
      if (x > 0 && left.length) {
        if (x > width * 0.6 && leading[0]?.full) return run(left[0]);
        return rest(x + vx * 0.1 > (left.length * ACTION_WIDTH) / 2 ? left.length * ACTION_WIDTH : 0);
      }
      rest(0);
    },
  );
  const rows = () => [...(box.current?.closest(".pv-list-card")?.querySelectorAll<HTMLElement>("[data-move]") ?? [])];
  const target = (dy: number): number => {
    const all = rows();
    const self = box.current;
    if (!self) return move?.index ?? 0;
    const k = scaleOf(self);
    const mine = all.indexOf(self);
    const r = self.getBoundingClientRect();
    const middle = r.top + r.height / 2 + (moving === null ? dy * k : 0);
    let to = Number(self.dataset.move);
    all.forEach((el, i) => {
      if (i === mine) return;
      const b = el.getBoundingClientRect();
      const half = b.top + b.height / 2;
      if (i > mine && middle > half) to = Number(el.dataset.move) + 1;
      if (i < mine && middle < half) to = Math.min(to, Number(el.dataset.move));
    });
    return to;
  };
  const reorder = useDrag(
    (_dx, dy) => setMoving(dy),
    (_dx, dy) => {
      const to = target(dy);
      setMoving(null);
      if (move && to !== move.index && to !== move.index + 1) env.dispatch({ id: move.event, kind: "set", value: to });
    },
  );
  const act = (n: ViewNode, i: number, all: ViewNode[], side: "left" | "right") => {
    const tint = n.mods?.find((m): m is ModOf<"tint"> => m.m === "tint");
    const icon = symbolOf(n.label) ?? (n.props.role === "destructive" ? "trash.fill" : undefined);
    const fill = n.props.role === "destructive" ? cssColor({ name: "red" }, env.dark) : tint ? cssColor(tint.color, env.dark) : cssColor({ name: "systemGray" }, env.dark);
    const extra = Math.max(0, Math.abs(shift) - all.length * ACTION_WIDTH);
    return (
      <button key={n.id} style={{ background: fill, width: ACTION_WIDTH + (i === 0 ? extra : 0) }} className={side} onClick={() => run(n)} title={titleOf(n)}>
        {icon ? <Glyph name={icon} size={20} /> : <span>{titleOf(n)}</span>}
      </button>
    );
  };
  const swipeable = !editing && (left.length > 0 || right.length > 0);
  const click = (e: ReactMouseEvent) => {
    if (open.current) {
      e.stopPropagation();
      e.preventDefault();
      return rest(0);
    }
    if (select) env.dispatch({ id: select.event, kind: "tap" });
  };
  const lit = select?.on ? { background: env.dark ? "#3a3a3c" : "#e5e5ea" } : undefined;
  return (
    <div ref={box} className={`pv-swipe${live ? " live" : ""}${moving !== null ? " moving" : ""}`} data-move={move?.index} style={moving !== null ? { transform: `translateY(${moving}px)` } : undefined}>
      {shift > 0 && <div className="pv-actions left">{left.map((n, i) => act(n, i, left, "left"))}</div>}
      {shift < 0 && <div className="pv-actions right">{right.map((n, i) => act(n, i, right, "right")).reverse()}</div>}
      <div className={className} style={{ ...style, ...lit, transform: shift ? `translateX(${shift}px)` : undefined, cursor: select ? "pointer" : undefined }} onPointerDown={swipeable ? (e) => drag(e, 6, "x") : undefined} onClickCapture={open.current ? click : undefined} onClick={click}>
        {editing && remove && (
          <button className="pv-minus" onClick={(e) => (e.stopPropagation(), rest(-right.length * ACTION_WIDTH))} aria-label="Delete">
            <i />
          </button>
        )}
        {children}
        {editing && move && (
          <span className="pv-handle" onPointerDown={(e) => (e.stopPropagation(), reorder(e, 2))}>
            <Glyph name="line.3.horizontal" size={18} />
          </span>
        )}
      </div>
    </div>
  );
}
