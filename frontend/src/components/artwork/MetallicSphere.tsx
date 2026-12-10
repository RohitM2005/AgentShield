interface MetallicSphereProps {
  className?: string;
  size?: 'hero' | 'compact';
}

export function MetallicSphere({ className = '', size = 'hero' }: MetallicSphereProps) {
  const dimensions =
    size === 'hero'
      ? 'h-44 w-44 sm:h-64 sm:w-64 md:h-72 md:w-72 lg:h-[330px] lg:w-[330px]'
      : 'h-28 w-28 sm:h-36 sm:w-36 lg:h-44 lg:w-44';

  return (
    <div
      className={`relative max-w-full shrink-0 select-none pointer-events-none ${dimensions} ${className}`}
      aria-hidden="true"
    >
      {/* Contained monochrome atmospheric halo */}
      <div
        className="absolute inset-0 scale-115 rounded-full opacity-40 blur-2xl"
        style={{
          background:
            'radial-gradient(circle at 44% 32%, rgba(255,255,255,0.5) 0%, rgba(184,184,184,0.18) 46%, rgba(8,8,8,0) 74%)',
        }}
      />
      <svg viewBox="0 0 360 360" fill="none" className="relative h-full w-full animate-sphere-float">
        <defs>
          <radialGradient id="sphereBodyGrad" cx="36%" cy="26%" r="70%">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="22%" stopColor="#F2F2EF" />
            <stop offset="52%" stopColor="#A6A6A6" />
            <stop offset="78%" stopColor="#323232" />
            <stop offset="94%" stopColor="#121212" />
            <stop offset="100%" stopColor="#080808" />
          </radialGradient>
          <radialGradient id="sphereSpecularArc" cx="32%" cy="22%" r="48%">
            <stop offset="0%" stopColor="rgba(255,255,255,0.9)" />
            <stop offset="45%" stopColor="rgba(255,255,255,0.22)" />
            <stop offset="100%" stopColor="rgba(255,255,255,0)" />
          </radialGradient>
          <radialGradient id="sphereRimGrad" cx="50%" cy="50%" r="50%">
            <stop offset="80%" stopColor="rgba(255,255,255,0)" />
            <stop offset="96%" stopColor="rgba(255,255,255,0.48)" />
            <stop offset="100%" stopColor="rgba(255,255,255,0.1)" />
          </radialGradient>
          <linearGradient id="sphereLowerBounce" x1="25%" y1="75%" x2="75%" y2="95%">
            <stop offset="0%" stopColor="rgba(217,217,214,0)" />
            <stop offset="50%" stopColor="rgba(217,217,214,0.24)" />
            <stop offset="100%" stopColor="rgba(217,217,214,0)" />
          </linearGradient>
        </defs>

        <circle cx="180" cy="180" r="154" fill="url(#sphereBodyGrad)" />
        <circle cx="180" cy="180" r="154" fill="url(#sphereSpecularArc)" />
        <circle cx="180" cy="180" r="154" fill="url(#sphereLowerBounce)" />
        <circle cx="180" cy="180" r="154" fill="url(#sphereRimGrad)" />

        {/* Subtle brushed meridian reflection arc */}
        <path
          d="M 82 118 A 118 118 0 0 1 218 68"
          stroke="rgba(255,255,255,0.42)"
          strokeWidth="1.25"
          strokeLinecap="round"
          fill="none"
        />

        {/* Precision governance aperture mark */}
        <circle cx="180" cy="86" r="5" fill="#171717" opacity="0.88" />
        <path
          d="M177.5 84C178.7 82.8 180.5 82.8 181.7 84"
          stroke="#FFFFFF"
          strokeWidth="1.2"
          strokeLinecap="round"
          opacity="0.78"
        />
      </svg>
    </div>
  );
}
