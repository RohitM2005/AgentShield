export function VortexPreviewCard() {
  const rings = [96, 82, 68, 54, 40, 26, 14];

  return (
    <div className="dark-surface relative w-full min-w-0 max-w-full overflow-hidden rounded-xl border border-[#303030] bg-[#080808] p-4 text-[#FFFFFF] sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#303030] pb-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="h-2 w-2 shrink-0 rounded-full bg-[#FFFFFF]" />
          <span className="h-2 w-2 shrink-0 rounded-full bg-[#737373]" />
          <span className="ml-1 truncate font-mono text-[11px] uppercase tracking-[0.12em] text-[#B8B8B8]">
            GATEWAY TOPOLOGY
          </span>
        </div>
      </div>

      <div className="my-4 flex items-center justify-center py-2">
        <svg viewBox="0 0 240 240" className="h-36 w-36 max-w-full animate-vortex-slow sm:h-44 sm:w-44" aria-hidden="true">
          <defs>
            <radialGradient id="vortexGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.9" />
              <stop offset="40%" stopColor="#B8B8B8" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#080808" stopOpacity="0" />
            </radialGradient>
          </defs>
          <circle cx="120" cy="120" r="108" fill="url(#vortexGlow)" opacity="0.35" />
          {rings.map((radius, idx) => (
            <ellipse
              key={radius}
              cx="120"
              cy="120"
              rx={radius}
              ry={radius * (0.68 + (idx % 3) * 0.09)}
              transform={`rotate(${idx * 24} 120 120)`}
              fill="none"
              stroke={idx % 2 === 0 ? '#FFFFFF' : '#737373'}
              strokeWidth={idx === 0 ? '1.1' : '0.8'}
              strokeDasharray={idx % 3 === 0 ? 'none' : '4 4'}
              opacity={0.3 + idx * 0.08}
            />
          ))}
          <circle cx="120" cy="120" r="7" fill="#FFFFFF" />
        </svg>
      </div>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#303030] bg-[#171717] px-3 py-2.5">
        <div className="min-w-0">
          <p className="font-mono text-[10px] uppercase tracking-wider text-[#B8B8B8]">
            DECISION ENGINE
          </p>
          <p className="text-xs font-medium text-[#FFFFFF] break-words">
            Fail-Closed · SHA-256 Bound
          </p>
        </div>
      </div>

      <p className="text-xs leading-relaxed text-[#B8B8B8]">
        Architectural illustration of the gateway that evaluates requests and records outcomes.
      </p>
    </div>
  );
}
