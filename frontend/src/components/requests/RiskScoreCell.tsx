import { getRiskBand } from '../../utils/format';

export function RiskScoreCell({
  score,
  showFullBand = false,
}: {
  score: number | null;
  showFullBand?: boolean;
}) {
  const band = getRiskBand(score);
  if (score === null || score === undefined) {
    return (
      <span className="inline-flex items-center rounded-md border border-[#D9D9D6] bg-[#F2F2EF] px-2 py-0.5 font-mono text-[11px] text-[#525252]">
        Not evaluated
      </span>
    );
  }

  const toneClass =
    band.tone === 'low'
      ? 'border-[#22C55E]/35 bg-[#22C55E]/10 text-[#15803D]'
      : band.tone === 'medium'
        ? 'border-[#EAB308]/45 bg-[#EAB308]/12 text-[#854D0E]'
        : 'border-[#EF4444]/35 bg-[#EF4444]/10 text-[#B91C1C]';

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-xs font-semibold tabular-nums ${toneClass}`}
    >
      {score}
      <span className="text-[10px] font-normal opacity-85">
        {showFullBand ? band.label : band.label.split(' ')[0]}
      </span>
    </span>
  );
}
