const DASH = '\u2212';

/** Integers print as-is; non-integers (e.g. AST/TO) get one decimal; null is "−". */
export function fmtNum(v: number | null): string {
  if (v === null) return DASH;
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

/** Ratio 0..1 -> percentage with one decimal and no '%' sign. */
export function fmtPct(v: number | null): string {
  return v === null ? DASH : (v * 100).toFixed(1);
}

export function fmtMadeAtt(m: number, a: number | null): string {
  return `${m}-${a === null ? DASH : a}`;
}
