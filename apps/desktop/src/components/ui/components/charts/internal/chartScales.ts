export function domain(
  values: readonly number[],
  zero = false,
): [number, number] {
  let min = Math.min(...values),
    max = Math.max(...values);
  if (zero) {
    min = Math.min(0, min);
    max = Math.max(0, max);
  }
  if (min === max) {
    const pad = Math.abs(min) * 0.1 || 1;
    min -= pad;
    max += pad;
  }
  return [min, max];
}
export function scale(
  bounds: readonly [number, number],
  start: number,
  end: number,
) {
  return (value: number) =>
    start + ((value - bounds[0]) / (bounds[1] - bounds[0])) * (end - start);
}
export function ticks(bounds: readonly [number, number]) {
  return Array.from(
    { length: 5 },
    (_, i) => bounds[0] + ((bounds[1] - bounds[0]) * i) / 4,
  );
}
export function formatNumber(n: number) {
  return Number(n.toPrecision(4)).toString();
}
export function paletteColor(
  palette: readonly string[] | undefined,
  index: number,
  color?: string,
) {
  return (
    color ??
    palette?.[index % palette.length] ??
    `var(--ss-chart-color-${(index % 8) + 1})`
  );
}
