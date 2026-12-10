import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';

interface PageHeaderProps {
  breadcrumbs?: string[];
  title: string;
  description?: string;
  actions?: ReactNode;
}

export function PageHeader({ breadcrumbs = [], title, description, actions }: PageHeaderProps) {
  return (
    <div className="mb-6 flex min-w-0 flex-col gap-4 border-b border-[#D9D9D6] pb-5 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {breadcrumbs.length > 0 && (
          <nav
            aria-label="Breadcrumb"
            className="mb-1.5 flex flex-wrap items-center gap-1.5 text-xs text-[#525252]"
          >
            {breadcrumbs.map((crumb, idx) => (
              <span key={crumb} className="inline-flex items-center gap-1.5">
                {idx > 0 && <ChevronRight className="h-3 w-3 text-[#737373]" aria-hidden="true" />}
                <span className={idx === breadcrumbs.length - 1 ? 'font-medium text-[#080808]' : ''}>
                  {crumb}
                </span>
              </span>
            ))}
          </nav>
        )}
        <h1 className="font-display text-2xl font-semibold tracking-tight text-[#080808] break-words sm:text-[28px]">
          {title}
        </h1>
        {description && <p className="mt-1 max-w-2xl text-sm text-[#525252]">{description}</p>}
      </div>
      {actions && <div className="flex min-w-0 flex-wrap items-center gap-2.5">{actions}</div>}
    </div>
  );
}
