interface CaVacLogoProps {
  className?: string;
}

export function CaVacLogo({ className }: CaVacLogoProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="cavac-logo-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#0E5AA8" />
          <stop offset="100%" stopColor="#00244A" />
        </linearGradient>
        <linearGradient id="cavac-logo-glass" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#0284C7" />
        </linearGradient>
        <linearGradient id="cavac-logo-badge" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#10C952" />
          <stop offset="100%" stopColor="#009E39" />
        </linearGradient>
      </defs>

      {/* Rounded HEC Navy app tile */}
      <rect width="64" height="64" rx="15" fill="url(#cavac-logo-bg)" />

      {/* Wheels peeking under bus */}
      <rect x="16.5" y="47" width="7" height="6.5" rx="3" fill="#7DD3FC" />
      <rect x="36.5" y="47" width="7" height="6.5" rx="3" fill="#7DD3FC" />

      {/* Side mirrors */}
      <rect x="8.5" y="25" width="4" height="8" rx="2" fill="#BAE6FD" />
      <rect x="47.5" y="25" width="4" height="8" rx="2" fill="#BAE6FD" />

      {/* Main shuttle bus body */}
      <rect x="12.5" y="16" width="35" height="33.5" rx="7.5" fill="#FFFFFF" />

      {/* Top destination header bar */}
      <rect x="23" y="18.8" width="14" height="2.4" rx="1.2" fill="#003366" fillOpacity="0.32" />

      {/* Windshield */}
      <rect x="16.5" y="23" width="27" height="14" rx="3.5" fill="url(#cavac-logo-glass)" />
      <path
        d="M19.5 23 L26.5 23 L21 37 L16.5 37 L16.5 26.5 A3.5 3.5 0 0 1 19.5 23 Z"
        fill="#FFFFFF"
        fillOpacity="0.22"
      />

      {/* Headlights & front grille */}
      <circle cx="20.5" cy="43" r="2.8" fill="#003366" />
      <circle cx="39.5" cy="43" r="2.8" fill="#003366" />
      <rect x="26" y="42" width="8" height="2.2" rx="1.1" fill="#94A3B8" />

      {/* Playful emerald "?" badge */}
      <circle cx="48.5" cy="15.5" r="12.2" fill="#063669" />
      <circle cx="48.5" cy="15.5" r="10.2" fill="url(#cavac-logo-badge)" />
      <path
        d="M45.3 12.9 C45.3 11.1 46.7 9.9 48.6 9.9 C50.5 9.9 51.8 11.0 51.8 12.6 C51.8 13.9 51.0 14.7 49.9 15.3 C49.0 15.8 48.6 16.3 48.6 17.2 L48.6 17.7"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="2.8"
        strokeLinecap="round"
      />
      <circle cx="48.6" cy="21.3" r="1.65" fill="#FFFFFF" />
    </svg>
  );
}
