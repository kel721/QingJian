// Small folded notebook with a warm pencil. All strokes scale with the empty slot.
export function EmptyNote() {
  return (
    <svg width="100" height="80" viewBox="0 0 100 80" aria-hidden="true" fill="none">
      <defs>
        <linearGradient id="sheet" x2=".3" y2="1">
          <stop stopColor="var(--surface-elevated)" />
          <stop offset="1" stopColor="var(--haze)" />
        </linearGradient>
        <linearGradient id="cover" x2=".3" y2="1">
          <stop stopColor="var(--sky)" />
          <stop offset="1" stopColor="var(--mountain)" />
        </linearGradient>
      </defs>
      <ellipse cx="48" cy="71" rx="33" ry="3" fill="var(--accent-soft)" />
      <rect
        x="20"
        y="16"
        width="43"
        height="54"
        rx="7"
        transform="rotate(-11 20 16)"
        fill="url(#cover)"
      />
      <g transform="rotate(6 50 40)">
        <path
          d="M34 11h32q6 0 6 6v37L60 67H34q-6 0-6-6V17q0-6 6-6Z"
          fill="url(#sheet)"
          stroke="var(--accent-ring)"
          strokeWidth="1.2"
        />
        <path d="M60 67v-8q0-5 5-5h7Z" fill="var(--sky)" />
        <g strokeLinecap="round" strokeWidth="2.6" stroke="var(--mountain)">
          <path d="m36 27 2.8 2.5 4.5-5m-7.3 13 2.8 2.5 4.5-5" />
          <path d="M49 27h13M49 37.5h9M37 49h14" opacity=".5" />
        </g>
      </g>
      <g transform="rotate(36 68 38)">
        <rect x="64" y="15" width="9" height="34" rx="2" fill="#f79438" />
        <path d="M64 19h5v30h-5z" fill="#ffd476" />
        <path d="M64 20h9v3h-9z" fill="#fff7db" />
        <path d="M64 49h9l-4.5 8Z" fill="#ffd7ae" />
        <path d="M66.6 54h3.8l-1.9 3.5Z" fill="#6f4d38" />
      </g>
      <path d="m14 21 1.5 4.5L20 27l-4.5 1.5L14 33l-1.5-4.5L8 27l4.5-1.5Z" fill="#ffc65c" />
      <circle cx="79" cy="9" r="2.1" fill="var(--sky)" />
      <circle cx="85" cy="55" r="2.3" fill="var(--sky)" />
    </svg>
  );
}
