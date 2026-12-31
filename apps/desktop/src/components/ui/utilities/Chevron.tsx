export function Chevron({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M4.5 6.25 L8 9.75 L11.5 6.25"
        stroke="currentColor"
        strokeWidth="var(--ss-stroke-width, 1.5px)"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
