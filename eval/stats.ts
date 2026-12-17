// Small, dependency-free statistics for the benchmark.

export interface Proportion {
  k: number;
  n: number;
  rate: number | null;
  ci95: [number, number] | null;
}

/** Wilson score interval, 95%. */
export function wilson(k: number, n: number): Proportion {
  if (n === 0) return { k, n, rate: null, ci95: null };
  const z = 1.959963984540054;
  const p = k / n;
  const denom = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denom;
  return { k, n, rate: round(p), ci95: [round(Math.max(0, centre - half)), round(Math.min(1, centre + half))] };
}

export function round(x: number, places = 4): number {
  const f = 10 ** places;
  return Math.round(x * f) / f;
}

/** Linear-interpolated quantile of a sorted copy (same method as numpy's default). */
export function quantile(values: number[], q: number): number | null {
  if (!values.length) return null;
  const v = [...values].sort((a, b) => a - b);
  const pos = (v.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  const a = v[lo] as number;
  const b = v[hi] as number;
  return round(a + (b - a) * (pos - lo), 2);
}

export function f1(precision: number | null, recall: number | null): number | null {
  if (precision === null || recall === null || precision + recall === 0) return precision === 0 && recall === 0 ? 0 : null;
  return round((2 * precision * recall) / (precision + recall));
}
