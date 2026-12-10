import type { ReactNode } from 'react';
import { Inbox } from 'lucide-react';

interface EmptyStateProps {
  title: string;
  description: string;
  icon?: ReactNode;
  action?: ReactNode;
}

export function EmptyState({ title, description, icon, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#D9D9D6] bg-[#FFFFFF] px-6 py-12 text-center">
      <div className="flex h-11 w-11 items-center justify-center rounded-full border border-[#D9D9D6] bg-[#F2F2EF] text-[#525252]">
        {icon ?? <Inbox className="h-5 w-5" aria-hidden="true" />}
      </div>
      <h3 className="mt-4 font-display text-base font-semibold text-[#080808]">{title}</h3>
      <p className="mt-1.5 max-w-md text-sm text-[#525252]">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
