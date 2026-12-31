/** Compact directional glyph shared by navigation controls and keycaps. */
const paths = {
  up: "M8 12V4m-3 3 3-3 3 3",
  down: "M8 4v8m-3-3 3 3 3-3",
  left: "M12 8H4m3-3-3 3 3 3",
  right: "M4 8h8m-3-3 3 3-3 3",
} as const;

export function Arrow({
  direction,
  size = 16,
  className,
}: {
  direction: keyof typeof paths;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      data-directional-arrow={direction}
    >
      <path d={paths[direction]} />
    </svg>
  );
}
