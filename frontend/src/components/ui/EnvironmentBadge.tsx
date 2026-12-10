import { AlertTriangle, FlaskConical, ShieldCheck } from 'lucide-react';
import { runtimeConfig } from '../../api/config';

export function EnvironmentBadge({ compact = false }: { compact?: boolean }) {
  if (runtimeConfig.configError) {
    return (
      <span
        className="inline-flex items-center gap-1.5 rounded-full border border-[#EF4444]/40 bg-[#EF4444]/10 px-2.5 py-1 font-mono text-[11px] font-medium text-[#B91C1C]"
        title={runtimeConfig.configError}
      >
        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
        CONFIG ERROR
      </span>
    );
  }

  if (runtimeConfig.mode === 'mock') {
    return (
      <span
        className="inline-flex items-center gap-1.5 rounded-full border border-[#EAB308]/50 bg-[#EAB308]/12 px-2.5 py-1 font-mono text-[11px] font-medium text-[#854D0E]"
        title={`Mock API target: ${runtimeConfig.baseUrl}`}
      >
        <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
        {compact ? 'MOCK' : 'MOCK MODE · Simulated'}
      </span>
    );
  }

  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full border border-[#22C55E]/40 bg-[#22C55E]/10 px-2.5 py-1 font-mono text-[11px] font-medium text-[#15803D]"
      title={`Live backend target: ${runtimeConfig.baseUrl}`}
    >
      <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
      {compact ? 'LIVE' : 'LIVE BACKEND'}
    </span>
  );
}
