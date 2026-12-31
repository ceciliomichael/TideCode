import { domain } from "./chartScales";
export function histogram(
  values: readonly number[],
  bins = Math.min(20, Math.ceil(Math.sqrt(values.length))),
) {
  const [min, max] = domain(values);
  const step = (max - min) / bins;
  const counts = Array.from({ length: bins }, () => 0);
  for (const value of values)
    counts[Math.max(0, Math.min(bins - 1, Math.floor((value - min) / step)))]++;
  return { min, max, step, counts };
}
export function boxStatistics(values: readonly number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const quantile = (p: number) => {
    const i = (sorted.length - 1) * p,
      lower = Math.floor(i),
      fraction = i - lower;
    return sorted[lower] + (sorted[Math.ceil(i)] - sorted[lower]) * fraction;
  };
  const q1 = quantile(0.25),
    median = quantile(0.5),
    q3 = quantile(0.75),
    iqr = q3 - q1;
  const inliers = sorted.filter(
    (v) => v >= q1 - 1.5 * iqr && v <= q3 + 1.5 * iqr,
  );
  return {
    q1,
    median,
    q3,
    low: inliers[0],
    high: inliers.at(-1)!,
    outliers: sorted.filter((v) => v < inliers[0] || v > inliers.at(-1)!),
  };
}
