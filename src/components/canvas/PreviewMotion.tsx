import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import type { Mod } from "../../lib/preview/types";

export const motionOff = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

type Effect = Extract<Mod, { m: "symbolEffect" }>;

const POP = "cubic-bezier(0.34, 1.45, 0.64, 1)";

const EFFECTS: Record<string, { frames: Keyframe[]; ms: number; easing?: string }> = {
  bounce: { frames: [{ transform: "none" }, { transform: "scale(1.22) translateY(-6%)", offset: 0.3 }, { transform: "scale(0.94)", offset: 0.62 }, { transform: "none" }], ms: 520, easing: "ease-in-out" },
  pulse: { frames: [{ opacity: 1 }, { opacity: 0.35 }, { opacity: 1 }], ms: 1600, easing: "ease-in-out" },
  breathe: { frames: [{ transform: "none", opacity: 0.75 }, { transform: "scale(1.14)", opacity: 1 }, { transform: "none", opacity: 0.75 }], ms: 2600, easing: "ease-in-out" },
  rotate: { frames: [{ transform: "none" }, { transform: "rotate(360deg)" }], ms: 1500, easing: "ease-in-out" },
  wiggle: { frames: [0, -12, 10, -8, 5, 0].map((deg) => ({ transform: `rotate(${deg}deg)` })), ms: 650, easing: "ease-in-out" },
};

function run(el: HTMLElement, fx: Effect, iterations: number): Animation[] {
  if (fx.effect === "variableColor") {
    const parts = [...el.querySelectorAll("svg > *")];
    if (parts.length === 1) return [el.animate([{ opacity: 0.3 }, { opacity: 1 }, { opacity: 0.3 }], { duration: 1300, iterations, easing: "ease-in-out" })];
    return parts.map((part, i) => part.animate([{ opacity: 0.25 }, { opacity: 1, offset: 0.35 }, { opacity: 0.25 }], { duration: 1300, delay: (i * 1300) / Math.max(1, parts.length), iterations, easing: "ease-in-out", fill: iterations === Infinity ? "backwards" : "none" }));
  }
  const plan = EFFECTS[fx.effect] ?? EFFECTS.bounce;
  const frames = fx.down && fx.effect === "bounce" ? plan.frames.map((f, i) => (i === 1 ? { ...f, transform: "scale(0.8) translateY(6%)" } : f)) : plan.frames;
  return [el.animate(frames, { duration: plan.ms, iterations, easing: plan.easing })];
}

const STATES = new Set(["scale", "appear", "disappear"]);

export function SymbolMotion({ name, effects, replace, children }: { name: string; effects: Effect[]; replace: boolean; children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  const keys = effects.map((fx) => fx.key ?? "").join("\n");
  const seen = useRef(keys);
  const shown = useRef(name);
  const moving = effects.filter((fx) => fx.on && !STATES.has(fx.effect));
  const loops = moving.map((fx) => `${fx.effect}${fx.down ? "-" : ""}${fx.repeat ?? ""}`).join();
  const latest = useRef({ effects, moving });
  latest.current = { effects, moving };

  useEffect(() => {
    const before = seen.current.split("\n");
    seen.current = keys;
    if (motionOff() || !ref.current) return;
    latest.current.effects.forEach((fx, i) => {
      if (fx.key !== undefined && before[i] !== fx.key) run(ref.current!, fx, fx.repeat && fx.repeat > 0 ? fx.repeat : 1);
    });
  }, [keys]);

  useEffect(() => {
    if (!loops || motionOff() || !ref.current) return;
    const running = latest.current.moving.flatMap((fx) => run(ref.current!, fx, fx.repeat && fx.repeat > 0 ? fx.repeat : Infinity));
    return () => running.forEach((a) => a.cancel());
  }, [loops, name]);

  useLayoutEffect(() => {
    if (shown.current === name) return;
    shown.current = name;
    if (replace && !motionOff()) ref.current?.animate([{ opacity: 0, transform: "scale(0.5)" }, { opacity: 1, transform: "none" }], { duration: 320, easing: POP });
  }, [name, replace]);

  const gone = effects.some((fx) => (fx.effect === "disappear" && fx.on) || (fx.effect === "appear" && !fx.on && fx.key === undefined));
  const scale = effects.find((fx) => fx.effect === "scale" && fx.on);
  return (
    <span ref={ref} className="pv-symfx" style={{ opacity: gone ? 0 : 1, transform: gone ? "scale(0.6)" : scale ? `scale(${scale.down ? 0.82 : 1.2})` : undefined }}>
      {children}
    </span>
  );
}

export function RollingText({ text, down }: { text: string; down?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const old = useRef(text);
  useLayoutEffect(() => {
    const before = old.current;
    old.current = text;
    const el = ref.current;
    if (!el || before === text || motionOff()) return;
    const up = down === undefined ? Number.parseFloat(text.replace(/[^\d.-]/g, "")) >= Number.parseFloat(before.replace(/[^\d.-]/g, "")) || Number.isNaN(Number.parseFloat(text)) : !down;
    const chars = [...el.children] as HTMLElement[];
    const from = [...before];
    const pad = chars.length - from.length;
    chars.forEach((c, i) => {
      if (from[i - pad] === c.textContent) return;
      c.animate([{ transform: `translateY(${up ? 70 : -70}%)`, opacity: 0, filter: "blur(2px)" }, { transform: "none", opacity: 1, filter: "none" }], { duration: 380, easing: "cubic-bezier(0.2, 0.9, 0.25, 1)", delay: (chars.length - 1 - i) * 18, fill: "backwards" });
    });
  }, [text, down]);
  return (
    <span ref={ref} aria-label={text}>
      {[...text].map((c, i, all) => (
        <span key={all.length - i} aria-hidden className="pv-digit">
          {c}
        </span>
      ))}
    </span>
  );
}
