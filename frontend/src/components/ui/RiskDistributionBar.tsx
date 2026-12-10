interface RiskDistributionBarProps {
  low: number;
  medium: number;
  high: number;
  unavailable?: boolean;
}

export function RiskDistributionBar({
  low,
  medium,
  high,
  unavailable = false,
}: RiskDistributionBarProps) {
  const evaluatedTotal = low + medium + high;
  const lowWidth = evaluatedTotal > 0 ? (low / evaluatedTotal) * 100 : 0;
  const medWidth = evaluatedTotal > 0 ? (medium / evaluatedTotal) * 100 : 0;
  const highWidth = evaluatedTotal > 0 ? (high / evaluatedTotal) * 100 : 0;

  return (
    <div className="min-w-0 space-y-3">
      <div
        className="flex h-3 w-full overflow-hidden rounded-full border border-[#D9D9D6] bg-[#F2F2EF]"
        role="img"
        aria-label={
          unavailable
            ? 'Risk distribution unavailable'
            : `Evaluated risk distribution: ${low} low, ${medium} medium, ${high} high`
        }
      >
        {unavailable || evaluatedTotal === 0 ? (
          <div className="h-full w-full bg-[#D9D9D6]" />
        ) : (
          <>
            {low > 0 && (
              <div
                style={{ width: `${lowWidth}%` }}
                className="min-w-[4px] bg-[#22C55E] transition-all duration-300"
              />
            )}
            {medium > 0 && (
              <div
                style={{ width: `${medWidth}%` }}
                className="min-w-[4px] bg-[#EAB308] transition-all duration-300"
              />
            )}
            {high > 0 && (
              <div
                style={{ width: `${highWidth}%` }}
                className="min-w-[4px] bg-[#EF4444] transition-all duration-300"
              />
            )}
          </>
        )}
      </div>

      <div className="grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-3 sm:gap-3">
        <div className="min-w-0 rounded-lg border border-[#D9D9D6] bg-[#F2F2EF] px-3 py-2.5">
          <div className="flex items-center gap-1.5 text-[#525252]">
            <span className="h-2 w-2 shrink-0 rounded-full bg-[#22C55E]" />
            <span>Low (0–29)</span>
          </div>
          <div className="mt-1 font-display text-lg font-semibold text-[#080808] tabular-nums">
            {unavailable ? 'Unavailable' : low}
          </div>
        </div>
        <div className="min-w-0 rounded-lg border border-[#D9D9D6] bg-[#F2F2EF] px-3 py-2.5">
          <div className="flex items-center gap-1.5 text-[#525252]">
            <span className="h-2 w-2 shrink-0 rounded-full bg-[#EAB308]" />
            <span>Medium (30–69)</span>
          </div>
          <div className="mt-1 font-display text-lg font-semibold text-[#080808] tabular-nums">
            {unavailable ? 'Unavailable' : medium}
          </div>
        </div>
        <div className="min-w-0 rounded-lg border border-[#D9D9D6] bg-[#F2F2EF] px-3 py-2.5">
          <div className="flex items-center gap-1.5 text-[#525252]">
            <span className="h-2 w-2 shrink-0 rounded-full bg-[#EF4444]" />
            <span>High (70–100)</span>
          </div>
          <div className="mt-1 font-display text-lg font-semibold text-[#080808] tabular-nums">
            {unavailable ? 'Unavailable' : high}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#525252]">
        <span className="font-mono tabular-nums">
          Evaluated requests in bands: {unavailable ? 'Unavailable' : evaluatedTotal}
        </span>
        <span>Unevaluated (null) risk scores are excluded from risk bands.</span>
      </div>
    </div>
  );
}
