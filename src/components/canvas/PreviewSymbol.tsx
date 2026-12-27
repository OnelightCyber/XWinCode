import { lazy, memo, Suspense, useId, type CSSProperties } from "react";
import { sfGlyph, type Glyph } from "../../lib/preview/sf";

const SpareSymbol = lazy(() => import("./SpareSymbol"));

const EM = 1.33;

const Shape = ({ glyph, ...rest }: { glyph: Glyph; fill?: string; stroke?: string; transform?: string }) => (
  <text className="pv-glyph" x="0" y="56" {...rest}>
    {glyph.char}
  </text>
);

export const SfIcon = memo(function SfIcon({ name, size = 1, fit, style }: { name: string; size?: number | string; fit?: boolean; style?: CSSProperties }) {
  const id = useId();
  const found = sfGlyph(name);
  if (!found) {
    const side = fit ? "100%" : typeof size === "number" ? `${1.05 * size}em` : size;
    return (
      <Suspense fallback={<svg className="pv-sym" width={side} height={side} style={{ flex: "none", ...style }} />}>
        <SpareSymbol name={name} side={side} style={style} />
      </Suspense>
    );
  }
  const { glyph, around, solid } = found;
  const [x0, y0, x1, y1] = around ? [4, 4, 52, 52] : glyph.box;
  const w = Math.max(1, x1 - x0) + 1;
  const h = Math.max(1, y1 - y0) + 1;
  const k = (EM * (!around && name.startsWith("chevron") ? 0.86 : 1)) / 56;
  const scaled = typeof size === "number" ? (n: number) => `${(n * k * size).toFixed(3)}em` : (n: number) => `calc(${size} * ${(n / 56).toFixed(3)})`;
  const cx = (glyph.box[0] + glyph.box[2]) / 2;
  const cy = (glyph.box[1] + glyph.box[3]) / 2;
  const small = `translate(28 28) scale(0.54) translate(${-cx} ${-cy})`;
  return (
    <svg className="pv-sym" viewBox={`${x0 - 0.5} ${y0 - 0.5} ${w} ${h}`} width={fit ? "100%" : scaled(w)} height={fit ? "100%" : scaled(h)} aria-hidden style={{ flex: "none", overflow: "visible", ...style }}>
      {!around ? (
        <Shape glyph={glyph} />
      ) : solid ? (
        <>
          <mask id={id}>
            <rect width="56" height="56" fill="#fff" />
            <Shape glyph={glyph} fill="#000" stroke="#000" transform={small} />
          </mask>
          <g mask={`url(#${id})`}>{around === "circle" ? <circle cx="28" cy="28" r="24" fill="currentColor" /> : <rect x="6" y="6" width="44" height="44" rx="9" fill="currentColor" />}</g>
        </>
      ) : (
        <>
          {around === "circle" ? <circle cx="28" cy="28" r="22" fill="none" stroke="currentColor" strokeWidth="3.6" /> : <rect x="7.5" y="7.5" width="41" height="41" rx="8" fill="none" stroke="currentColor" strokeWidth="3.6" />}
          <Shape glyph={glyph} transform={small} />
        </>
      )}
    </svg>
  );
});

export function StatusIcons({ small }: { small?: boolean }) {
  const k = small ? 0.85 : 1;
  return (
    <>
      <svg width={19 * k} height={12.5 * k} viewBox="0 0 19 12.5" fill="currentColor">
        <rect x="0" y="8" width="3.2" height="4.5" rx="1" />
        <rect x="5.2" y="5.6" width="3.2" height="6.9" rx="1" />
        <rect x="10.4" y="2.9" width="3.2" height="9.6" rx="1" />
        <rect x="15.6" y="0" width="3.2" height="12.5" rx="1" />
      </svg>
      <svg width={17.2 * k} height={12.4 * k} viewBox="0 0 17.2 12.4" fill="none" stroke="currentColor" strokeWidth="2.3">
        <path d="M1 4.9a10.9 10.9 0 0 1 15.2 0" />
        <path d="M3.7 7.9a7 7 0 0 1 9.8 0" />
        <path d="M8.6 12.3 5.9 9.6a3.9 3.9 0 0 1 5.4 0z" fill="currentColor" stroke="none" />
      </svg>
      <svg width={27.4 * k} height={13 * k} viewBox="0 0 27.4 13">
        <rect x="0.5" y="0.5" width="24" height="12" rx="3.8" fill="none" stroke="currentColor" strokeOpacity="0.4" />
        <rect x="2" y="2" width="21" height="9" rx="2.5" fill="currentColor" />
        <path d="M26 4.4v4.2a2.3 2.3 0 0 0 0-4.2z" fill="currentColor" fillOpacity="0.45" />
      </svg>
    </>
  );
}
