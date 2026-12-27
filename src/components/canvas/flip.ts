import type { AnimCurve } from "../../lib/preview/types";

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Leaving {
  ghost: HTMLElement;
  box: Box;
  kind: string;
}

interface Shot {
  root: HTMLElement;
  boxes: Map<string, Box>;
  matches: Map<string, { id: string; box: Box }>;
  nodes: Map<string, HTMLElement>;
}

export type Snapshot = Shot[];

const LIMIT = 500;

function frameOf(root: HTMLElement) {
  const r = root.getBoundingClientRect();
  const k = r.width / Math.max(1, root.offsetWidth) || 1;
  return (el: Element): Box => {
    const b = el.getBoundingClientRect();
    return { x: (b.left - r.left) / k, y: (b.top - r.top) / k, w: b.width / k, h: b.height / k };
  };
}

const nodesIn = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>(".pv-n")].filter((el) => !el.closest(".pv-ghost"));

export function capture(stage: HTMLElement | null): Snapshot {
  if (!stage) return [];
  return [...stage.querySelectorAll<HTMLElement>(".pv-screen")].flatMap((root) => {
    const list = nodesIn(root);
    if (list.length > LIMIT) return [];
    const at = frameOf(root);
    const shot: Shot = { root, boxes: new Map(), matches: new Map(), nodes: new Map() };
    for (const el of list) {
      const id = el.dataset.pv!;
      const box = at(el);
      shot.boxes.set(id, box);
      shot.nodes.set(id, el);
      if (el.dataset.match && box.w > 0) shot.matches.set(el.dataset.match, { id, box });
    }
    return [shot];
  });
}

const OUT: Record<string, Keyframe> = {
  scale: { opacity: 0, transform: "scale(0.6)" },
  slide: { transform: "translateX(100%)" },
  leading: { transform: "translateX(-100%)" },
  trailing: { transform: "translateX(100%)" },
  top: { transform: "translateY(-100%)" },
  bottom: { transform: "translateY(100%)" },
};

const OPPOSITE: Record<string, string> = { leading: "trailing", trailing: "leading", top: "bottom", bottom: "top" };

function leave({ ghost, box, kind }: Leaving, root: HTMLElement, timing: KeyframeAnimationOptions) {
  if (kind === "identity") return;
  ghost.classList.add("pv-ghost");
  ghost.classList.remove("pv-enter");
  ghost.removeAttribute("data-pv");
  Object.assign(ghost.style, { position: "absolute", left: `${box.x}px`, top: `${box.y}px`, width: `${box.w}px`, height: `${box.h}px`, margin: "0", pointerEvents: "none", flex: "none" });
  root.appendChild(ghost);
  const run = ghost.animate([{}, OUT[kind] ?? { opacity: 0 }], { ...timing, fill: "forwards" });
  run.onfinish = run.oncancel = () => ghost.remove();
}

export function repeatOf(curve: AnimCurve | undefined): { iterations: number; direction: PlaybackDirection } | null {
  if (!curve?.repeat) return null;
  return { iterations: curve.repeat < 0 ? Infinity : curve.repeat, direction: curve.reverse ? "alternate" : "normal" };
}

export function loopTransitions(el: HTMLElement, curve: AnimCurve | undefined) {
  const loop = repeatOf(curve);
  if (!loop) return;
  for (const a of el.getAnimations({ subtree: true })) if (a instanceof CSSTransition && a.playState !== "finished") a.effect?.updateTiming(loop);
}

export function play(shots: Snapshot, timing: { duration: number; easing: string; delay: number }, whole: boolean) {
  for (const { root, boxes, matches, nodes } of shots) {
    if (!root.isConnected) continue;
    const list = nodesIn(root);
    if (list.length > LIMIT) continue;
    const at = frameOf(root);
    const options: KeyframeAnimationOptions = { duration: timing.duration * 1000, easing: timing.easing, delay: timing.delay * 1000, fill: "backwards" };
    const now = new Map(list.map((el) => [el.dataset.pv!, { el, box: at(el) }]));
    const moved = new Map<Element, { x: number; y: number }>();
    for (const [id, { el, box }] of now) {
      if (!whole && !el.closest(".pv-anim")) continue;
      const twin = el.dataset.match ? matches.get(el.dataset.match) : undefined;
      if (twin && twin.id !== id && box.w > 0 && box.h > 0) {
        el.classList.remove("pv-enter");
        el.animate([{ transformOrigin: "0 0", transform: `translate(${twin.box.x - box.x}px, ${twin.box.y - box.y}px) scale(${twin.box.w / box.w}, ${twin.box.h / box.h})` }, { transformOrigin: "0 0", transform: "none" }], options);
        moved.set(el, { x: 0, y: 0 });
        continue;
      }
      const old = boxes.get(id);
      const parent = el.parentElement?.closest(".pv-n");
      const carried = (parent && moved.get(parent)) ?? { x: 0, y: 0 };
      if (!old || !box.w || !old.w) {
        moved.set(el, carried);
        continue;
      }
      const shift = { x: old.x + old.w / 2 - (box.x + box.w / 2), y: old.y + old.h / 2 - (box.y + box.h / 2) };
      moved.set(el, shift);
      const dx = shift.x - carried.x;
      const dy = shift.y - carried.y;
      if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], options);
    }
    for (const [id, el] of nodes) {
      if (now.has(id) || !boxes.get(id)?.w) continue;
      const up = id.slice(0, id.lastIndexOf("."));
      if (nodes.has(up) && !now.has(up)) continue;
      if (!whole && !el.classList.contains("pv-anim") && el.dataset.leave === undefined) continue;
      if (el.dataset.match && [...now.values()].some((n) => n.el.dataset.match === el.dataset.match)) continue;
      const ghost = el.cloneNode(true) as HTMLElement;
      const flying = new Set([...now.values()].map((n) => n.el.dataset.match).filter(Boolean));
      for (const part of ghost.querySelectorAll<HTMLElement>("[data-match]")) if (flying.has(part.dataset.match)) part.style.visibility = "hidden";
      const [kind = "opacity", edge] = (el.dataset.leave ?? "opacity").split(" ");
      const out = kind === "push" ? OPPOSITE[edge] : (edge ?? kind);
      leave({ ghost, box: boxes.get(id)!, kind: out }, root, options);
    }
  }
}
