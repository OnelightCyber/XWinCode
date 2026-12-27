import { useLayoutEffect, useRef, type ButtonHTMLAttributes, type CSSProperties, type HTMLAttributes, type ReactNode } from "react";
import { useLens } from "./lens";

export function Glass({ children, ...rest }: HTMLAttributes<HTMLDivElement>) {
  const ref = useRef<HTMLDivElement>(null);
  useLens(ref);
  return (
    <div ref={ref} {...rest}>
      {children}
    </div>
  );
}

export function GlassButton({ children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) {
  const ref = useRef<HTMLButtonElement>(null);
  useLens(ref);
  return (
    <button ref={ref} {...rest}>
      {children}
    </button>
  );
}

export function FitText({ min, style, children }: { min: number; style?: CSSProperties; children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const box = el?.parentElement?.closest<HTMLElement>(".pv-n");
    if (!el || !box) return;
    const fits = () => el.scrollHeight <= el.clientHeight + parseFloat(getComputedStyle(el).fontSize) * 0.4 && el.scrollWidth <= el.clientWidth + 1 && el.offsetHeight <= box.clientHeight + 1;
    const settle = () => {
      let k = 1;
      el.style.fontSize = "";
      el.style.lineHeight = "";
      while (k > min && !fits()) {
        k = Math.max(min, k - 0.04);
        el.style.fontSize = `${k}em`;
        el.style.lineHeight = "1.1934";
      }
    };
    settle();
    const watch = new ResizeObserver(settle);
    watch.observe(box.parentElement ?? box);
    return () => watch.disconnect();
  });
  return (
    <span ref={ref} className="pv-text" style={style}>
      {children}
    </span>
  );
}
