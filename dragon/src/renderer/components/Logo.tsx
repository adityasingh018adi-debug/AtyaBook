export function DragonMark({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden>
      <defs>
        <linearGradient id="dg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#5fe0ff" />
          <stop offset="1" stopColor="#1f6bff" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="16" fill="#0b1630" stroke="url(#dg)" strokeWidth="3" />
      <path d="M17 44c6-2 9-7 10-13 1-7 6-12 14-12 4 0 7 2 8 4-4-1-7 0-8 3 5 0 8 3 8 7-3-2-6-2-8 0 2 3 1 7-3 9-4 2-10 3-21 2z" fill="url(#dg)" />
      <circle cx="40" cy="25" r="1.8" fill="#0b1630" />
    </svg>
  );
}
