import { useLayoutEffect, useRef, type ReactNode } from "react";
import type { Arrangement, Gauge, Proposal } from "../../lib/preview/layout";

export type Arrange = (key: string, proposal: Proposal, gauge: Gauge) => Arrangement | null;

const WIDEST = 10000;
const PROBE = 110;
const STEPS = Array.from({ length: PROBE }, (_, i) => <i key={i}> </i>);

const px = (n: number | null, open: string) => (n === null ? open : `${Math.max(0, Math.min(WIDEST, n))}px`);

function open(cell: HTMLElement, p: Proposal) {
  cell.style.width = px(p.width, "max-content");
  cell.style.height = px(p.height, "auto");
}

function extent(cell: HTMLElement): { width: number; height: number } {
  const child = cell.firstElementChild;
  if (child instanceof HTMLElement) return { width: child.offsetWidth, height: child.offsetHeight };
  return child ? { width: child.clientWidth, height: child.clientHeight } : { width: 0, height: 0 };
}

function room(el: HTMLElement): Proposal {
  el.style.width = "";
  el.style.height = "100%";
  el.classList.add("measuring");
  const width = el.clientWidth;
  const height = el.clientHeight;
  el.classList.remove("measuring");
  return { width: width >= PROBE * 20 ? null : width, height: height > 0 ? height : null };
}

function useSettled(settle: (el: HTMLElement, cells: HTMLElement[]) => void) {
  const ref = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const cells = () => [...el.children].filter((c): c is HTMLElement => c instanceof HTMLElement && c.classList.contains("pv-cell"));
    const run = () => settle(el, cells());
    run();
    const watch = new ResizeObserver(run);
    if (el.parentElement) watch.observe(el.parentElement);
    for (const cell of cells()) if (cell.firstElementChild) watch.observe(cell.firstElementChild);
    return () => watch.disconnect();
  });
  return ref;
}

export function Arranged({ id, arrange, items }: { id: string; arrange?: Arrange; items: ReactNode[] }) {
  const ref = useSettled((el, cells) => {
    if (!arrange) return;
    const made = arrange(id, room(el), (index, proposal) => {
      const cell = cells[index];
      if (!cell) return { width: 0, height: 0 };
      open(cell, proposal);
      return extent(cell);
    });
    if (!made) return;
    el.style.width = px(made.width, "auto");
    el.style.height = px(made.height, "auto");
    cells.forEach((cell, i) => {
      const at = made.places[i];
      cell.style.left = `${at?.x ?? 0}px`;
      cell.style.top = `${at?.y ?? 0}px`;
      open(cell, at ?? { width: null, height: null });
    });
  });
  return (
    <div ref={ref} className="pv-arranged">
      <div className="pv-probe">{STEPS}</div>
      {items.map((item, i) => (
        <div key={i} className="pv-cell">
          {item}
        </div>
      ))}
    </div>
  );
}

export function FirstFitting({ axes, items }: { axes: string; items: ReactNode[] }) {
  const ref = useSettled((el, cells) => {
    for (const cell of cells) cell.className = "pv-cell";
    const space = room(el);
    el.style.height = "";
    const fits = (cell: HTMLElement) => {
      open(cell, { width: axes === "vertical" ? space.width : null, height: null });
      const box = extent(cell);
      return (axes === "vertical" || space.width === null || box.width <= space.width + 0.5) && (axes === "horizontal" || space.height === null || box.height <= space.height + 0.5);
    };
    const chosen = cells.find(fits) ?? cells[cells.length - 1];
    for (const cell of cells) {
      cell.style.width = "";
      cell.style.height = "";
      cell.className = cell === chosen ? "pv-cell chosen" : "pv-cell passed";
    }
  });
  return (
    <div ref={ref} className="pv-arranged fitting">
      <div className="pv-probe">{STEPS}</div>
      {items.map((item, i) => (
        <div key={i} className="pv-cell">
          {item}
        </div>
      ))}
    </div>
  );
}
