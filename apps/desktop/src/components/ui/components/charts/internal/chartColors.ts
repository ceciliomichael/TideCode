import type { DiagramData, DiagramTask } from "../../diagram/types";

const piePalette = Array.from(
  { length: 8 },
  (_, i) => `var(--ss-chart-color-${i + 1})`,
);
const xyPalette = [
  "var(--ss-accent)",
  "var(--ss-green)",
  "var(--ss-amber)",
  "var(--ss-red)",
  ...piePalette,
];

/** Opaque hexadecimal colors keep validation and contrast identical in SSR and browsers. */
export function safeChartColor(value: unknown): value is string {
  return (
    typeof value === "string" && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value)
  );
}
export function chartColor(data: DiagramData, index: number) {
  const chart = data.chart!;
  const fallback = data.kind === "pie" ? piePalette : xyPalette;
  const palette = chart.palette?.length ? chart.palette : fallback;
  return (
    (data.kind === "pie"
      ? chart.series[0].colors?.[index]
      : chart.series[index].color) ?? palette[index % palette.length]
  );
}
export function taskColor(data: DiagramData, task: DiagramTask) {
  const sections = data.taskColors?.sections;
  const statuses = data.taskColors?.statuses;
  const status = task.status ?? "default";
  return (
    task.color ??
    (task.section && sections && Object.hasOwn(sections, task.section)
      ? sections[task.section]
      : undefined) ??
    (statuses && Object.hasOwn(statuses, status) ? statuses[status] : undefined)
  );
}
export function contrastText(color: string) {
  const digits =
    color.length === 4
      ? color
          .slice(1)
          .split("")
          .map((c) => c + c)
          .join("")
      : color.slice(1);
  const channels = [0, 2, 4]
    .map((i) => parseInt(digits.slice(i, i + 2), 16) / 255)
    .map((value) =>
      value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
    );
  const luminance =
    channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  return luminance > 0.179 ? "#000" : "#fff";
}
