import type { ReactNode } from 'react';

interface MetricCardProps {
  label: string;
  value?: string | number | null;
  caption?: string;
  indicatorColor?: 'neutral' | 'allow' | 'approval' | 'block';
  icon?: ReactNode;
  unavailable?: boolean;
}

const INDICATOR_CLASSES = {
  neutral: 'bg-[#080808]',
  allow: 'bg-[#22C55E]',
  approval: 'bg-[#EAB308]',
  block: 'bg-[#EF4444]',
};

export function MetricCard({
  label,
  value,
  caption,
  indicatorColor = 'neutral',
  icon,
  unavailable = false,
}: MetricCardProps) {
  const displayValue = unavailable || value === undefined || value === null ? 'Unavailable' : value;

  return (
    <div className="min-w-0 rounded-xl border border-[#D9D9D6] bg-[#FFFFFF] p-4 transition-colors duration-150 hover:border-[#737373] sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex min-w-0 items-center gap-2 font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-[#525252]">
          <span className={`h-2 w-2 shrink-0 rounded-full ${INDICATOR_CLASSES[indicatorColor]}`} aria-hidden="true" />
          <span className="truncate">{label}</span>
        </span>
        {icon && <span className="shrink-0 text-[#525252]">{icon}</span>}
      </div>
      <div
        className={`mt-3 font-display font-semibold tracking-tight tabular-nums ${
          unavailable || value === undefined || value === null
            ? 'text-lg text-[#525252]'
            : 'text-3xl text-[#080808]'
        }`}
      >
        {displayValue}
      </div>
      {caption && <p className="mt-1.5 text-xs text-[#525252]">{caption}</p>}
    </div>
  );
}
