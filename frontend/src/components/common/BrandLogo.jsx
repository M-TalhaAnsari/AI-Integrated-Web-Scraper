export default function BrandLogo({ size = 26 }) {
  return (
    <span className="brand-lockup">
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <rect width="32" height="32" rx="8" fill="var(--blue)" />
        <circle cx="16" cy="16" r="9" stroke="#fff" strokeWidth="1.8" strokeOpacity="0.9" />
        <ellipse cx="16" cy="16" rx="4.5" ry="9" stroke="#fff" strokeWidth="1.6" strokeOpacity="0.85" />
        <line x1="7" y1="16" x2="25" y2="16" stroke="#fff" strokeWidth="1.6" strokeOpacity="0.85" />
        <circle cx="23.5" cy="9.5" r="2.5" fill="#38bdf8" stroke="#fff" strokeWidth="1.2" />
      </svg>
      <span className="brand-name">WebScraper</span>
    </span>
  );
}
