interface ContourWavesProps {
  className?: string;
}

const WAVE_OFFSETS = Array.from({ length: 24 }, (_, index) => index);

export function ContourWaves({ className = '' }: ContourWavesProps) {
  return (
    <svg
      viewBox="0 0 1440 420"
      preserveAspectRatio="none"
      fill="none"
      aria-hidden="true"
      className={`pointer-events-none max-w-full select-none ${className}`}
    >
      <defs>
        <linearGradient id="contourRibbonGrad" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#303030" stopOpacity="0.16" />
          <stop offset="25%" stopColor="#B8B8B8" stopOpacity="0.62" />
          <stop offset="52%" stopColor="#FFFFFF" stopOpacity="0.82" />
          <stop offset="80%" stopColor="#737373" stopOpacity="0.48" />
          <stop offset="100%" stopColor="#171717" stopOpacity="0.14" />
        </linearGradient>
        <linearGradient id="contourSecondaryGrad" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#171717" stopOpacity="0.1" />
          <stop offset="45%" stopColor="#D9D9D6" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#303030" stopOpacity="0.15" />
        </linearGradient>
        <linearGradient id="contourCrestFill" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#171717" stopOpacity="0.96" />
          <stop offset="100%" stopColor="#080808" stopOpacity="1" />
        </linearGradient>
      </defs>

      {/* Dark sculptural lower crest */}
      <path
        d="M0 248 C 240 165, 480 305, 740 232 C 990 162, 1220 278, 1440 212 L 1440 420 L 0 420 Z"
        fill="url(#contourCrestFill)"
      />

      {/* Sweeping secondary ridge */}
      <path
        d="M0 290 C 310 218, 560 326, 860 250 C 1100 190, 1280 288, 1440 246"
        stroke="url(#contourSecondaryGrad)"
        strokeWidth="1.2"
      />

      {/* Fine parallel contour lines inspired by the monochrome reference */}
      <g className="animate-wave-drift">
        {WAVE_OFFSETS.map((i) => {
          const yShift = i * 6.5;
          const xBend = i * 5;
          const opacity = Math.max(0.1, 0.76 - i * 0.028);
          return (
            <path
              key={i}
              d={`M -40 ${148 + yShift} C ${235 + xBend} ${72 + yShift * 0.72}, ${495 - xBend * 0.35} ${262 + yShift * 0.45}, 740 ${190 + yShift * 0.56} C ${995 + xBend * 0.3} ${118 + yShift * 0.45}, ${1225 - xBend * 0.45} ${248 + yShift * 0.65}, 1480 ${146 + yShift * 0.78}`}
              stroke="url(#contourRibbonGrad)"
              strokeWidth={i % 5 === 0 ? '1.3' : '0.75'}
              strokeOpacity={opacity}
            />
          );
        })}
      </g>
    </svg>
  );
}
