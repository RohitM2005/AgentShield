import type { ReactNode } from 'react';

interface CardProps {
  children: ReactNode;
  className?: string;
  dark?: boolean;
}

export function Card({ children, className = '', dark = false }: CardProps) {
  const surface = dark
    ? 'dark-surface border-[#303030] bg-[#171717] text-[#FFFFFF]'
    : 'border-[#D9D9D6] bg-[#FFFFFF] text-[#080808]';

  return (
    <div className={`min-w-0 rounded-xl border ${surface} ${className}`}>
      {children}
    </div>
  );
}

interface CardHeaderProps {
  title: string;
  subtitle?: string;
  action?: ReactNode;
}

export function CardHeader({ title, subtitle, action }: CardHeaderProps) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#D9D9D6] px-4 py-3.5 sm:px-5 sm:py-4">
      <div className="min-w-0">
        <h2 className="font-display text-base font-semibold text-[#080808]">{title}</h2>
        {subtitle && <p className="mt-0.5 text-xs text-[#525252]">{subtitle}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
