import type { CSSProperties } from "react";
import type { FontSpec } from "../../lib/preview/types";

const FIRST = 6;
const PRO = [41, 34, 26, 19, 12, 6, 0, -6, -11, -16, -20, -26, -25, -24, -23, -18, -12, -4, 3, 6, 8, 11, 14, 14, 14, 13, 13, 12, 12, 11, 10, 10, 10, 10, 10, 9, 9, 9, 8, 8, 8, 8, 8, 7, 7, 7, 6, 6, 6];
const ROUNDED = [87, 80, 72, 65, 58, 52, 46, 40, 35, 30, 26, 22, 21, 20, 18, 17, 16, 16, 15, 14, 14, 14, 13, 13, 12, 12, 12, 12, 12, 11, 11, 10, 10, 10, 10, 10, 10, 9, 8, 8, 8, 8, 8, 8, 7, 6, 6, 6, 6];

function pick(table: number[], size: number): number {
  const at = Math.max(0, size - FIRST);
  if (at >= table.length - 1) return (table[table.length - 1] * Math.max(0, 80 - size)) / (80 - FIRST - table.length + 1);
  const low = Math.floor(at);
  return table[low] + (table[low + 1] - table[low]) * (at - low);
}

export const lineOf = (size: number) => Math.ceil(size * 1.193359 * 3 - 0.02) / 3;

export function sizeVars(size: number): CSSProperties {
  const vars: Record<string, string> = {
    "--pv-track": (pick(PRO, size) / 1000).toFixed(4),
    "--pv-track-r": (pick(ROUNDED, size) / 1000).toFixed(4),
    "--pv-opsz": (14 + 18 * Math.max(0, Math.min(1, (size - 17) / 11))).toFixed(1),
  };
  return vars as CSSProperties;
}

export function designVars(design: NonNullable<FontSpec["design"]> | "custom"): CSSProperties {
  const vars = { "--pv-pro": design === "default" ? "1" : "0", "--pv-rnd": design === "rounded" ? "1" : "0" };
  return vars as CSSProperties;
}
