// The Acme logo: a rounded square with a triangle cut out, then the "Acme"
// wordmark drawn as strokes. Everything follows the text color, so the same
// logo reads on the light and dark themes.

export function Logo({ height = 22 }: { height?: number }) {
  return (
    <svg
      className="acme-logo"
      height={height}
      viewBox="0 0 108 28"
      fill="none"
      role="img"
      aria-label="Acme"
    >
      <path
        d="M8 1h12a7 7 0 0 1 7 7v12a7 7 0 0 1-7 7H8a7 7 0 0 1-7-7V8a7 7 0 0 1 7-7zM14 7.5 21 20.5H7z"
        fill="currentColor"
        fillRule="evenodd"
      />
      <path
        d="M38 23 45 5l7 18M40.7 16h8.6M66.6 13.2a6.5 6.5 0 1 0 0 6.6M72 23V10.5M72 15a4 4 0 0 1 8 0v8M80 15a4 4 0 0 1 8 0v8M92.5 16.5h13a6.5 6.5 0 1 0-1.9 4.6"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
