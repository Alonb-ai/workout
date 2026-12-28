const STEPS = [0.5, 1, 2, 5, 10, 20, 50, 100];

/**
 * Round, evenly spaced axis ticks around the data. Recharts keeps a custom
 * domain's raw ends as ticks, which put labels like 7.95 and 102.3 on a chart.
 */
export function niceAxis(
  values: Array<number | null | undefined>,
): { domain: [number, number]; ticks: number[] } | Record<string, never> {
  const v = values.filter((x): x is number => typeof x === 'number' && Number.isFinite(x));
  if (v.length === 0) return {};
  const min = Math.min(...v);
  const max = Math.max(...v);
  const step = STEPS.find((s) => (max - min) / s <= 4) ?? Math.ceil((max - min) / 4);
  const lo = Math.floor(min / step) * step;
  let hi = Math.ceil(max / step) * step;
  if (hi === lo) hi = lo + step;
  const ticks: number[] = [];
  for (let i = 0; lo + i * step <= hi + 1e-9; i++) ticks.push(lo + i * step);
  return { domain: [lo, hi], ticks };
}
