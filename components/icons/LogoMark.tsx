/**
 * The LendLoop mark: an item lent out and returned round a loop. Same drawing
 * as app/icon.svg (the favicon), which needs literal colours; keep them in step.
 */
export function LogoMark({ className = "size-7" }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 32 32"
      className={`shrink-0 ${className}`}
    >
      <rect width="32" height="32" rx="7" className="fill-primary" />
      <g fill="none" strokeWidth={3} strokeLinecap="round">
        <path
          d="M8.6 14.6A7.5 7.5 0 0 1 21.3 10.7"
          className="stroke-primary-soft"
        />
        <path
          d="M23.4 17.4A7.5 7.5 0 0 1 10.7 21.3"
          className="stroke-clay-400"
        />
      </g>
      <path d="M24.3 13.1 19.4 12.6 23.8 8.2Z" className="fill-primary-soft" />
      <path d="M7.7 18.9 12.6 19.4 8.2 23.8Z" className="fill-clay-400" />
    </svg>
  );
}
