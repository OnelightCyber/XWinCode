import { point, pointOf, size, sizeOf } from "./geometry";
import { arg, unitPoint } from "./swiftui";
import type { ViewNode } from "./types";
import { Dbl, isNum, isT, num, type EvArg, type V } from "./values";

export interface Proposal {
  width: number | null;
  height: number | null;
}

export interface Placed extends Proposal {
  x: number;
  y: number;
}

export interface Arrangement {
  width: number;
  height: number;
  places: (Placed | null)[];
}

export type Gauge = (index: number, proposal: Proposal) => { width: number; height: number };

const SPACING = 8;
const FIXED: Record<string, number | null> = { unspecified: null, zero: 0, infinity: Infinity };
const ACROSS: Record<string, number> = { leading: 0, center: 0.5, trailing: 1, top: 0, bottom: 1, firstTextBaseline: 0.8, lastTextBaseline: 0.8 };
const nothing = () => undefined;

const extent = (v: V | undefined): number | null => (v === undefined || v === null || !isNum(v) ? null : num(v));

export function proposalOf(v: V | undefined): Proposal {
  if (v === undefined || v === null) return { width: null, height: null };
  if (isT(v, "sym")) {
    const both = FIXED[v.name] ?? null;
    return { width: both, height: both };
  }
  if (isT(v, "host") && v.kind === "ProposedViewSize") return { ...(v.data as Proposal) };
  if (isT(v, "tuple")) return { width: extent(v.items[v.labels.indexOf("width")]), height: extent(v.items[v.labels.indexOf("height")]) };
  return { width: null, height: null };
}

export function proposedSize(p: Proposal): V {
  const data = { ...p };
  return {
    t: "host",
    kind: "ProposedViewSize",
    data,
    copy: () => proposedSize(data),
    get: (name) => {
      if (name !== "width" && name !== "height") return undefined;
      const value = data[name];
      return value === null ? null : new Dbl(value);
    },
    call: (name, args) => {
      if (name === "replacingUnspecifiedDimensions") {
        const by = arg(args, "by");
        const spare = by === undefined ? { width: 10, height: 10 } : sizeOf(by);
        return size(data.width ?? spare.width, data.height ?? spare.height);
      }
      if (name === "set:width" || name === "set:height") {
        data[name === "set:width" ? "width" : "height"] = extent(args[0]?.value);
        return null;
      }
      return undefined;
    },
  };
}

export function makeProposal(args: EvArg[]): V {
  const whole = arg(args, null);
  return proposedSize(whole !== undefined ? proposalOf(whole) : { width: extent(arg(args, "width")), height: extent(arg(args, "height")) });
}

export function viewSpacing(): V {
  return { t: "host", kind: "ViewSpacing", get: nothing, call: (name) => (name === "distance" ? new Dbl(SPACING) : name === "union" || name === "formUnion" ? viewSpacing() : undefined) };
}

function dimensions(box: { width: number; height: number }): V {
  const guide = (v: V | undefined) => {
    const name = v !== undefined && isT(v, "sym") ? v.name : "leading";
    const vertical = /^(top|bottom|firstTextBaseline|lastTextBaseline)$/.test(name) || (v !== undefined && isT(v, "sym") && v.type === "VerticalAlignment");
    return new Dbl((ACROSS[name] ?? 0) * (vertical ? box.height : box.width));
  };
  return {
    t: "host",
    kind: "ViewDimensions",
    get: (name) => (name === "width" ? new Dbl(box.width) : name === "height" ? new Dbl(box.height) : undefined),
    call: (name, args) => (name === "subscript" ? guide(args[0]?.value) : undefined),
  };
}

const values = new WeakMap<object, Map<string, V>>();

export function withLayoutValue(nodes: ViewNode[], key: string, value: V): ViewNode[] {
  return nodes.map((n) => {
    const old = n.props.layoutValues as object | undefined;
    const tag = {};
    values.set(tag, new Map([...((old && values.get(old)) ?? []), [key, value]]));
    return { ...n, props: { ...n.props, layoutValues: tag } };
  });
}

export function subviewsOf(nodes: ViewNode[], gauge: Gauge, places: (Placed | null)[], fallback: (key: string) => V): V[] {
  const known = new Map<string, { width: number; height: number }>();
  const measured = (index: number, p: Proposal) => {
    const key = `${index}|${p.width}|${p.height}`;
    let hit = known.get(key);
    if (!hit) known.set(key, (hit = gauge(index, p)));
    return hit;
  };
  return nodes.map((n, index) => ({
    t: "host",
    kind: "LayoutSubview",
    get: (name) => (name === "spacing" ? viewSpacing() : name === "priority" ? new Dbl(0) : undefined),
    call: (name, args) => {
      if (name === "sizeThatFits" || name === "dimensions") {
        const box = measured(index, proposalOf(name === "dimensions" ? arg(args, "in") : arg(args, null)));
        return name === "dimensions" ? dimensions(box) : size(box.width, box.height);
      }
      if (name === "place") {
        const proposal = proposalOf(arg(args, "proposal"));
        const at = pointOf(arg(args, "at") ?? point(0, 0));
        const [ax, ay] = unitPoint(arg(args, "anchor")) ?? [0, 0];
        const box = ax || ay ? measured(index, proposal) : { width: 0, height: 0 };
        places[index] = { x: at.x - ax * box.width, y: at.y - ay * box.height, ...proposal };
        return null;
      }
      if (name === "subscript") {
        const key = args[0]?.value ?? null;
        if (!isT(key, "type")) return null;
        const own = n.props.layoutValues as object | undefined;
        return (own && values.get(own)?.get(key.name)) ?? fallback(key.name);
      }
      return undefined;
    },
  }));
}
