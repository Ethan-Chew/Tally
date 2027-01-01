import type { Category } from "./api";

type Lab = [number, number, number];

function oklab(hex: string): Lab {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map((v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }) as Lab;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
const apart = (a: Lab, b: Lab) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Colours to hand out when categories share one. */
const SPARE = ["#dc2626", "#9a3412", "#ea580c", "#a16207", "#eab308", "#65a30d", "#15803d", "#0d9488", "#0e7490", "#0284c7", "#2563eb", "#1d4ed8", "#7c3aed", "#a855f7", "#c026d3", "#9d174d", "#e11d48", "#f472b6", "#78716c", "#64748b"];
const ALIKE = 0.03; // only colours that look the same; ones that are merely close were chosen

/**
 * The colour each category is shown in, by id. Subcategories usually inherit their parent's colour, so several can share one:
 * the first by name keeps the saved colour and the others get the spare colour least like any in use. Saved colours are not changed.
 */
export function distinctColors(categories: Pick<Category, "id" | "name" | "color">[]): Map<string, string> {
  const out = new Map<string, string>();
  const used: Lab[] = [];
  const waiting: typeof categories = [];
  for (const c of [...categories].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))) {
    const lab = /^#[0-9a-f]{6}$/i.test(c.color) ? oklab(c.color) : null;
    if (!lab || used.some((u) => apart(u, lab) < ALIKE)) { waiting.push(c); continue; }
    used.push(lab);
    out.set(c.id, c.color);
  }
  for (const c of waiting) {
    const nearest = (hex: string) => Math.min(...used.map((u) => apart(u, oklab(hex))), Infinity);
    const pick = SPARE.reduce((best, hex) => (nearest(hex) > nearest(best) ? hex : best));
    used.push(oklab(pick));
    out.set(c.id, pick);
  }
  return out;
}
