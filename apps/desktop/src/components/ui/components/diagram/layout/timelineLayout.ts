import type { DiagramTask, DiagramTextMetrics } from "../types";
import { wrapText } from "./textMetrics";

const day = 86400000;
const fullDate = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});
const shortDate = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const monthYear = new Intl.DateTimeFormat("en-US", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const shortMonth = new Intl.DateTimeFormat("en-US", {
  month: "short",
  timeZone: "UTC",
});

function monthStart(value: number, stride = 1) {
  const date = new Date(value);
  date.setUTCDate(1);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCMonth(Math.floor(date.getUTCMonth() / stride) * stride);
  return date.getTime();
}
function addMonths(value: number, count: number) {
  const date = new Date(value);
  date.setUTCMonth(date.getUTCMonth() + count);
  return date.getTime();
}
function weekStart(value: number) {
  return value - ((new Date(value).getUTCDay() + 6) % 7) * day;
}
export function timelineTaskDescription(task: DiagramTask) {
  if (task.status === "milestone")
    return task.label + ": " + fullDate.format(task.start) + " (milestone)";
  const duration = Number(((task.end - task.start) / day).toFixed(2));
  return (
    task.label +
    "\nStart: " +
    fullDate.format(task.start) +
    "\nEnd: " +
    fullDate.format(task.end) +
    " (exclusive)\nDuration: " +
    duration +
    (duration === 1 ? " day" : " days")
  );
}

export function layoutTimeline(
  tasks: readonly DiagramTask[],
  metrics: DiagramTextMetrics,
) {
  // Include the final boundary's day, so a milestone on that date has its own column.
  const first =
    Math.floor(Math.min(...tasks.map((task) => task.start)) / day) * day;
  const last =
    Math.floor(Math.max(...tasks.map((task) => task.end)) / day) * day + day;
  const days = (last - first) / day;
  const mode = days <= 31 ? "day" : days <= 182 ? "week" : "month";
  const monthStride =
    days <= 366 * 5
      ? 1
      : days <= 366 * 20
        ? 3
        : Math.max(12, Math.ceil(days / (365 * 100)) * 12);
  const start =
    mode === "day"
      ? first
      : mode === "week"
        ? weekStart(first)
        : monthStart(first, monthStride);
  const intervals: {
    date: number;
    end: number;
    label: string;
    weekend: boolean;
    group: string;
    shortGroup: string;
  }[] = [];
  for (let date = start; date < last; ) {
    const next =
      mode === "day"
        ? date + day
        : mode === "week"
          ? date + 7 * day
          : addMonths(date, monthStride);
    const value = new Date(date);
    const year = String(value.getUTCFullYear());
    const label =
      mode === "day"
        ? String(value.getUTCDate())
        : mode === "week"
          ? shortDate.format(date)
          : monthStride === 1
            ? shortMonth.format(date)
            : monthStride === 3
              ? "Q" + (Math.floor(value.getUTCMonth() / 3) + 1)
              : monthStride === 12
                ? year
                : year +
                  "–" +
                  String(value.getUTCFullYear() + monthStride / 12 - 1);
    intervals.push({
      date,
      end: next,
      label,
      weekend:
        mode === "day" && (value.getUTCDay() === 0 || value.getUTCDay() === 6),
      group:
        mode === "day"
          ? monthYear.format(date)
          : monthStride >= 12
            ? "Years"
            : year,
      shortGroup:
        mode === "day"
          ? shortMonth.format(date)
          : monthStride >= 12
            ? "Years"
            : year,
    });
    date = next;
  }
  const end = intervals.at(-1)!.end;
  const labelWidth = Math.min(
    300,
    Math.max(
      156,
      ...tasks.map((task) => metrics.width(task.label) + 40),
      ...tasks.map((task) => metrics.width(task.section ?? "", 600) + 28),
    ),
  );
  const startX = labelWidth + 24;
  // Keep the axis proportional to elapsed UTC days, including unequal months.
  const unit = Math.max(
    mode === "day" ? 32 : mode === "week" ? 82 : 64,
    ...intervals.map((interval) =>
      Math.max(
        metrics.width(interval.label, 500) + 16,
        metrics.width(interval.shortGroup, 600) + 12,
      ),
    ),
  );
  const minInterval = Math.min(
    ...intervals.map((interval) => (interval.end - interval.date) / day),
  );
  const plotWidth = Math.max(240, (((end - start) / day) * unit) / minInterval);
  const scale = (value: number) =>
    startX + ((value - start) / (end - start)) * plotWidth;
  const ticks = intervals.map((interval) => ({
    ...interval,
    x: scale(interval.date),
    width: scale(interval.end) - scale(interval.date),
  }));
  const groups: {
    label: string;
    shortLabel: string;
    x: number;
    width: number;
  }[] = [];
  for (const tick of ticks) {
    const group = groups.at(-1);
    if (group?.label === tick.group)
      group.width = tick.x + tick.width - group.x;
    else
      groups.push({
        label: tick.group,
        shortLabel: tick.shortGroup,
        x: tick.x,
        width: tick.width,
      });
  }
  const rangeEnd = last - day;
  const sameYear =
    new Date(first).getUTCFullYear() === new Date(rangeEnd).getUTCFullYear();
  const rangeLabel =
    first === rangeEnd
      ? fullDate.format(first)
      : (sameYear ? shortDate : fullDate).format(first) +
        " to " +
        fullDate.format(rangeEnd);
  const headerTop = 36;
  const headerRowHeight = Math.max(30, metrics.lineHeight + 10);
  const headerBottom = headerTop + headerRowHeight * 2;
  const rowStart = headerBottom + 8;
  let y = rowStart;
  let section: string | undefined;
  const sections: {
    label: string;
    y: number;
    lines: string[];
    height: number;
  }[] = [];
  const rows = tasks.map((task) => {
    if (task.section && task.section !== section) {
      const lines = wrapText(task.section, metrics, labelWidth - 20, 600);
      const height = Math.max(30, lines.length * metrics.lineHeight + 10);
      sections.push({ label: task.section, y: y + height / 2, lines, height });
      y += height;
      section = task.section;
    }
    const lines = wrapText(task.label, metrics, labelWidth - 32);
    const height = Math.max(38, lines.length * metrics.lineHeight + 16);
    const row = {
      task,
      x: scale(task.start),
      endX: scale(task.end),
      y: y + (height - 22) / 2,
      centerY: y + height / 2,
      height,
      lines,
      duration: (task.end - task.start) / day,
    };
    y += height;
    return row;
  });
  return {
    rows,
    sections,
    ticks,
    groups,
    mode,
    startX,
    labelWidth,
    plotWidth,
    headerTop,
    headerRowHeight,
    headerBottom,
    rowStart,
    rangeLabel,
    width: startX + plotWidth + 24,
    height: y + 24,
  };
}
