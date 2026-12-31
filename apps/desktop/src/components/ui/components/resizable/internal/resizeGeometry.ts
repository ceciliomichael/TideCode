export interface SizeLimit {
  min: number;
  max: number;
}

function finite(value: number | undefined, fallback: number) {
  return value !== undefined && Number.isFinite(value) ? value : fallback;
}
function percent(value: number | undefined, fallback: number) {
  return Math.min(100, Math.max(0, finite(value, fallback)));
}

export function sizeLimits(
  panels: { minSize?: number; maxSize?: number }[],
): SizeLimit[] {
  const limits = panels.map((panel) => {
    const min = percent(panel.minSize, 0);
    return { min, max: Math.max(min, percent(panel.maxSize, 100)) };
  });
  // If constraints cannot fit the container, proportionally relax minima
  // or distribute the remaining space above maxima. Never produce overflow.
  const minimum = limits.reduce((sum, limit) => sum + limit.min, 0);
  const maximum = limits.reduce((sum, limit) => sum + limit.max, 0);
  if (minimum > 100)
    return limits.map((limit) => ({
      min: (limit.min * 100) / minimum,
      max: limit.max,
    }));
  if (maximum < 100)
    return limits.map((limit) => ({
      ...limit,
      max: limit.max + (100 - maximum) / limits.length,
    }));
  return limits;
}

export function normalizeSizes(
  values: readonly (number | undefined)[],
  limits: SizeLimit[],
) {
  if (!limits.length) return [];
  const specified = limits.map((_, i) =>
    values[i] === undefined ? undefined : percent(values[i], 0),
  );
  const known = specified.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  const missing = specified.filter((value) => value === undefined).length;
  const fallback = missing ? Math.max(0, 100 - known) / missing : 0;
  const sizes = specified.map((value) => value ?? fallback);
  const total = sizes.reduce((sum, value) => sum + value, 0);
  for (let i = 0; i < sizes.length; i++) {
    const value = total ? (sizes[i] * 100) / total : 100 / sizes.length;
    sizes[i] = Math.max(limits[i].min, Math.min(limits[i].max, value));
  }
  // Redistribute the remaining difference among panels with capacity.
  for (let pass = 0; pass <= sizes.length; pass++) {
    const diff = 100 - sizes.reduce((sum, value) => sum + value, 0);
    if (Math.abs(diff) < 1e-8) break;
    const eligible = sizes.map((value, i) =>
      diff > 0 ? limits[i].max - value : value - limits[i].min,
    );
    const capacity = eligible.reduce(
      (sum, value) => sum + Math.max(0, value),
      0,
    );
    if (capacity <= 1e-8) break;
    for (let i = 0; i < sizes.length; i++)
      sizes[i] += (diff * Math.max(0, eligible[i])) / capacity;
  }
  return sizes;
}

export function pairRange(
  sizes: readonly number[],
  limits: SizeLimit[],
  index: number,
) {
  const total = sizes[index] + sizes[index + 1];
  return {
    min: Math.max(limits[index].min, total - limits[index + 1].max),
    max: Math.min(limits[index].max, total - limits[index + 1].min),
  };
}

export function resizePair(
  sizes: readonly number[],
  limits: SizeLimit[],
  index: number,
  next: number,
) {
  const { min, max } = pairRange(sizes, limits, index);
  const value = Math.max(min, Math.min(max, next));
  const result = [...sizes];
  result[index] = value;
  result[index + 1] = sizes[index] + sizes[index + 1] - value;
  return result;
}
